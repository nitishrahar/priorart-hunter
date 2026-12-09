import { describe, expect, it } from "vitest";

import { buildWatchMessage, evaluateWatch, isWatchKind, matchContest } from "@/lib/watch";
import { SEED_CONTESTS, type SeedContest } from "@/lib/seed";

const CONTESTS = SEED_CONTESTS;
const IOENGINE = CONTESTS.find((c) => c.patentNumber.includes("10,397,374"))!;
const OPTICAL = CONTESTS.find((c) => c.patentNumber.includes("9,020,350"))!;

const search = (over: Partial<Parameters<typeof evaluateWatch>[0]>) => ({
  id: "search-1",
  kind: "PATENT" as const,
  value: "US10397374",
  notifyOn: "MATCH" as const,
  status: "ACTIVE" as const,
  lastMatchCount: 0,
  ...over,
});

describe("kind validation", () => {
  it("accepts the four watch kinds", () => {
    for (const k of ["PATENT", "CPC", "DOMAIN", "KEYWORD"]) expect(isWatchKind(k)).toBe(true);
    expect(isWatchKind("regex")).toBe(false);
    expect(isWatchKind("")).toBe(false);
  });
});

describe("matching", () => {
  it("matches a patent number regardless of formatting or kind code", () => {
    expect(matchContest({ kind: "PATENT", value: "US 10,397,374" }, IOENGINE)).toContain(
      "number match",
    );
    expect(matchContest({ kind: "PATENT", value: "US10397374" }, IOENGINE)).not.toBeNull();
    expect(matchContest({ kind: "PATENT", value: "US10397374B2" }, IOENGINE)).not.toBeNull();
  });

  it("does not match a different patent number", () => {
    expect(matchContest({ kind: "PATENT", value: "US999999999" }, IOENGINE)).toBeNull();
    expect(matchContest({ kind: "PATENT", value: "US10397374" }, OPTICAL)).toBeNull();
  });

  it("matches a CPC symbol by prefix within the contest's set", () => {
    expect(matchContest({ kind: "CPC", value: "H04L67" }, IOENGINE)).toContain("CPC H04L67");
    expect(matchContest({ kind: "CPC", value: "H04J14" }, OPTICAL)).not.toBeNull();
    expect(matchContest({ kind: "CPC", value: "G06F9" }, IOENGINE)).toBeNull();
  });

  it("matches a domain substring case-insensitively", () => {
    expect(matchContest({ kind: "DOMAIN", value: "optical" }, OPTICAL)).toContain("domain");
    expect(matchContest({ kind: "DOMAIN", value: "OPTICAL" }, OPTICAL)).not.toBeNull();
    expect(matchContest({ kind: "DOMAIN", value: "optical" }, IOENGINE)).toBeNull();
  });

  it("matches a keyword across title, owner, domain and CPC", () => {
    expect(matchContest({ kind: "KEYWORD", value: "tunneling" }, IOENGINE)).toContain("keyword");
    expect(matchContest({ kind: "KEYWORD", value: "IOENGINE" }, IOENGINE)).not.toBeNull();
    expect(matchContest({ kind: "KEYWORD", value: "tunneling" }, OPTICAL)).toBeNull();
  });

  it("refuses an empty needle", () => {
    expect(matchContest({ kind: "KEYWORD", value: "   " }, IOENGINE)).toBeNull();
    expect(matchContest({ kind: "PATENT", value: "" }, IOENGINE)).toBeNull();
  });
});

