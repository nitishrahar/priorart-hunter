import { NextResponse } from "next/server";

import { loadAnalysis, withOverrides } from "@/lib/pipeline";
import { ensureSeeded } from "@/lib/store";

export const dynamic = "force-dynamic";

interface MatrixPayload {
  limitations: unknown[];
  refs: unknown[];
  coverage: unknown[];
  report: unknown;
  stats: unknown;
}

/** Coverage matrix + exact §102/§103 report for the workbench. */
export async function GET(_req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();
  try {
    const a = await loadAnalysis(decodeURIComponent(patentId));
    const payload: MatrixPayload = {
      limitations: a.limitations,
      refs: a.candidates
        .filter((c) => c.status === "ELIGIBLE")
        .map((c) => ({
          id: c.id,
          shortTitle: c.shortTitle,
          docId: c.docId,
          kind: c.kind,
          cpc: c.cpc,
          domainTags: c.domainTags,
          citation: c.citation,
          pubDate: c.pubDate,
          status: c.status,
        })),
      coverage: a.cells,
      report: a.solver,
      stats: a.stats,
    };
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Matrix failed" },
      { status: 404 },
    );
  }
}

/**
 * Manual override of a coverage cell — the practitioner's own reading of a
 * reference — followed by an exact re-solve.
 */
export async function POST(req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();

  let overrides: { refId: string; limitationIndex: number; score: number }[] = [];
  let coverageMode: "hybrid" | "ir" = "hybrid";
  try {
    const body = (await req.json()) as {
      overrides?: { refId: string; limitationIndex: number; score: number }[];
      coverageMode?: "hybrid" | "ir";
    };
    overrides = Array.isArray(body.overrides) ? body.overrides : [];
    if (body.coverageMode === "ir") coverageMode = "ir";
  } catch {
    overrides = [];
  }

  try {
    const base = await loadAnalysis(decodeURIComponent(patentId), { coverageMode });
    const analysis = withOverrides(base, overrides);
    return NextResponse.json({
      coverageMode,
      report: analysis.solver,
      coverage: analysis.cells,
      computedCells: analysis.computedCells,
      stats: analysis.stats,
      appliedOverrides: overrides.length,
      generatedAt: analysis.generatedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Solve failed" },
      { status: 404 },
    );
  }
}
