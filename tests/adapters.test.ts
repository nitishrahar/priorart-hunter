import { describe, expect, it } from "vitest";

import {
  parseGooglePatents,
  quotaUsage,
  recordUsage,
  resetUsage,
  resolveBibliographic,
} from "@/lib/bibliographic";
import { buildContestAlert, daysUntil, planAlerts, sendTelegram } from "@/lib/notify";
import { SEED_CONTESTS } from "@/lib/seed";

/** Fixed clock so the alert plan is deterministic. */
const NOW = new Date("2026-11-01T00:00:00.000Z");

describe("weekly quota accounting", () => {
  it("starts from the configured baseline plus this session's traffic", () => {
    resetUsage();
    const before = quotaUsage();
    expect(before.sessionBytes).toBe(0);
    expect(before.totalBytes).toBe(4_200_000_000);
    expect(before.pct).toBeGreaterThan(0);
    expect(before.tripped).toBe(false);

    recordUsage(1_000);
    const after = quotaUsage();
    expect(after.sessionBytes).toBe(1_000);
    expect(after.usedBytes).toBe(before.usedBytes + 1_000);
    expect(after.remainingBytes).toBe(before.remainingBytes - 1_000);
    resetUsage();
    expect(quotaUsage().sessionBytes).toBe(0);
  });

  it("ignores negative readings", () => {
    resetUsage();
    recordUsage(-500);
    expect(quotaUsage().sessionBytes).toBe(0);
  });
});

describe("Google Patents structured parse (zero-key fallback)", () => {
  const html = `<!doctype html><html><head>
    <title>US10397374B2 - Apparatus, method and system for a tunneling client access point - Google Patents</title>
    <meta name="description" content="An apparatus, method and system for a tunneling client access point: a portable storage device that disposes its memory for access by a terminal."/>
  </head><body>
    <dd itemprop="priorityDate">2004-03-23</dd>
    <dd itemprop="filingDate">2017-09-22</dd>
    <dd itemprop="publicationDate">2019-08-27</dd>
    <span itemprop="inventorOriginal">Scott McNulty</span>
    <span itemprop="assigneeCurrent">IOENGINE, LLC</span>
    <td>H04L67/42</td>
    <td>G06F13/00</td>
    <td>not-a-cpc 12345</td>
  </body></html>`;

  const record = parseGooglePatents(html, "US10397374B2");

  it("resolves the record without any API key", () => {
    expect(record).not.toBeNull();
    expect(record?.source).toBe("google_patents");
    expect(record?.docId).toBe("US10397374B2");
    expect(record?.url).toBe("https://patents.google.com/patent/US10397374B2/en");
  });

  it("extracts the priority chain and bibliographic fields", () => {
    expect(record?.earliestPriorityDate).toBe("2004-03-23");
    expect(record?.usActualFilingDate).toBe("2017-09-22");
    expect(record?.publicationDate).toBe("2019-08-27");
    expect(record?.assignee).toBe("IOENGINE, LLC");
    expect(record?.inventor).toBe("Scott McNulty");
    expect(record?.title).toContain("tunneling client access point");
  });

  it("collects CPC symbols and ignores non-classification numbers", () => {
    expect(record?.cpc).toContain("H04L67/42");
    expect(record?.cpc).toContain("G06F13/00");
    expect(record?.cpc.join(",")).not.toContain("12345");
  });

  it("returns null rather than a hollow record", () => {
    expect(parseGooglePatents("<html><body>nothing here</body></html>", "US10397374B2")).toBeNull();
  });

  it("normalises the document id before use", () => {
    const r = parseGooglePatents(html, "US 10,397,374 B2");
    expect(r?.docId).toBe("US10397374B2");
    expect(r?.country).toBe("US");
    expect(r?.kind).toBe("B2");
  });
});

