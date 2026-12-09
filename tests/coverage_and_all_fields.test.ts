import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db } from "@/db";
import { candidates, patents, quotes } from "@/db/schema";
import { computeCoverageMatrix, extractConcepts, stemTech } from "@/lib/coverage";
import { buildFilingPack } from "@/lib/filing";
import { loadAnalysis } from "@/lib/pipeline";
import { ALL_SEED_PATENTS, ensureSeeded, saveCustomPatent } from "@/lib/store";

await ensureSeeded();

describe("deterministic IR & cross-lingual coverage engine (coverage.ts)", () => {
  it("stems technical terms and strips claim boilerplate", () => {
    const concepts = extractConcepts(
      "wherein the portable storage device is tunneled through the terminal comprising a plurality of nodes",
    );
    expect(concepts).toContain("portabl");
    expect(concepts).toContain("stor");
    expect(concepts).toContain("tunnel");
    expect(concepts).toContain("termin");
    expect(concepts).not.toContain("wherein");
    expect(concepts).not.toContain("comprising");
    expect(stemTech("defragmentation")).toBe("defragment");
  });

  it("aligns Japanese, Korean, and Chinese prior art against English limitations at $0 cost", () => {
    const cells = computeCoverageMatrix(
      [
        {
          index: 0,
          weight: 0.5,
          text: "executing processing instructions stored in memory of the portable storage device to access the terminal",
        },
        {
          index: 1,
          weight: 0.5,
          text: "detecting a security vulnerability on a host terminal across a network and transmitting a remediation patch",
        },
      ],
      [
        {
          id: "jp-ref",
          docId: "JP2004-178427A",
          shortTitle: "JP-427",
          title: "Portable memory device",
          lang: "ja",
          rawText: "端末は、携帯型の記憶装置に格納された処理指示を読み出して実行し、記憶領域を開放する。",
        },
        {
          id: "kr-ref",
          docId: "KR10-2001-0084950A",
          shortTitle: "KR-950",
          title: "Vulnerability scanner",
          lang: "ko",
          rawText: "통신망을 통해 호스트 단말기의 보안 취약점을 검출하고 패치를 전송한다.",
        },
      ],
    );

    const jpOnStorage = cells.find((c) => c.refId === "jp-ref" && c.limitationIndex === 0)!;
    const jpOnVuln = cells.find((c) => c.refId === "jp-ref" && c.limitationIndex === 1)!;
    const krOnVuln = cells.find((c) => c.refId === "kr-ref" && c.limitationIndex === 1)!;

    expect(jpOnStorage.lexicalRecall).toBeGreaterThan(0.6);
    expect(jpOnStorage.matchedTerms.some((t) => t.includes("→"))).toBe(true);
    expect(jpOnStorage.score).toBeGreaterThan(jpOnVuln.score);
    expect(krOnVuln.lexicalRecall).toBeGreaterThan(0.55);
    expect(krOnVuln.matchedTerms.some((t) => t.includes("→"))).toBe(true);
  });

  it("anchors VERIFIED quotes above tau and refuses MISMATCH quotes", () => {
    const cells = computeCoverageMatrix(
      [
        { index: 0, weight: 0.5, text: "mapping logical units as ordinary disks without a custom driver" },
        { index: 1, weight: 0.5, text: "wherein contents appear on the device while residing on a remote server" },
      ],
      [
        {
          id: "usb",
          docId: "USB-MSC-1.0",
          shortTitle: "USB-MSC-1.0",
          title: "USB Mass Storage",
          lang: "en",
          rawText: "The host may map the device logical units as ordinary disks under the existing file system without a custom driver.",
        },
      ],
      [
        {
          id: "q-ok",
          candidateId: "usb",
          limitationIndex: 0,
          text: "The host may map the device logical units as ordinary disks under the existing file system without a custom driver",
          status: "VERIFIED",
          ratio: 1,
        },
        {
          id: "q-bad",
          candidateId: "usb",
          limitationIndex: 1,
          text: "fabricated sentence not in document",
          status: "MISMATCH",
          ratio: 0.21,
        },
      ],
    );

    const verifiedCell = cells.find((c) => c.limitationIndex === 0)!;
    const refusedCell = cells.find((c) => c.limitationIndex === 1)!;

    expect(verifiedCell.quoteVerified).toBe(true);
    expect(verifiedCell.score).toBeGreaterThanOrEqual(0.78);
    expect(refusedCell.quoteRefused).toBe(true);
    expect(refusedCell.quoteVerified).toBe(false);
    expect(refusedCell.score).toBeLessThan(0.72);
  });
});

