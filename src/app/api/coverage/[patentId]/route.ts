import { NextResponse } from "next/server";

import { decomposeClaim } from "@/lib/claims";
import { computeCoverageMatrix } from "@/lib/coverage";
import { loadAnalysis } from "@/lib/pipeline";
import { ensureSeeded } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Inspect the deterministic IR-derived coverage matrix (C_{i,j}) and its
 * per-cell provenance (lexical concept recall, dense cosine, cross-lingual
 * term alignments, best snippet, and pure-IR MILP solve).
 *
 *   GET /api/coverage/US10397374B2
 */
export async function GET(_req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();

  try {
    const irAnalysis = await loadAnalysis(decodeURIComponent(patentId), {
      coverageMode: "ir",
    });

    return NextResponse.json({
      patentId: irAnalysis.patent.id,
      pubNumber: irAnalysis.patent.pubNumber,
      coverageMode: "ir",
      limitations: irAnalysis.limitations.map((l) => ({
        index: l.index,
        label: `L${l.index + 1}`,
        weight: l.weight,
        kind: l.kind,
        isPointOfNovelty: l.isPointOfNovelty,
        text: l.text,
      })),
      computedCells: irAnalysis.computedCells,
      solver: irAnalysis.solver,
      stats: irAnalysis.stats,
      generatedAt: irAnalysis.generatedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Coverage computation failed" },
      { status: 404 },
    );
  }
}

interface AdhocCoverageBody {
  claimText?: string;
  candidates?: {
    id: string;
    docId?: string;
    shortTitle?: string;
    title?: string;
    lang?: string;
    rawText: string;
  }[];
}

/**
 * Compute C_{i,j} on arbitrary claim text and candidate documents at $0 API cost.
 *
 *   POST /api/coverage/adhoc  {"claimText":"...","candidates":[{"id":"c1","rawText":"..."}]}
 */
export async function POST(req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();

  let body: AdhocCoverageBody = {};
  try {
    body = (await req.json()) as AdhocCoverageBody;
  } catch {
    body = {};
  }

  if (body.claimText && Array.isArray(body.candidates) && body.candidates.length > 0) {
    const parsed = decomposeClaim(body.claimText, 1, true);
    const cells = computeCoverageMatrix(
      parsed.limitations.map((l) => ({
        index: l.index,
        text: l.text,
        weight: l.weight,
      })),
      body.candidates.map((c, idx) => ({
        id: c.id || `cand-${idx + 1}`,
        docId: c.docId ?? c.id,
        shortTitle: c.shortTitle ?? c.docId ?? `Ref-${idx + 1}`,
        title: c.title ?? c.shortTitle ?? `Reference ${idx + 1}`,
        lang: c.lang ?? "en",
        rawText: c.rawText,
      })),
    );
    return NextResponse.json({
      patentId,
      mode: "adhoc",
      claim: parsed,
      computedCells: cells,
      generatedAt: new Date().toISOString(),
    });
  }

  try {
    const irAnalysis = await loadAnalysis(decodeURIComponent(patentId), {
      coverageMode: "ir",
    });
    return NextResponse.json({
      patentId: irAnalysis.patent.id,
      mode: "ir",
      computedCells: irAnalysis.computedCells,
      coverage: irAnalysis.cells,
      report: irAnalysis.solver,
      stats: irAnalysis.stats,
      generatedAt: irAnalysis.generatedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Coverage computation failed" },
      { status: 404 },
    );
  }
}