describe("resolver fallback behaviour", () => {
  it("stays offline unless live resolution is requested", async () => {
    const result = await resolveBibliographic("US10397374B2", { live: false });
    expect(result.mode).toBe("offline");
    expect(result.record).toBeNull();
    expect(result.error).toContain("CONNECTOR_MODE=offline");
    expect(result.quota.totalBytes).toBeGreaterThan(0);
  });

  it("rejects an unparseable identifier without calling any source", async () => {
    const result = await resolveBibliographic("???", { live: true });
    expect(result.mode).toBe("offline");
    expect(result.record).toBeNull();
    expect(result.attempts).toHaveLength(0);
    expect(result.error).toContain("No parseable document number");
  });

  it("reports which connectors were configured when live resolution fails", async () => {
    const result = await resolveBibliographic("US999999999", { live: true, timeoutMs: 1000 });
    expect(result.record).toBeNull();
    expect(result.mode).toBe("offline");
    const sources = result.attempts.map((a) => a.source);
    expect(sources).toContain("uspto_odp");
    expect(sources).toContain("epo_ops");
    expect(sources).toContain("google_patents");
    expect(result.attempts.find((a) => a.source === "uspto_odp")?.note).toContain(
      "not configured",
    );
  });
});

describe("PATROLL alert planning", () => {
  it("measures the countdown to expiry", () => {
    expect(daysUntil("2026-11-21", NOW)).toBe(20);
    expect(daysUntil("2026-11-01", NOW)).toBe(0);
  });

  it("plans closing and awarded alerts with a fixed clock", () => {
    const alerts = planAlerts(SEED_CONTESTS, NOW);
    const kinds = alerts.map((a) => a.kind).sort();
    expect(kinds).toEqual(["AWARDED", "AWARDED", "CLOSING", "CLOSING"]);
    expect(alerts.find((a) => a.contest.patentNumber.includes("10,397,374"))?.daysLeft).toBe(20);
    // A contest closing in 34 days is not yet urgent
    expect(alerts.some((a) => a.contest.patentNumber.includes("9,020,350"))).toBe(false);
  });

  it("keeps a just-closed contest visible inside the 14-day grace window", () => {
    // The sandbox clock sits past the IOENGINE and memory contests, which is
    // exactly the case a researcher needs surfaced rather than dropped.
    const late = new Date("2026-12-09T00:00:00.000Z");
    const alerts = planAlerts(SEED_CONTESTS, late);
    // IOENGINE closed 18 days ago — outside the grace window, correctly absent.
    expect(alerts.some((a) => a.contest.patentNumber.includes("10,397,374"))).toBe(false);
    // The memory-tier contest closed 9 days ago — inside the window, surfaced.
    const memory = alerts.find((a) => a.contest.patentNumber.includes("8,285,961"));
    expect(memory?.kind).toBe("CLOSING");
    expect(memory?.daysLeft).toBe(-9);
    expect(alerts.every((a) => a.daysLeft >= -14)).toBe(true);
  });

  it("reports a closed contest as expired rather than with a negative countdown", () => {
    const late = new Date("2026-12-01T00:00:00.000Z");
    const alerts = planAlerts(SEED_CONTESTS, late);
    const memory = alerts.find((a) => a.contest.patentNumber.includes("8,285,961"));
    expect(memory?.daysLeft).toBe(-1);
    expect(buildContestAlert(memory as never)).toContain("Expired 2026-11-30 · 1d ago");
    expect(buildContestAlert(memory as never)).not.toContain("T−−1");
  });

  it("builds an HTML-safe alert carrying every field a researcher needs", () => {
    const alerts = planAlerts(SEED_CONTESTS, NOW);
    const text = buildContestAlert(alerts[0]);
    expect(text).toContain("<b>");
    expect(text).toContain("$2,000");
    expect(text).toContain("unifiedpatents.com");
    expect(text).not.toContain("<script>");
  });

  it("escapes markup that arrives from a contest title", () => {
    const alerts = planAlerts(
      [
        {
          ...SEED_CONTESTS[0],
          title: "Allocation <script>alert(1)</script> of storage",
        },
      ],
      NOW,
    );
    const text = buildContestAlert(alerts[0]);
    expect(text).not.toContain("<script>");
    expect(text).toContain("&lt;script&gt;");
  });
});

describe("notifier delivery", () => {
  it("returns a preview instead of failing when no bot token is configured", async () => {
    const result = await sendTelegram({ text: "PATROLL CONTEST CLOSING\nUS 10,397,374" });
    expect(result.provider).toBe("none");
    expect(result.mode).toBe("offline");
    expect(result.sent).toBe(false);
    expect(result.message).toContain("US 10,397,374");
    expect(result.error).toContain("not configured");
  });

  it("keeps the message body intact in the failure path", async () => {
    const result = await sendTelegram({ text: "exactly this text", timeoutMs: 50 });
    expect(result.message).toBe("exactly this text");
    expect(result.sent).toBe(false);
  });
});
