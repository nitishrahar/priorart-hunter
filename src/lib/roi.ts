/**
 * roi.ts — competition / return-on-effort ranking for the PATROLL ledger.
 *
 * A $2,000 contest on a patent whose claim 1 we already cover is worth far
 * less than the same bounty on one where the art is thin, and both are worth
 * less if the window has closed. The ranker scores each component in [0, 1],
 * combines them with explicit weights, and reports the components so a
 * researcher can see *why* a contest placed where it did — never a bare
 * number.
 */

export interface RankContest {
  id: string;
  patentNumber: string;
  title: string;
  owner: string;
  domain: string;
  bountyUsd: number;
  expiresOn: string;
  status: string;
  assertedCount: number;
}

export interface RankEffort {
  /** Eligible references surviving both gates. */
  eligibleReferences: number;
  /** Verified quotations already mapped to limitations. */
  quotesVerified: number;
  /** Limitations with no verified quotation (higher = more work). */
  openLimitations: number;
  /** Total atomic limitations in claim 1. */
  totalLimitations: number;
  /** Contest domain keywords matching our retrieval corpus. */
  domainFit: number;
}

export interface RankWeights {
  bounty: number;
  urgency: number;
  headroom: number;
  competition: number;
  fit: number;
}

export const DEFAULT_WEIGHTS: RankWeights = {
  bounty: 0.3,
  urgency: 0.2,
  headroom: 0.25,
  competition: 0.15,
  fit: 0.1,
};

export interface RankComponent {
  key: keyof RankWeights;
  label: string;
  value: number;
  weight: number;
  contribution: number;
  note: string;
}

export interface RankedContest {
  contest: RankContest;
  rank: number;
  score: number;
  components: RankComponent[];
  verdict: "PRIORITY" | "VIABLE" | "WATCH" | "DEFER";
  reason: string;
}

const daysUntil = (iso: string, now: Date): number => {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86_400_000);
};

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/** Log-scaled so a $25k bounty cannot swamp every other signal. */
function bountyScore(bounty: number, maxBounty: number): number {
  if (bounty <= 0 || maxBounty <= 0) return 0;
  const ratio = bounty / maxBounty;
  return clamp01(Math.log10(1 + 9 * ratio) / Math.log10(10));
}

/** Urgency rises as the deadline approaches, then falls off once closed. */
function urgencyScore(daysLeft: number): number {
  if (daysLeft < -14) return 0; // long closed — no opportunity
  if (daysLeft < 0) return clamp01(0.5 + daysLeft / 28); // grace window
  if (daysLeft <= 7) return 1;
  if (daysLeft <= 30) return clamp01(1 - (daysLeft - 7) / 45);
  return clamp01(0.35 - (daysLeft - 30) / 400);
}

/** Room left to add value: many open limitations means more chart to build. */
function headroomScore(effort: RankEffort): number {
  if (effort.totalLimitations <= 0) return 0.5;
  return clamp01(effort.openLimitations / effort.totalLimitations);
}

/** Fewer asserted defendants and no award yet means a quieter field. */
function competitionScore(contest: RankContest): number {
  const awardPenalty = contest.status === "AWARDED" ? 0.25 : 0;
  const assertionPenalty = clamp01(Math.log10(1 + contest.assertedCount) / 2.2) * 0.6;
  return clamp01(1 - awardPenalty - assertionPenalty);
}