describe("evaluation", () => {
  it("reports every match with a reason", () => {
    const result = evaluateWatch(search({ kind: "KEYWORD", value: "storage" }), CONTESTS);
    expect(result.matches.length).toBeGreaterThan(0);
    for (const m of result.matches) expect(m.reason.length).toBeGreaterThan(0);
    expect(result.newCount).toBe(result.matches.length);
  });

  it("treats previously-seen matches as no longer new", () => {
    const first = evaluateWatch(search({ kind: "PATENT", value: "US10397374" }), CONTESTS);
    expect(first.newCount).toBe(1);

    const second = evaluateWatch(
      search({ kind: "PATENT", value: "US10397374" }),
      CONTESTS,
      first.matches.map((m) => m.contestId),
    );
    expect(second.matches).toHaveLength(1);
    expect(second.newCount).toBe(0);
    expect(second.shouldNotify).toBe(false);
  });

  it("notifies on a new match when the watch is active", () => {
    const result = evaluateWatch(search({ kind: "PATENT", value: "US10397374" }), CONTESTS, []);
    expect(result.shouldNotify).toBe(true);
    expect(result.message).toContain("PATROLL WATCH MATCH");
  });

  it("stays silent for a paused watch", () => {
    const result = evaluateWatch(
      search({ kind: "PATENT", value: "US10397374", status: "PAUSED" }),
      CONTESTS,
      [],
    );
    expect(result.matches).toHaveLength(1);
    expect(result.shouldNotify).toBe(false);
  });

  it("stays silent when nothing matches", () => {
    const result = evaluateWatch(search({ kind: "PATENT", value: "US999999999" }), CONTESTS, []);
    expect(result.matches).toHaveLength(0);
    expect(result.shouldNotify).toBe(false);
  });

  it("notifies on CLOSE only while a match is still open", () => {
    const closing = evaluateWatch(
      search({ kind: "PATENT", value: "US10397374", notifyOn: "CLOSE" }),
      CONTESTS,
      [],
    );
    expect(closing.shouldNotify).toBe(true);
    expect(closing.message).toContain("CLOSING SOON");

    const awarded = evaluateWatch(
      search({ kind: "PATENT", value: "US7373531", notifyOn: "CLOSE" }),
      CONTESTS,
      [],
    );
    expect(awarded.matches).toHaveLength(1);
    expect(awarded.shouldNotify).toBe(false); // already awarded, nothing to warn about
  });

  it("is deterministic for identical input", () => {
    const a = evaluateWatch(search({ kind: "KEYWORD", value: "storage" }), CONTESTS, []);
    const b = evaluateWatch(search({ kind: "KEYWORD", value: "storage" }), CONTESTS, []);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("message composition", () => {
  it("carries the patent number, bounty and match reason", () => {
    const result = evaluateWatch(search({ kind: "PATENT", value: "US10397374" }), CONTESTS, []);
    expect(result.message).toContain("US 10,397,374");
    expect(result.message).toContain("$2,000");
    expect(result.message).toContain("number match");
    expect(result.message).toContain("watch: PATENT = US10397374");
  });

  it("escapes markup that arrives from a contest title", () => {
    const hostile: SeedContest = {
      ...IOENGINE,
      id: "hostile",
      patentNumber: "US 1,111,111",
      title: "Allocation <script>alert(1)</script> of storage",
    };
    const result = evaluateWatch(search({ kind: "KEYWORD", value: "Allocation" }), [hostile], []);
    expect(result.message).not.toContain("<script>");
    expect(result.message).toContain("&lt;script&gt;");
  });

  it("caps the body and reports the remainder", () => {
    const many: SeedContest[] = Array.from({ length: 8 }, (_, i) => ({
      ...IOENGINE,
      id: `c${i}`,
      patentNumber: `US 1,000,00${i}`,
    }));
    const message = buildWatchMessage(
      { kind: "KEYWORD", value: "storage", notifyOn: "MATCH" },
      many.map((c) => ({
        contestId: c.id,
        patentNumber: c.patentNumber,
        title: c.title,
        owner: c.owner,
        bountyUsd: c.bountyUsd,
        expiresOn: c.expiresOn,
        status: c.status,
        reason: "keyword match",
      })),
      [],
    );
    expect(message).toContain("+3 more");
    expect(message.split("US 1,000,00").length - 1).toBeLessThanOrEqual(5);
  });
});
