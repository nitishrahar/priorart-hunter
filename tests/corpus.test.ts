import { describe, expect, it } from "vitest";

import { decomposeClaim } from "@/lib/claims";
import { buildArchivalProof, formatCitation, type CiteableRef } from "@/lib/citation";
import { computeCutoffs, disqualify, gateCandidate } from "@/lib/law";
import { verifyQuote } from "@/lib/quote";
import { SEED_CANDIDATES, SEED_CONTESTS, SEED_PATENT, SEED_WAYBACK_CAPTURES } from "@/lib/seed";
import { buildProblem, solve, type SolverRef } from "@/lib/solver";

/**
 * End-to-end regression over the bundled corpus: law gate → dedup gate →
 * quote gate → exact optimiser, without touching the database. This is the
 * invariant the whole platform promises.
 */

const cutoffs = computeCutoffs({
  earliestPriorityDate: SEED_PATENT.earliestPriorityDate,
  usActualFilingDate: SEED_PATENT.usActualFilingDate,
  effectiveFilingDate: SEED_PATENT.effectiveFilingDate,
  publicationDate: SEED_PATENT.publicationDate,
});

const claim = decomposeClaim(SEED_PATENT.claims[0].text, 1, true);

const gated = SEED_CANDIDATES.map((c) => {
  const gate = gateCandidate(c.pubDate, cutoffs, {
    archivalEvidence: Boolean(c.archiveUrl) || Boolean(c.waybackTimestamp),
  });
  let disqual = disqualify(c.docId, SEED_PATENT.citedRefs, SEED_PATENT.family);
  if (!disqual.disqualified && c.citedOnFace) {
    disqual = {
      disqualified: true,
      reason: "CITED_ON_FACE — reference is already cited on the face of the patent-at-issue",
      matchedRef: c.docId,
    };
  }
  const status = disqual.disqualified
    ? "DISQUALIFIED"
    : gate.verdict === "UNVERIFIED_DATE"
      ? "QUARANTINED"
      : gate.verdict === "REJECTED_AFTER_CUTOFF"
        ? "REJECTED"
        : "ELIGIBLE";
  return { c, gate, disqual, status };
});

const eligible = gated.filter((g) => g.status === "ELIGIBLE");

const report = solve(
  buildProblem({
    limitations: claim.limitations.map((l) => ({
      index: l.index,
      weight: l.weight,
      binary: true,
      label: `L${l.index + 1}`,
    })),
    refs: eligible.map((g) => ({
      id: g.c.id,
      shortTitle: g.c.shortTitle,
      docId: g.c.docId,
      kind: g.c.kind as SolverRef["kind"],
      cpc: g.c.cpc,
      domainTags: g.c.domainTags,
      statutoryBar: Boolean(g.c.pubDate && g.c.pubDate < "2016-09-22"),
      nonEnglish: g.c.lang !== "en",
      npl: g.c.kind === "NPL",
    })),
    coverage: eligible.flatMap((g) =>
      Object.entries(g.c.coverage).map(([idx, score]) => ({
        refId: g.c.id,
        limitationIndex: Number(idx),
        score: Number(score),
      })),
    ),
  }),
);

describe("statutory posture of the featured patent", () => {
  it("is Pre-AIA with a 2004-03-23 hard gate", () => {
    expect(SEED_PATENT.earliestPriorityDate).toBe("2004-03-23");
    expect(cutoffs.regime).toBe("PRE_AIA");
    expect(cutoffs.hardGateCutoff).toBe("2004-03-23");
    expect(cutoffs.bars.map((b) => b.id)).toEqual(["102ae", "102b"]);
  });

  it("decomposes claim 1 into seven weighted limitations", () => {
    expect(claim.limitations).toHaveLength(7);
    expect(claim.limitations.reduce((s, l) => s + l.weight, 0)).toBeCloseTo(1, 2);
  });
});

describe("gate outcomes over the corpus", () => {
  it("keeps exactly six eligible references", () => {
    expect(eligible).toHaveLength(6);
    expect(eligible.map((g) => g.c.docId).sort()).toEqual([
      "CN1592290A",
      "IEEE80211-1999",
      "JP2004-178427A",
      "KR10-2003-7014523A",
      "RFC3720",
      "USB-MSC-1.0",
    ]);
  });

  it("disqualifies family members as OWN_FAMILY", () => {
    const family = gated.filter((g) => g.disqual.reason?.startsWith("OWN_FAMILY"));
    expect(family).toHaveLength(3);
    expect(family.map((g) => g.c.docId).sort()).toEqual([
      "US7861006B2",
      "US8539047B2",
      "WO2005094475A2",
    ]);
  });

  it("disqualifies art already cited on the face of the patent", () => {
    const cited = gated.filter((g) => g.disqual.reason?.startsWith("CITED_ON_FACE"));
    expect(cited.map((g) => g.c.docId).sort()).toEqual([
      "DISKONKEY-20021202082914",
      "PCWORLD-2002-05",
    ]);
  });

  it("quarantines undated art and rejects post-cutoff art", () => {
    const quarantined = gated.filter((g) => g.status === "QUARANTINED");
    const rejected = gated.filter((g) => g.status === "REJECTED");
    expect(quarantined).toHaveLength(1);
    expect(quarantined[0].c.docId).toBe("USENET-REC.STORAGE-2003");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].c.pubDate).toBe("2018-04-12");
  });

  it("names the bar every eligible reference satisfies", () => {
    for (const g of eligible) expect(g.gate.satisfiedBarId).toBe("102ae");
  });
});

