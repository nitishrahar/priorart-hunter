/**
 * chartdiff.ts — side-by-side comparison of two invalidity theories.
 *
 * Two references are not alternatives if they cover different limitations.
 * This answers the question a researcher actually asks before charting:
 * *if I use this reference, what do I still need — and does the other one
 * supply it?* A pair that closes claim 1 together but neither alone is
 * COMPLEMENTARY, not "two mediocre references".
 *
 * Bonuses reuse `refBonus` from the optimiser so the diff and the solver can
 * never disagree about a reference's value.
 */

import { refBonus, type SolverRef } from "./solver";

export const DIFF_TAU = 0.72;
const EQUIVALENCE_EPSILON = 0.005;

export interface DiffLimitation {
  index: number;
  text: string;
  weight: number;
}

export interface DiffCell {
  limitationIndex: number;
  score: number;
  quoteId?: string;
  citation?: string;
  ratio?: number;
}

export interface DiffSide {
  refId: string;
  shortTitle: string;
  docId: string;
  citation: string;
  pubDate: string | null;
  kind: string;
  statutoryBar: boolean;
  nonEnglish: boolean;
  npl: boolean;
  cells: DiffCell[];
}

export type RowVerdict = "BOTH" | "LEFT_ONLY" | "RIGHT_ONLY" | "NEITHER";

export interface DiffRow {
  limitationIndex: number;
  label: string;
  text: string;
  weight: number;
  left: DiffCell | null;
  right: DiffCell | null;
  leftTaught: boolean;
  rightTaught: boolean;
  verdict: RowVerdict;
  /** Which side the limitation belongs to for a complementary pair. */
  exclusiveTo: "LEFT" | "RIGHT" | "SHARED" | null;
}

export type DiffVerdict =
  | "COMPLEMENTARY"
  | "LEFT_SUPERIOR"
  | "RIGHT_SUPERIOR"
  | "EQUIVALENT"
  | "INSUFFICIENT";

export interface SideSummary {
  refId: string;
  shortTitle: string;
  docId: string;
  citation: string;
  pubDate: string | null;
  kind: string;
  taught: number;
  total: number;
  openLimitations: number[];
  weightedCoverage: number;
  bonus: number;
  score: number;
}

export interface ChartDiff {
  tau: number;
  left: SideSummary;
  right: SideSummary;
  rows: DiffRow[];
  shared: number[];
  onlyLeft: number[];
  onlyRight: number[];
  gaps: number[];
  unionCoverage: number;
  unionTaught: number;
  unionCompletes: boolean;
  delta: {
    weightedCoverage: number;
    bonus: number;
    score: number;
    taught: number;
  };
  verdict: DiffVerdict;
  rationale: string;
  /** True when neither side closes claim 1 alone but the pair does. */
  substitutes: boolean;
}

function summarize(side: DiffSide, limitations: DiffLimitation[], tau: number): SideSummary {
  const byIndex = new Map(side.cells.map((c) => [c.limitationIndex, c]));
  const open: number[] = [];
  let weighted = 0;

  for (const l of limitations) {
    const cell = byIndex.get(l.index);
    if (cell && cell.score >= tau) weighted += l.weight;
    else open.push(l.index);
  }

  const solverSide: SolverRef = {
    id: side.refId,
    shortTitle: side.shortTitle,
    docId: side.docId,
    kind: side.kind as SolverRef["kind"],
    cpc: [],
    domainTags: [],
    statutoryBar: side.statutoryBar,
    nonEnglish: side.nonEnglish,
    npl: side.npl,
  };
  const bonus = refBonus(solverSide);

  return {
    refId: side.refId,
    shortTitle: side.shortTitle,
    docId: side.docId,
    citation: side.citation,
    pubDate: side.pubDate,
    kind: side.kind,
    taught: limitations.length - open.length,
    total: limitations.length,
    openLimitations: open,
    weightedCoverage: Number(weighted.toFixed(4)),
    bonus: Number(bonus.toFixed(4)),
    score: Number((weighted + bonus).toFixed(4)),
  };
}

/**
 * Compare two references limitation by limitation.
 */