describe("all five PATROLL radar patents resolve and auto-derive coverage", () => {
  it("resolves all 5 contest patents with full statutory, quote, and MILP analysis", async () => {
    expect(ALL_SEED_PATENTS).toHaveLength(5);

    for (const p of ALL_SEED_PATENTS) {
      const analysis = await loadAnalysis(p.id);
      expect(analysis.patent.id).toBe(p.id);
      // Real claims fetched from Google Patents decompose into at least two
      // atomic limitations; the count depends on the actual claim wording.
      expect(analysis.limitations.length).toBeGreaterThanOrEqual(2);
      expect(analysis.computedCells.length).toBe(
        analysis.stats.eligible * analysis.limitations.length,
      );
      expect(analysis.cells.length).toBeGreaterThan(0);
      expect(analysis.solver.anticipation).not.toBeNull();
    }
  });

  it("detects AIA on US 9,020,350 B2 (EFD 2013-06-14) and Pre-AIA on pre-2013 patents", async () => {
    const aia = await loadAnalysis("US9020350B2");
    expect(aia.cutoffs.regime).toBe("AIA");
    expect(aia.cutoffs.bars.map((b) => b.id)).toEqual(["102a1", "102a2"]);

    const preAia = await loadAnalysis("US8285961B2");
    expect(preAia.cutoffs.regime).toBe("PRE_AIA");
  });

  it("verifies Japanese & Korean PATROLL winning references on US 7,373,531 & US 8,230,497", async () => {
    const nfe = await loadAnalysis("US7373531B2");
    expect(nfe.quotes.every((q) => q.verification.status === "VERIFIED")).toBe(true);
    expect(nfe.candidates[0]?.docId).toBe("JPH05235744A");

    const flash = await loadAnalysis("US8230497B2");
    expect(flash.quotes.every((q) => q.verification.status === "VERIFIED")).toBe(true);
    expect(flash.solver.obviousness?.refIds.length).toBe(2);
  });
});

describe("100% field completeness across PostgreSQL, ArchivalProof, and FilingPack", () => {
  it("populates sha256, dateVerdict, bm25, dense, and rrf on every candidate row in Postgres", async () => {
    const allCands = await db.select().from(candidates);
    expect(allCands.length).toBeGreaterThanOrEqual(19);
    for (const c of allCands) {
      expect(c.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(c.dateVerdict).toBeTruthy();
      expect(c.bm25).not.toBeNull();
      expect(c.dense).not.toBeNull();
      expect(c.rrf).not.toBeNull();
    }
  });

  it("populates VERIFIED/MISMATCH status and numeric ratio on every quote row in Postgres", async () => {
    const allQuotes = await db.select().from(quotes);
    expect(allQuotes.length).toBeGreaterThanOrEqual(20);
    for (const q of allQuotes) {
      expect(["VERIFIED", "MISMATCH"]).toContain(q.status);
      expect(q.ratio).not.toBeNull();
      if (q.status === "VERIFIED") {
        expect(q.startOffset).not.toBeNull();
        expect(q.endOffset).toBeGreaterThan(q.startOffset as number);
      }
    }
  });

  it("attaches complete PDF creation/mod dates, CDX digest, and SHA-256 to Wayback PDF proofs", async () => {
    const analysis = await loadAnalysis("US10397374B2");
    const usb = analysis.candidates.find((c) => c.id === "cand-usbmsc")!;
    expect(usb.proof).not.toBeNull();
    expect(usb.proof?.pdfCreationDate).toBe("1999-11-15T08:12:04Z");
    expect(usb.proof?.pdfModDate).toBe("2001-06-04T17:41:55Z");
    expect(usb.proof?.digest).toBe("6f1c0f2b9a4e5d7c8b1a3f6e0d2c4b9a");
    expect(usb.proof?.sha256).toHaveLength(64);
  });

  it("ensures every Exhibit in PTAB and UPC filing packs has a 64-char SHA-256 digest", async () => {
    const analysis = await loadAnalysis("US10397374B2");
    for (const forum of ["PTAB", "UPC"] as const) {
      const pack = buildFilingPack(analysis, forum);
      expect(pack.exhibits.length).toBeGreaterThan(0);
      for (const ex of pack.exhibits) {
        expect(ex.sha256).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });

  it("persists and analyses a custom intaken patent end-to-end", async () => {
    const saved = await saveCustomPatent({
      pubNumber: "US 11,999,888 B2",
      title: "Test custom intake storage method",
      assignee: "Test Lab LLC",
      inventor: "Ada Lovelace",
      earliestPriorityDate: "2016-05-01",
      claim1Text:
        "A method for caching data blocks, comprising: receiving a read request at a terminal; storing hot blocks in solid-state memory; and serving subsequent requests from the solid-state memory.",
    });
    expect(saved.id).toBe("US11999888B2");

    const customAnalysis = await loadAnalysis("US11999888B2");
    expect(customAnalysis.cutoffs.regime).toBe("AIA");
    expect(customAnalysis.limitations.length).toBe(4);

    await db.delete(patents).where(eq(patents.id, "US11999888B2"));
  });
});
