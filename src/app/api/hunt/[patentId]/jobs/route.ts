import { NextResponse } from "next/server";

import { getPatent, listJobs } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Persisted hunt runs — proof that job state survives a restart.
 *
 *   GET /api/hunt/US10397374B2/jobs
 */
export async function GET(_req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  const patent = await getPatent(decodeURIComponent(patentId));
  if (!patent) {
    return NextResponse.json({ error: `Unknown patent: ${patentId}` }, { status: 404 });
  }

  const jobs = await listJobs(patent.id);
  return NextResponse.json({
    patentId: patent.id,
    count: jobs.length,
    jobs: jobs
      .map((j) => ({
        id: j.id,
        status: j.status,
        progress: j.progress,
        phase: j.phase,
        steps: Array.isArray(j.log) ? j.log.length : 0,
        createdAt: j.createdAt,
        updatedAt: j.updatedAt,
      }))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()),
    generatedAt: new Date().toISOString(),
  });
}
