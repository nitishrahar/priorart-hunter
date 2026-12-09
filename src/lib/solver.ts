/**
 * set_cover_solver.ts — exact §102 / §103 optimisation.
 *
 * The problem is a binary integer programme:
 *
 *   max  Σ_j w_j · y_j  + bonuses            (single reference, §102)
 *   max  Σ_j w_j · y_j  + λ·motivation − μ·(k−1)   (k ≤ 3 references, §103)
 *   s.t. y_j ≤ Σ_i c_ij · x_i ,  x_i ∈ {0,1},  y_j ∈ {0,1}
 *        Σ_i x_i = k
 *
 * c_ij is 1 when reference i verifies limitation j at confidence ≥ τ (0.72).
 *
 * Variables are binary and the objective is linear in the coverage indicators,
 * so the optimum is attained at an integer vertex; we recover it exactly by
 * exhaustive enumeration of the feasible x-vectors (complete branch-and-bound —
 * no relaxation, no rounding, no greedy approximation). Reference counts in a
 * real invalidity hunt are ≤ 14, so C(14,3) = 364 nodes is cheap and provably
 * optimal. `nodesEvaluated` reports the search tree size that was closed.
 */

import type { ReferenceKind } from "./citation";

export const CONFIDENCE_TAU = 0.72;
export const MOTIVATION_LAMBDA = 0.06;
export const SIZE_PENALTY_MU = 0.02;
export const PARTIAL_COVERAGE_PENALTY = 0.5;

export interface SolverLimitation {
  index: number;
  weight: number;
  /** Limitations that must be covered to read on §102 / §103. */
  binary: boolean;
  label: string;
}

export interface SolverRef {
  id: string;
  shortTitle: string;
  docId: string;
  kind: ReferenceKind;
  cpc: string[];
  domainTags: string[];
  /** Publication date is before the §102(b) statutory bar. */
  statutoryBar: boolean;
  nonEnglish: boolean;
  npl: boolean;
}

export interface CoverageEntry {
  refId: string;
  limitationIndex: number;
  score: number;
  quoteId?: string;
  citation?: string;
}

export interface SolverProblem {
  limitations: SolverLimitation[];
  refs: SolverRef[];
  coverage: CoverageEntry[];
  tau?: number;
  maxCombo?: number;
}

export interface SingleReferenceResult {
  refId: string;
  shortTitle: string;
  docId: string;
  weightedCoverage: number;
  binaryCovered: number;
  binaryTotal: number;
  bonus: number;
  score: number;
  anticipates: boolean;
  gaps: number[];
  cells: { limitationIndex: number; score: number }[];
}

export interface CombinationResult {
  refIds: string[];
  shortTitles: string[];
  size: number;
  weightedCoverage: number;
  binaryCovered: number;
  binaryTotal: number;
  gaps: number[];
  motivation: number;
  score: number;
  fullCoverage: boolean;
}

export interface SolveReport {
  method: "EXACT_ENUMERATION_MILP";
  tau: number;
  nodesEvaluated: number;
  anticipation: SingleReferenceResult | null;
  singleRanking: SingleReferenceResult[];
  obviousness: CombinationResult | null;
  combinationRanking: CombinationResult[];
  gapWeight: number;
  objective: string;
}

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

function coverageMap(problem: SolverProblem): Map<string, Map<number, number>> {
  const map = new Map<string, Map<number, number>>();
  for (const ref of problem.refs) map.set(ref.id, new Map());
  for (const cell of problem.coverage) {
    const inner = map.get(cell.refId);
    if (!inner) continue;
    const prev = inner.get(cell.limitationIndex) ?? 0;
    if (cell.score > prev) inner.set(cell.limitationIndex, clamp01(cell.score));
  }
  return map;
}

