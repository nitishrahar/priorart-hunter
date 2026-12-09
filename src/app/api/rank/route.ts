import { NextResponse } from "next/server";

import { DEFAULT_WEIGHTS, effortFromAnalysis, rankContests, type RankWeights } from "@/lib/roi";
import { loadAnalysis } from "@/lib/pipeline";
import { ensureSeeded, listContests } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RankQuery {
  weights?: Partial<RankWeights>;
  patentId?: string;
}

/**
 * Competition / return-on-effort ranking of the PATROLL ledger.
 *
 *   GET /api/rank
 *   GET /api/rank?weights[?]=0.5   (per-component override, normalised)
 *
 * The effort profile is measured from the hunt we can actually run; a contest
 * on a patent whose claims have not been ingested carries the same profile and
 * says so in `assumption`.
 */
export async function GET(req: Request) {
  await ensureSeeded();

  const url = new URL(req.url);
  const patentId = url.searchParams.get("patentId") ?? "US10397374B2";

  let weights: RankWeights = { ...DEFAULT_WEIGHTS };
  const keys = Object.keys(DEFAULT_WEIGHTS) as (keyof RankWeights)[];
  for (const key of keys) {
    const raw = url.searchParams.get(`weights.${key}`);
    const parsed = raw === null ? Number.NaN : Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) weights = { ...weights, [key]: parsed };
  }
  const total = keys.reduce((s, k) => s + weights[k], 0);
  if (total > 0) {
    const normalised = Object.fromEntries(
      keys.map((k) => [k, weights[k] / total]),
    ) as unknown as RankWeights;
    weights = normalised;
  }

  try {
    const [contests, analysis] = await Promise.all([listContests(), loadAnalysis(patentId)]);
    const effort = effortFromAnalysis(analysis);
    const ranked = rankContests(
      contests.map((c) => ({
        id: c.id,
        patentNumber: c.patentNumber,
        title: c.title,
        owner: c.owner,
        domain: c.domain,
        bountyUsd: c.bountyUsd,
        expiresOn: c.expiresOn,
        status: c.status,
        assertedCount: c.assertedCount,
      })),
      effort,
      { weights },
    );

    return NextResponse.json({
      weights,
      effort,
      ranked,
      assumption: `Effort profile measured from ${analysis.patent.pubNumber} (${effort.eligibleReferences} eligible references, ${effort.quotesVerified} verified quotations, ${effort.openLimitations} open limitations). Contests on other patents inherit this profile until their claims are ingested.`,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ranking failed" },
      { status: 500 },
    );
  }
}