export function chartDiff(
  left: DiffSide,
  right: DiffSide,
  limitations: DiffLimitation[],
  tau: number = DIFF_TAU,
): ChartDiff {
  const leftBy = new Map(left.cells.map((c) => [c.limitationIndex, c]));
  const rightBy = new Map(right.cells.map((c) => [c.limitationIndex, c]));

  const rows: DiffRow[] = [];
  const shared: number[] = [];
  const onlyLeft: number[] = [];
  const onlyRight: number[] = [];
  const gaps: number[] = [];

  for (const l of limitations) {
    const lc = leftBy.get(l.index) ?? null;
    const rc = rightBy.get(l.index) ?? null;
    const leftTaught = Boolean(lc && lc.score >= tau);
    const rightTaught = Boolean(rc && rc.score >= tau);

    let verdict: RowVerdict;
    if (leftTaught && rightTaught) verdict = "BOTH";
    else if (leftTaught) verdict = "LEFT_ONLY";
    else if (rightTaught) verdict = "RIGHT_ONLY";
    else verdict = "NEITHER";

    if (verdict === "BOTH") shared.push(l.index);
    else if (verdict === "LEFT_ONLY") onlyLeft.push(l.index);
    else if (verdict === "RIGHT_ONLY") onlyRight.push(l.index);
    else gaps.push(l.index);

    rows.push({
      limitationIndex: l.index,
      label: `L${l.index + 1}`,
      text: l.text,
      weight: l.weight,
      left: lc,
      right: rc,
      leftTaught,
      rightTaught,
      verdict,
      exclusiveTo:
        verdict === "LEFT_ONLY"
          ? "LEFT"
          : verdict === "RIGHT_ONLY"
            ? "RIGHT"
            : verdict === "BOTH"
              ? "SHARED"
              : null,
    });
  }

  const leftSummary = summarize(left, limitations, tau);
  const rightSummary = summarize(right, limitations, tau);

  // Union coverage: the pair's combined weighted coverage.
  let unionWeighted = 0;
  for (const l of limitations) {
    const lc = leftBy.get(l.index);
    const rc = rightBy.get(l.index);
    if ((lc && lc.score >= tau) || (rc && rc.score >= tau)) unionWeighted += l.weight;
  }
  unionWeighted = Number(unionWeighted.toFixed(4));

  const unionTaught = limitations.length - gaps.length;
  const unionCompletes = gaps.length === 0;
  const bothIncomplete = leftSummary.openLimitations.length > 0 && rightSummary.openLimitations.length > 0;

  const delta = {
    weightedCoverage: Number((leftSummary.weightedCoverage - rightSummary.weightedCoverage).toFixed(4)),
    bonus: Number((leftSummary.bonus - rightSummary.bonus).toFixed(4)),
    score: Number((leftSummary.score - rightSummary.score).toFixed(4)),
    taught: leftSummary.taught - rightSummary.taught,
  };

  let verdict: DiffVerdict;
  if (bothIncomplete && unionCompletes) verdict = "COMPLEMENTARY";
  else if (leftSummary.openLimitations.length === 0 && rightSummary.openLimitations.length > 0)
    verdict = "LEFT_SUPERIOR";
  else if (rightSummary.openLimitations.length === 0 && leftSummary.openLimitations.length > 0)
    verdict = "RIGHT_SUPERIOR";
  else if (Math.abs(delta.weightedCoverage) <= EQUIVALENCE_EPSILON) verdict = "EQUIVALENT";
  else verdict = delta.weightedCoverage > 0 ? "LEFT_SUPERIOR" : "RIGHT_SUPERIOR";

  if (leftSummary.taught === 0 && rightSummary.taught === 0) verdict = "INSUFFICIENT";

  return {
    tau,
    left: leftSummary,
    right: rightSummary,
    rows,
    shared,
    onlyLeft,
    onlyRight,
    gaps,
    unionCoverage: unionWeighted,
    unionTaught,
    unionCompletes,
    delta,
    verdict,
    rationale: buildRationale(verdict, leftSummary, rightSummary, {
      shared,
      onlyLeft,
      onlyRight,
      gaps,
      unionCoverage: unionWeighted,
    }),
    substitutes: verdict === "COMPLEMENTARY",
  };
}

function labels(indices: number[]): string {
  return indices.length === 0 ? "none" : indices.map((i) => `L${i + 1}`).join(", ");
}

function buildRationale(
  verdict: DiffVerdict,
  left: SideSummary,
  right: SideSummary,
  parts: {
    shared: number[];
    onlyLeft: number[];
    onlyRight: number[];
    gaps: number[];
    unionCoverage: number;
  },
): string {
  const gapNote =
    parts.gaps.length === 0
      ? "the pair closes every limitation of claim 1"
      : `the pair still leaves ${labels(parts.gaps)} open`;

  switch (verdict) {
    case "COMPLEMENTARY":
      return `Neither reference anticipates alone — ${left.shortTitle} supplies ${labels(parts.onlyLeft)} and ${right.shortTitle} supplies ${labels(parts.onlyRight)}, sharing ${labels(parts.shared)}. Together they reach ${parts.unionCoverage.toFixed(3)} weighted coverage and ${gapNote}. Chart both; do not treat them as alternatives.`;
    case "LEFT_SUPERIOR":
      return `${left.shortTitle} closes all ${left.total} limitations with ${left.taught} taught against ${right.taught} for ${right.shortTitle}; ${right.shortTitle} still leaves ${labels(right.openLimitations)} open. Prefer the left reference unless the right one is materially closer art.`;
    case "RIGHT_SUPERIOR":
      return `${right.shortTitle} closes all ${right.total} limitations with ${right.taught} taught against ${left.taught} for ${left.shortTitle}; ${left.shortTitle} still leaves ${labels(left.openLimitations)} open. Prefer the right reference unless the left one is materially closer art.`;
    case "EQUIVALENT":
      return `Both teach the same ${left.taught} of ${left.total} limitations with weighted coverage ${left.weightedCoverage.toFixed(3)} vs ${right.weightedCoverage.toFixed(3)}, so coverage does not decide it — ${gapNote}. Choose on citation quality, date margin and language instead.`;
    case "INSUFFICIENT":
      return `Neither reference teaches any limitation at τ — ${left.shortTitle} and ${right.shortTitle} are both unusable for claim 1 as charted. Look elsewhere.`;
    default:
      return `Coverage delta ${(left.weightedCoverage - right.weightedCoverage).toFixed(3)} in favour of ${left.weightedCoverage >= right.weightedCoverage ? left.shortTitle : right.shortTitle}.`;
  }
}