export function rankContests(
  contests: RankContest[],
  effort: RankEffort,
  opts: { now?: Date; weights?: RankWeights } = {},
): RankedContest[] {
  const now = opts.now ?? new Date();
  const weights = opts.weights ?? DEFAULT_WEIGHTS;
  const maxBounty = contests.reduce((m, c) => Math.max(m, c.bountyUsd), 0) || 1;

  const scored = contests.map((contest) => {
    const daysLeft = daysUntil(contest.expiresOn, now);
    const raw: Record<keyof RankWeights, { value: number; note: string; label: string }> = {
      bounty: {
        label: "Bounty",
        value: bountyScore(contest.bountyUsd, maxBounty),
        note: `$${contest.bountyUsd.toLocaleString("en-US")} log-scaled against the $${maxBounty.toLocaleString("en-US")} ceiling`,
      },
      urgency: {
        label: "Window",
        value: urgencyScore(daysLeft),
        note:
          daysLeft >= 0
            ? `T−${daysLeft}d to expiry`
            : `closed ${Math.abs(daysLeft)}d ago · inside the 14-day grace window`,
      },
      headroom: {
        label: "Headroom",
        value: headroomScore(effort),
        note: `${effort.openLimitations} of ${effort.totalLimitations} limitations still lack a verified quotation`,
      },
      competition: {
        label: "Field",
        value: competitionScore(contest),
        note:
          contest.status === "AWARDED"
            ? `already awarded · ${contest.assertedCount} defendant(s) drew attention`
            : `${contest.assertedCount} defendant(s) asserted · open contest`,
      },
      fit: {
        label: "Fit",
        value: clamp01(effort.domainFit),
        note: `retrieval corpus overlap with “${contest.domain}”`,
      },
    };

    const components: RankComponent[] = (Object.keys(weights) as (keyof RankWeights)[]).map(
      (key) => ({
        key,
        label: raw[key].label,
        value: Number(raw[key].value.toFixed(4)),
        weight: weights[key],
        contribution: Number((raw[key].value * weights[key]).toFixed(4)),
        note: raw[key].note,
      }),
    );

    const score = Number(
      components.reduce((sum, c) => sum + c.contribution, 0).toFixed(4),
    );

    return { contest, score, components, daysLeft };
  });

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.daysLeft - b.daysLeft ||
      a.contest.patentNumber.localeCompare(b.contest.patentNumber),
  );

  return scored.map((entry, index) => ({
    contest: entry.contest,
    rank: index + 1,
    score: entry.score,
    components: entry.components,
    verdict:
      entry.score >= 0.7
        ? "PRIORITY"
        : entry.score >= 0.55
          ? "VIABLE"
          : entry.score >= 0.4
            ? "WATCH"
            : "DEFER",
    reason: buildReason(entry.components, entry.daysLeft),
  }));
}

function buildReason(components: RankComponent[], daysLeft: number): string {
  const strongest = [...components].sort((a, b) => b.contribution - a.contribution)[0];
  const weakest = [...components].sort((a, b) => a.contribution - b.contribution)[0];
  const window =
    daysLeft >= 0
      ? `window open (T−${daysLeft}d)`
      : `window closed ${Math.abs(daysLeft)}d ago`;
  return `Led by ${strongest.label.toLowerCase()} (${strongest.contribution.toFixed(2)}); held back by ${weakest.label.toLowerCase()} (${weakest.contribution.toFixed(2)}) — ${window}.`;
}

/**
 * Aggregate the effort profile from a hunt analysis.
 *
 * A limitation counts as closed only when at least one *verified* quotation
 * maps to it — counting quotations instead would report zero headroom
 * whenever a limitation carries more than one quote, silently killing the
 * signal.
 */
export function effortFromAnalysis(analysis: {
  stats: {
    eligible: number;
    quotesVerified: number;
    quotesRefused: number;
  };
  limitations: { index: number }[];
  quotes: { limitationIndex: number; verification: { status: string } }[];
  candidates: { status: string; domainTags: string[] }[];
}): RankEffort {
  const totalLimitations = analysis.limitations.length;

  const closedIndices = new Set(
    analysis.quotes
      .filter((q) => q.verification.status === "VERIFIED")
      .map((q) => q.limitationIndex),
  );
  const openLimitations = analysis.limitations.filter(
    (l) => !closedIndices.has(l.index),
  ).length;

  const tags = new Set(analysis.candidates.flatMap((c) => c.domainTags));
  const domainFit = clamp01(tags.size / 8);

  return {
    eligibleReferences: analysis.stats.eligible,
    quotesVerified: analysis.stats.quotesVerified,
    openLimitations,
    totalLimitations,
    domainFit,
  };
}
