import { NextResponse } from "next/server";

import { refineLimitations } from "@/lib/llm_adapter";
import { loadAnalysis } from "@/lib/pipeline";
import { ensureSeeded } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Second opinion on the claim decomposition.
 *
 * With LLM_PROVIDER=none (the default) this returns the deterministic
 * decomposition and says so. With a configured provider it requests a model
 * pass and reports which source produced the limitations — the workbench
 * never silently mixes the two.
 *
 *   POST /api/claims/US10397374B2
 */
export async function POST(_req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();

  try {
    const analysis = await loadAnalysis(decodeURIComponent(patentId));
    const deterministic = analysis.limitations.map((l) => ({
      index: l.index,
      text: l.text,
      weight: l.weight,
    }));

    const result = await refineLimitations(analysis.claim.text, deterministic);

    return NextResponse.json({
      claimNumber: analysis.claim.number,
      source: result.source,
      provider: result.provider,
      note: result.note,
      limitations: result.limitations,
      deterministicCount: deterministic.length,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Refinement failed" },
      { status: 404 },
    );
  }
}