describe("verbatim quote gate over the corpus", () => {
  const results = SEED_CANDIDATES.flatMap((c) =>
    c.quotes.map((q) => ({ q, r: verifyQuote(q.text, c.rawText) })),
  );

  it("checks eleven quotations", () => {
    expect(results).toHaveLength(11);
  });

  it("verifies ten and refuses exactly one", () => {
    const verified = results.filter((x) => x.r.status === "VERIFIED");
    const refused = results.filter((x) => x.r.status === "MISMATCH");
    expect(verified).toHaveLength(10);
    expect(refused).toHaveLength(1);
    expect(refused[0].q.id).toBe("q-usb-l6-BROKEN");
    expect(refused[0].r.ratio).toBeLessThan(0.96);
  });

  it("returns real offsets for every verified quotation", () => {
    for (const x of results.filter((y) => y.r.status === "VERIFIED")) {
      expect(x.r.startOffset).not.toBeNull();
      expect(x.r.endOffset).toBeGreaterThan(x.r.startOffset as number);
    }
  });
});

describe("exact optimisation over the corpus", () => {
  it("finds no single reference that anticipates claim 1", () => {
    expect(report.anticipation?.refId).toBe("cand-usbmsc");
    expect(report.anticipation?.anticipates).toBe(false);
    expect(report.anticipation?.gaps).toEqual([3, 4]);
    expect(report.anticipation?.weightedCoverage).toBeCloseTo(0.7293, 3);
  });

  it("finds a two-reference combination covering 100% of claim 1", () => {
    expect([...(report.obviousness?.refIds ?? [])].sort()).toEqual([
      "cand-rfc3720",
      "cand-usbmsc",
    ]);
    expect(report.obviousness?.fullCoverage).toBe(true);
    expect(report.obviousness?.weightedCoverage).toBeCloseTo(1, 4);
    expect(report.obviousness?.size).toBe(2);
    expect(report.obviousness?.motivation).toBeGreaterThan(0.4);
  });

  it("evaluates the complete search tree", () => {
    // 6 single-reference nodes + C(6,2) + C(6,3) combination nodes
    expect(report.nodesEvaluated).toBe(6 + 15 + 20);
    expect(report.method).toBe("EXACT_ENUMERATION_MILP");
  });
});

describe("citation + archival proof integrity", () => {
  it("formats every eligible reference citation", () => {
    for (const g of eligible) {
      expect(g.c.docId).toBeTruthy();
      const src = g.c.cite;
      const ref: CiteableRef = {
        docId: g.c.docId,
        kind: g.c.kind as CiteableRef["kind"],
        shortTitle: g.c.shortTitle,
        nplSlug: g.c.kind === "NPL" ? g.c.shortTitle : undefined,
      };
      const cite = formatCitation(ref, {
        form: src.form,
        col: src.col,
        endCol: src.endCol,
        lineStart: src.lineStart,
        lineEnd: src.lineEnd,
        paraStart: src.para,
        paraEnd: src.para,
        page: src.page,
        fig: src.fig,
        section: src.section,
      });
      expect(cite).toContain(g.c.shortTitle);
      expect(cite).toContain(" at ");
    }
  });

  it("pins every Wayback capture with a 14-digit timestamp and SHA-256", () => {
    for (const c of SEED_WAYBACK_CAPTURES) {
      expect(c.timestamp).toMatch(/^\d{14}$/);
      expect(c.sha256).toHaveLength(64);
      expect(c.httpStatus).toBe(200);
      const proof = buildArchivalProof({
        timestamp: c.timestamp,
        originalUrl: c.originalUrl,
        httpStatus: c.httpStatus,
        sha256: c.sha256,
        pdfCreationDate: c.pdfCreationDate,
        pdfModDate: c.pdfModDate,
      });
      expect(proof.permalink).toContain(`web/${c.timestamp}id_/`);
    }
  });
});

describe("PATROLL contest ledger", () => {
  it("carries five real contests with uniform $2,000 bounties", () => {
    expect(SEED_CONTESTS).toHaveLength(5);
    expect(SEED_CONTESTS.every((c) => c.bountyUsd === 2000)).toBe(true);
    expect(SEED_CONTESTS.every((c) => c.source === "PATROLL")).toBe(true);
  });

  it("keeps ISO dates and known statuses", () => {
    for (const c of SEED_CONTESTS) {
      expect(c.opensOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c.expiresOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(["OPEN", "CLOSING", "AWARDED"]).toContain(c.status);
      expect(c.pearlNotes.length).toBeGreaterThan(40);
    }
  });

  it("includes the contest for the featured patent", () => {
    const featured = SEED_CONTESTS.find((c) => c.patentNumber.includes("10,397,374"));
    expect(featured?.expiresOn).toBe("2026-11-21");
    expect(featured?.owner).toBe("IOENGINE, LLC");
  });
});
