import { describe, expect, it } from "vitest";

import {
  buildProblem,
  CONFIDENCE_TAU,
  solve,
  solveAnticipation,
  solveObviousness,
  type SolverRef,
} from "@/lib/solver";

const REFS: SolverRef[] = [
  {
    id: "alpha",
    shortTitle: "Alpha",
    docId: "US1000001B2",
    kind: "US_PATENT",
    cpc: ["H04L29/06"],
    domainTags: ["storage", "network", "protocol"],
    statutoryBar: true,
    nonEnglish: false,
    npl: false,
  },
  {
    id: "beta",
    shortTitle: "Beta",
    docId: "RFC3720",
    kind: "NPL",
    cpc: ["H04L29/06", "G06F13/00"],
    domainTags: ["storage", "network", "protocol", "host"],
    statutoryBar: true,
    nonEnglish: false,
    npl: true,
  },
  {
    id: "gamma",
    shortTitle: "Gamma",
    docId: "JP2004178427A",
    kind: "FOREIGN_PATENT",
    cpc: ["G06F3/06"],
    domainTags: ["cache"],
    statutoryBar: false,
    nonEnglish: true,
    npl: false,
  },
];

const LIMITATIONS = [
  { index: 0, weight: 0.6, binary: true, label: "L1" },
  { index: 1, weight: 0.4, binary: true, label: "L2" },
];

describe("§102 single-reference optimisation", () => {
  it("selects the reference with the highest weighted coverage", () => {
    const { result, ranking, nodes } = solveAnticipation({
      limitations: LIMITATIONS,
      refs: REFS,
      coverage: [
        { refId: "alpha", limitationIndex: 0, score: 0.9 },
        { refId: "beta", limitationIndex: 1, score: 0.95 },
      ],
    });
    expect(nodes).toBe(3);
    expect(result?.refId).toBe("alpha");
    expect(result?.weightedCoverage).toBeCloseTo(0.6, 4);
    expect(result?.anticipates).toBe(false);
    expect(result?.gaps).toEqual([1]);
    expect(ranking[0].score).toBeGreaterThanOrEqual(ranking[1].score);
  });

  it("reports anticipation only when every binary limitation is covered", () => {
    const { result } = solveAnticipation({
      limitations: LIMITATIONS,
      refs: REFS,
      coverage: [
        { refId: "alpha", limitationIndex: 0, score: 0.9 },
        { refId: "alpha", limitationIndex: 1, score: 0.72 },
      ],
    });
    expect(result?.refId).toBe("alpha");
    expect(result?.anticipates).toBe(true);
    expect(result?.gaps).toEqual([]);
    expect(result?.weightedCoverage).toBeCloseTo(1, 4);
  });

  it("enforces the τ confidence threshold exactly", () => {
    const below = solveAnticipation({
      limitations: LIMITATIONS,
      refs: REFS,
      coverage: [
        { refId: "alpha", limitationIndex: 0, score: 0.9 },
        { refId: "alpha", limitationIndex: 1, score: CONFIDENCE_TAU - 0.001 },
      ],
    });
    expect(below.result?.gaps).toEqual([1]);

    const atThreshold = solveAnticipation({
      limitations: LIMITATIONS,
      refs: REFS,
      coverage: [
        { refId: "alpha", limitationIndex: 0, score: 0.9 },
        { refId: "alpha", limitationIndex: 1, score: CONFIDENCE_TAU },
      ],
    });
    expect(atThreshold.result?.gaps).toEqual([]);
  });

  it("applies the statutory-bar and non-English bonuses", () => {
    const base = solveAnticipation({
      limitations: LIMITATIONS,
      refs: REFS,
      coverage: [{ refId: "alpha", limitationIndex: 0, score: 0.9 }],
    });
    const nonEnglish = solveAnticipation({
      limitations: LIMITATIONS,
      refs: REFS,
      coverage: [{ refId: "gamma", limitationIndex: 0, score: 0.9 }],
    });
    expect(base.result?.bonus).toBeCloseTo(0.05, 4);
    expect(nonEnglish.result?.bonus).toBeCloseTo(0.03, 4);
  });
});

describe("§103 optimal combination", () => {
  const problem = {
    limitations: LIMITATIONS,
    refs: REFS,
    coverage: [
      { refId: "alpha", limitationIndex: 0, score: 0.9 },
      { refId: "beta", limitationIndex: 1, score: 0.95 },
      { refId: "gamma", limitationIndex: 0, score: 0.8 },
    ],
  };

  it("finds the smallest set that closes every limitation", () => {
    const { result, nodes } = solveObviousness(problem, 3);
    expect(result?.fullCoverage).toBe(true);
    expect(result?.refIds.sort()).toEqual(["alpha", "beta"]);
    expect(result?.size).toBe(2);
    expect(result?.weightedCoverage).toBeCloseTo(1, 4);
    expect(nodes).toBe(4); // C(3,2) + C(3,3): the complete feasible set
  });

  it("ranks full-coverage combinations above partial ones", () => {
    const { ranking } = solveObviousness(problem, 3);
    expect(ranking[0].fullCoverage).toBe(true);
    const partial = ranking.filter((r) => !r.fullCoverage);
    expect(partial.every((r) => r.score < ranking[0].score)).toBe(true);
  });

  it("scores motivation-to-combine from CPC and domain overlap", () => {
    const { result } = solveObviousness(problem, 3);
    expect(result?.motivation).toBeGreaterThan(0.3);
    expect(result?.motivation).toBeLessThanOrEqual(1);
  });

  it("penalises a third reference that adds nothing", () => {
    const withThird = solveObviousness(
      {
        ...problem,
        coverage: [
          ...problem.coverage,
          { refId: "gamma", limitationIndex: 1, score: 0.9 },
        ],
      },
      3,
    );
    expect(withThird.result?.size).toBe(2);
    expect(withThird.result?.fullCoverage).toBe(true);
  });

  it("reports no combination when nothing teaches anything", () => {
    const { result, nodes } = solveObviousness(
      { limitations: LIMITATIONS, refs: REFS, coverage: [] },
      3,
    );
    expect(result).toBeNull();
    expect(nodes).toBe(0);
  });
});

describe("full report", () => {
  it("returns an exact method, node count and objective", () => {
    const report = solve(
      buildProblem({
        limitations: LIMITATIONS,
        refs: REFS,
        coverage: [
          { refId: "alpha", limitationIndex: 0, score: 0.9 },
          { refId: "beta", limitationIndex: 1, score: 0.95 },
        ],
      }),
    );
    expect(report.method).toBe("EXACT_ENUMERATION_MILP");
    expect(report.tau).toBe(CONFIDENCE_TAU);
    expect(report.nodesEvaluated).toBeGreaterThan(0);
    expect(report.objective).toContain("Σ");
    expect(report.combinationRanking.length).toBeGreaterThan(0);
  });

  it("is deterministic — identical input, identical output", () => {
    const input = {
      limitations: LIMITATIONS,
      refs: REFS,
      coverage: [
        { refId: "alpha", limitationIndex: 0, score: 0.9 },
        { refId: "beta", limitationIndex: 1, score: 0.95 },
        { refId: "gamma", limitationIndex: 0, score: 0.8 },
      ],
    };
    const a = JSON.stringify(solve(input));
    const b = JSON.stringify(solve(input));
    expect(a).toBe(b);
  });
});
