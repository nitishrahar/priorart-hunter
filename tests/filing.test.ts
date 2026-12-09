import { describe, expect, it } from "vitest";

import { buildFilingDocument, buildFilingPack } from "@/lib/filing";
import { loadAnalysis } from "@/lib/pipeline";

const analysis = await loadAnalysis("US10397374B2");

describe("filing pack — exhibits", () => {
  const pack = buildFilingPack(analysis, "PTAB");

  it("exhibits exactly the optimiser's winning combination", () => {
    expect(pack.exhibits.map((e) => e.docId).sort()).toEqual(["RFC3720", "USB-MSC-1.0"]);
    expect(pack.exhibits.map((e) => e.label)).toEqual(["Exhibit A", "Exhibit B"]);
  });

  it("carries the citation, date and bar status of each exhibit", () => {
    for (const e of pack.exhibits) {
      expect(e.citation).toContain(" at ");
      expect(e.pubDate).not.toBeNull();
      expect(typeof e.statutoryBar).toBe("boolean");
    }
    expect(pack.exhibits.every((e) => e.statutoryBar)).toBe(true); // both pre-2016
  });

  it("carries the text digest and Wayback permalink when one exists", () => {
    const usb = pack.exhibits.find((e) => e.docId === "USB-MSC-1.0");
    expect(usb?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(usb?.permalink).toContain("web.archive.org/web/");
    expect(usb?.permalink).toContain("id_/");

    const rfc = pack.exhibits.find((e) => e.docId === "RFC3720");
    expect(rfc?.permalink).toBeNull(); // not a Wayback capture
  });
});

describe("filing pack — chart", () => {
  const pack = buildFilingPack(analysis, "PTAB");

  it("has one row per atomic limitation", () => {
    expect(pack.chart).toHaveLength(analysis.limitations.length);
    expect(pack.chart.map((r) => r.label)).toEqual([
      "L1",
      "L2",
      "L3",
      "L4",
      "L5",
      "L6",
      "L7",
    ]);
  });

  it("attaches an exhibit, citation, quote and ratio to every verified row", () => {
    const verified = pack.chart.filter((r) => r.status === "VERIFIED");
    expect(verified.length).toBeGreaterThan(0);
    for (const row of verified) {
      expect(row.exhibit).toMatch(/^Exhibit [A-Z]$/);
      expect(row.citation).toContain(" at ");
      expect(row.quote && row.quote.length > 10).toBe(true);
      expect(row.ratio).toBeGreaterThanOrEqual(0.96);
    }
  });

  it("has one chart row per atomic limitation of the claim actually on file", () => {
    expect(pack.chart).toHaveLength(analysis.limitations.length);
    expect(pack.chart.map((r) => r.label)).toEqual(
      analysis.limitations.map((_, i) => `L${i + 1}`),
    );
  });

  it("never silently omits an open row", () => {
    const openRows = pack.chart.filter((r) => r.status === "OPEN");
    expect(pack.unresolved).toHaveLength(openRows.length);
    for (const open of openRows) {
      expect(open.quote).toBeNull();
      expect(open.exhibit).toBeNull();
      expect(open.text.length).toBeGreaterThan(10);
    }
    // Whether any row is open depends on the claim set on file; the invariant
    // is that the statement always tells the truth about it.
    expect(pack.verificationStatement).toContain(
      openRows.length === 0 ? "No limitation is left open" : "remain open and are disclosed",
    );
  });
});

describe("filing pack — forums", () => {
  const ptab = buildFilingPack(analysis, "PTAB");
  const upc = buildFilingPack(analysis, "UPC");

  it("applies the right standard and vehicle to each forum", () => {
    expect(ptab.standard).toContain("35 U.S.C. §102 / §103");
    expect(ptab.vehicle).toContain("Inter partes review");
    expect(upc.standard).toContain("EPC Art. 54(2)");
    expect(upc.vehicle).toContain("revocation");
    expect(ptab.caption).not.toBe(upc.caption);
  });

  it("carries both statutory cutoffs under either caption", () => {
    for (const pack of [ptab, upc]) {
      expect(pack.statutory.map((s) => s.cutoff)).toContain("2004-03-23");
      expect(pack.statutory.map((s) => s.cutoff)).toContain("2016-09-22");
      expect(pack.statutory[0].basis.length).toBeGreaterThan(5);
    }
  });

  it("hashes the forum into the audit digest", () => {
    expect(ptab.audit.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(upc.audit.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(ptab.audit.sha256).not.toBe(upc.audit.sha256);
  });

  it("reports the exact optimiser provenance", () => {
    expect(ptab.solution.method).toBe("EXACT_ENUMERATION_MILP");
    expect(ptab.solution.tau).toBe(0.72);
    expect(ptab.solution.nodes).toBeGreaterThan(0);
    expect(ptab.solution.combination).toHaveLength(2);
  });
});

describe("word export", () => {
  it("produces a genuine Office Open XML package", async () => {
    const pack = buildFilingPack(analysis, "PTAB");
    const buffer = await buildFilingDocument(pack);
    expect(buffer.length).toBeGreaterThan(4000);
    expect(buffer.subarray(0, 2).toString("ascii")).toBe("PK");
  });

  it("renders both forums without throwing", async () => {
    for (const forum of ["PTAB", "UPC"] as const) {
      const buffer = await buildFilingDocument(buildFilingPack(analysis, forum));
      expect(buffer.subarray(0, 2).toString("ascii")).toBe("PK");
    }
  });
});
