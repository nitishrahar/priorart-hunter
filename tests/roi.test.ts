import { describe, expect, it } from "vitest";

import {
  DEFAULT_WEIGHTS,
  effortFromAnalysis,
  rankContests,
  type RankContest,
  type RankEffort,
} from "@/lib/roi";

const NOW = new Date("2026-11-01T00:00:00.000Z");

const CONTESTS: RankContest[] = [
  {
    id: "a",
    patentNumber: "US 10,397,374",
    title: "Tunneling client access point",
    owner: "IOENGINE, LLC",
    domain: "Portable storage / network tunneling",
    bountyUsd: 2000,
    expiresOn: "2026-11-21",
    status: "CLOSING",
    assertedCount: 3,
  },
  {
    id: "b",
    patentNumber: "US 9,020,350",
    title: "Optical spectrum defragmentation",
    owner: "TechSys Insights LLC",
    domain: "Optical transport",
    bountyUsd: 2000,
    expiresOn: "2026-12-05",
    status: "OPEN",
    assertedCount: 2,
  },
  {
    id: "c",
    patentNumber: "US 7,373,531",
    title: "Input signal detection",
    owner: "Near Field Electronics LLC",
    domain: "Signal detection",
    bountyUsd: 2000,
    expiresOn: "2026-11-29",
    status: "AWARDED",
    assertedCount: 53,
  },
];

const EFFORT: RankEffort = {
  eligibleReferences: 6,
  quotesVerified: 10,
  openLimitations: 1,
  totalLimitations: 7,
  domainFit: 0.5,
};

/** Headroom must be a real signal: one open limitation out of seven. */
const HEADROOM = EFFORT.openLimitations / EFFORT.totalLimitations;

describe("weight configuration", () => {
  it("sums to one so scores stay comparable across runs", () => {
    const total = Object.values(DEFAULT_WEIGHTS).reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(1, 6);
    for (const v of Object.values(DEFAULT_WEIGHTS)) expect(v).toBeGreaterThan(0);
  });
});

describe("effort profile derivation", () => {
  it("counts a limitation open until a verified quote maps to it", () => {
    const effort = effortFromAnalysis({
      stats: { eligible: 6, quotesVerified: 10, quotesRefused: 1 },
      limitations: [0, 1, 2, 3, 4, 5, 6].map((index) => ({ index })),
      // More quotations than limitations — only the distinct verified indices
      // may close a limitation.
      quotes: [
        { limitationIndex: 0, verification: { status: "VERIFIED" } },
        { limitationIndex: 1, verification: { status: "VERIFIED" } },
        { limitationIndex: 1, verification: { status: "VERIFIED" } },
        { limitationIndex: 2, verification: { status: "VERIFIED" } },
        { limitationIndex: 3, verification: { status: "VERIFIED" } },
        { limitationIndex: 4, verification: { status: "VERIFIED" } },
        { limitationIndex: 6, verification: { status: "VERIFIED" } },
        { limitationIndex: 5, verification: { status: "MISMATCH" } },
      ],
      candidates: [
        { status: "ELIGIBLE", domainTags: ["storage", "network", "protocol", "host", "tunnel"] },
      ],
    });
    expect(effort.totalLimitations).toBe(7);
    expect(effort.openLimitations).toBe(1); // L5 refuses to verify
    expect(effort.eligibleReferences).toBe(6);
    expect(effort.domainFit).toBeGreaterThan(0);
    expect(effort.domainFit).toBeLessThanOrEqual(1);
  });

  it("reports full headroom when nothing verifies", () => {
    const effort = effortFromAnalysis({
      stats: { eligible: 6, quotesVerified: 0, quotesRefused: 99 },
      limitations: [0, 1, 2].map((index) => ({ index })),
      quotes: [{ limitationIndex: 0, verification: { status: "MISMATCH" } }],
      candidates: [],
    });
    expect(effort.openLimitations).toBe(3);
  });
});

