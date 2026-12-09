import { NextResponse } from "next/server";

import { loadAnalysis } from "@/lib/pipeline";
import { createJob, ensureSeeded } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Full workbench payload: law report, gated candidates, verified quotes, solver. */
export async function GET(_req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();
  try {
    const analysis = await loadAnalysis(decodeURIComponent(patentId));
    return NextResponse.json(analysis);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Analysis failed" },
      { status: 404 },
    );
  }
}

/** Queue an async multi-source hunt; progress is streamed on /events. */
export async function POST(_req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();
  try {
    const analysis = await loadAnalysis(decodeURIComponent(patentId));
    const job = await createJob(analysis.patent.id);
    return NextResponse.json({ job, patent: analysis.patent }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not queue hunt" },
      { status: 404 },
    );
  }
}