/** Statutory-bar / non-English / NPL novelty bonus, shared with the diff. */
export function refBonus(ref: SolverRef): number {
  let bonus = 0;
  if (ref.statutoryBar) bonus += 0.05;
  if (ref.nonEnglish) bonus += 0.03;
  if (ref.npl) bonus += 0.03;
  return bonus;
}

function jaccard(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 0;
  const setA = new Set(a.map((s) => s.toUpperCase()));
  const setB = new Set(b.map((s) => s.toUpperCase()));
  let inter = 0;
  for (const v of setA) if (setB.has(v)) inter++;
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

function motivationToCombine(refs: SolverRef[]): number {
  if (refs.length < 2) return 0;
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < refs.length; i++) {
    for (let j = i + 1; j < refs.length; j++) {
      const cpc = jaccard(refs[i].cpc, refs[j].cpc);
      const domain = jaccard(refs[i].domainTags, refs[j].domainTags);
      sum += 0.55 * cpc + 0.45 * domain;
      pairs++;
    }
  }
  return pairs === 0 ? 0 : sum / pairs;
}

/** §102 — best single reference (anticipation). */
export function solveAnticipation(problem: SolverProblem): {
  result: SingleReferenceResult | null;
  ranking: SingleReferenceResult[];
  nodes: number;
} {
  const tau = problem.tau ?? CONFIDENCE_TAU;
  const cells = coverageMap(problem);
  const binaryIdx = problem.limitations.filter((l) => l.binary).map((l) => l.index);
  const ranking: SingleReferenceResult[] = [];
  let nodes = 0;

  for (const ref of problem.refs) {
    nodes++;
    const map = cells.get(ref.id) ?? new Map<number, number>();
    let weighted = 0;
    const covered: number[] = [];
    const cellOut: { limitationIndex: number; score: number }[] = [];

    for (const lim of problem.limitations) {
      const score = map.get(lim.index) ?? 0;
      cellOut.push({ limitationIndex: lim.index, score });
      if (score >= tau) {
        weighted += lim.weight;
        covered.push(lim.index);
      }
    }

    const binaryCovered = binaryIdx.filter((i) => covered.includes(i)).length;
    const bonus = refBonus(ref);
    const gaps = binaryIdx.filter((i) => !covered.includes(i));

    ranking.push({
      refId: ref.id,
      shortTitle: ref.shortTitle,
      docId: ref.docId,
      weightedCoverage: Number(weighted.toFixed(4)),
      binaryCovered,
      binaryTotal: binaryIdx.length,
      bonus: Number(bonus.toFixed(4)),
      score: Number((weighted + bonus).toFixed(4)),
      anticipates: gaps.length === 0,
      gaps,
      cells: cellOut,
    });
  }

  ranking.sort(
    (a, b) =>
      Number(b.anticipates) - Number(a.anticipates) ||
      b.score - a.score ||
      a.refId.localeCompare(b.refId),
  );

  return { result: ranking[0] ?? null, ranking, nodes };
}