describe("ranking", () => {
  const ranked = rankContests(CONTESTS, EFFORT, { now: NOW });

  it("returns every contest with a rank and a bounded score", () => {
    expect(ranked).toHaveLength(3);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3]);
    for (const r of ranked) {
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(1);
    }
  });

  it("orders by descending score", () => {
    const scores = ranked.map((r) => r.score);
    for (let i = 1; i < scores.length; i++) expect(scores[i]).toBeLessThanOrEqual(scores[i - 1]);
  });

  it("reports components that sum to the score", () => {
    for (const r of ranked) {
      const sum = r.components.reduce((s, c) => s + c.contribution, 0);
      expect(sum).toBeCloseTo(r.score, 3);
      expect(r.components).toHaveLength(5);
    }
  });

  it("demotes an already-awarded contest on the competition signal", () => {
    const byPatent = new Map(ranked.map((r) => [r.contest.patentNumber, r]));
    const awarded = byPatent.get("US 7,373,531");
    const open = byPatent.get("US 9,020,350");
    const awardedField = awarded?.components.find((c) => c.key === "competition")?.value ?? 0;
    const openField = open?.components.find((c) => c.key === "competition")?.value ?? 0;
    expect(awardedField).toBeLessThan(openField);
    expect(awarded?.verdict === "PRIORITY").toBe(false);
  });

  it("rewards an open window over a closed one", () => {
    const byPatent = new Map(ranked.map((r) => [r.contest.patentNumber, r]));
    const closing = byPatent.get("US 10,397,374")?.components.find((c) => c.key === "urgency")?.value;
    const awarded = byPatent.get("US 7,373,531")?.components.find((c) => c.key === "urgency")?.value;
    expect(closing).toBeDefined();
    expect(awarded).toBeDefined();
    expect(closing as number).toBeGreaterThan(awarded as number);
  });

  it("carries a non-zero headroom contribution", () => {
    const headroom = ranked[0].components.find((c) => c.key === "headroom");
    expect(headroom?.value).toBeCloseTo(HEADROOM, 4);
    expect(headroom?.contribution).toBeGreaterThan(0);
    expect(headroom?.note).toContain("still lack a verified quotation");
    expect(headroom?.note).toContain("1 of 7");
  });

  it("explains every placement", () => {
    for (const r of ranked) {
      expect(r.reason).toContain("Led by");
      expect(r.reason).toContain("held back by");
      expect(r.reason).toMatch(/window (open|closed)/);
    }
  });

  it("is deterministic for identical input", () => {
    const again = rankContests(CONTESTS, EFFORT, { now: NOW });
    expect(JSON.stringify(again)).toBe(JSON.stringify(ranked));
  });
});

describe("weight overrides", () => {
  it("re-weights and can change the order", () => {
    const bountyHeavy = rankContests(CONTESTS, EFFORT, {
      now: NOW,
      weights: { bounty: 0.9, urgency: 0.02, headroom: 0.03, competition: 0.03, fit: 0.02 },
    });
    const urgencyHeavy = rankContests(CONTESTS, EFFORT, {
      now: NOW,
      weights: { bounty: 0.02, urgency: 0.9, headroom: 0.03, competition: 0.03, fit: 0.02 },
    });
    expect(JSON.stringify(bountyHeavy.map((r) => r.contest.id))).not.toBe(
      JSON.stringify(urgencyHeavy.map((r) => r.contest.id)),
    );
  });

  it("accepts an empty contest list without throwing", () => {
    expect(rankContests([], EFFORT, { now: NOW })).toEqual([]);
  });

  it("handles a contest with no asserted defendants", () => {
    const rows = rankContests(
      [{ ...CONTESTS[0], assertedCount: 0, status: "OPEN" }],
      EFFORT,
      { now: NOW },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].components.find((c) => c.key === "competition")?.value).toBe(1);
  });
});