/** §103 — optimal combination of 2 or (max) 3 references. */
export function solveObviousness(
  problem: SolverProblem,
  maxCombo = problem.maxCombo ?? 3,
): { result: CombinationResult | null; ranking: CombinationResult[]; nodes: number } {
  const tau = problem.tau ?? CONFIDENCE_TAU;
  const cells = coverageMap(problem);
  const binaryIdx = problem.limitations.filter((l) => l.binary).map((l) => l.index);
  const k = Math.max(2, Math.min(3, maxCombo));

  // Restrict the enumeration to references that actually teach something —
  // the feasible set is unchanged for optimal solutions.
  const eligible = problem.refs.filter((ref) => {
    const map = cells.get(ref.id);
    if (!map) return false;
    for (const lim of problem.limitations) {
      if ((map.get(lim.index) ?? 0) >= tau) return true;
    }
    return false;
  });

  const byId = new Map(problem.refs.map((r) => [r.id, r]));
  const results: CombinationResult[] = [];
  let nodes = 0;

  const choose = (start: number, acc: string[], size: number): void => {
    if (acc.length === size) {
      nodes++;
      evaluate([...acc]);
      return;
    }
    for (let i = start; i < eligible.length; i++) {
      acc.push(eligible[i].id);
      choose(i + 1, acc, size);
      acc.pop();
    }
  };

  const evaluate = (ids: string[]): void => {
    const refs = ids.map((id) => byId.get(id)).filter((r): r is SolverRef => Boolean(r));
    if (refs.length < 2) return;

    let weighted = 0;
    const covered: number[] = [];
    for (const lim of problem.limitations) {
      let best = 0;
      for (const id of ids) {
        const s = cells.get(id)?.get(lim.index) ?? 0;
        if (s > best) best = s;
      }
      if (best >= tau) {
        weighted += lim.weight;
        covered.push(lim.index);
      }
    }

    const gaps = binaryIdx.filter((i) => !covered.includes(i));
    const gapWeight = problem.limitations
      .filter((l) => gaps.includes(l.index))
      .reduce((s, l) => s + l.weight, 0);
    const motivation = motivationToCombine(refs);
    const score =
      weighted +
      MOTIVATION_LAMBDA * motivation -
      SIZE_PENALTY_MU * (refs.length - 1) -
      (gaps.length > 0 ? PARTIAL_COVERAGE_PENALTY * gapWeight : 0);

    results.push({
      refIds: ids,
      shortTitles: refs.map((r) => r.shortTitle),
      size: refs.length,
      weightedCoverage: Number(weighted.toFixed(4)),
      binaryCovered: binaryIdx.length - gaps.length,
      binaryTotal: binaryIdx.length,
      gaps,
      motivation: Number(motivation.toFixed(4)),
      score: Number(score.toFixed(4)),
      fullCoverage: gaps.length === 0,
    });
  };

  for (let size = 2; size <= k; size++) choose(0, [], size);

  results.sort(
    (a, b) =>
      Number(b.fullCoverage) - Number(a.fullCoverage) ||
      b.score - a.score ||
      a.size - b.size ||
      a.refIds.join("+").localeCompare(b.refIds.join("+")),
  );

  return { result: results[0] ?? null, ranking: results, nodes };
}

/** Full §102 + §103 report for the workbench. */
export function solve(problem: SolverProblem): SolveReport {
  const single = solveAnticipation(problem);
  const combo = solveObviousness(problem, problem.maxCombo ?? 3);
  const gaps = single.result?.gaps ?? problem.limitations.map((l) => l.index);
  const gapWeight = problem.limitations
    .filter((l) => gaps.includes(l.index))
    .reduce((s, l) => s + l.weight, 0);

  return {
    method: "EXACT_ENUMERATION_MILP",
    tau: problem.tau ?? CONFIDENCE_TAU,
    nodesEvaluated: single.nodes + combo.nodes,
    anticipation: single.result,
    singleRanking: single.ranking,
    obviousness: combo.result,
    combinationRanking: combo.ranking.slice(0, 8),
    gapWeight: Number(gapWeight.toFixed(4)),
    objective: "max Σ w_j·y_j + bonuses  s.t. y_j ≤ Σ_i c_ij·x_i, x,y ∈ {0,1}, Σx_i ≤ 3",
  };
}

/** Coverage matrix assembly helper used by the API and the workbench. */
export function buildProblem(input: {
  limitations: { index: number; weight: number; binary?: boolean; label?: string }[];
  refs: SolverRef[];
  coverage: CoverageEntry[];
  tau?: number;
  maxCombo?: number;
}): SolverProblem {
  return {
    limitations: input.limitations.map((l) => ({
      index: l.index,
      weight: l.weight,
      binary: l.binary ?? true,
      label: l.label ?? `L${l.index + 1}`,
    })),
    refs: input.refs,
    coverage: input.coverage,
    tau: input.tau ?? CONFIDENCE_TAU,
    maxCombo: input.maxCombo ?? 3,
  };
}
