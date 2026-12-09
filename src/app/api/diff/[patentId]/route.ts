import { NextResponse } from "next/server";

import { chartDiff, type DiffSide, type DiffLimitation } from "@/lib/chartdiff";
import { loadAnalysis } from "@/lib/pipeline";
import { ensureSeeded } from "@/lib/store";

export const dynamic = "force-dynamic";

function toSide(
  analysis: Awaited<ReturnType<typeof loadAnalysis>>,
  refId: string,
): DiffSide | null {
  const cand = analysis.candidates.find((c) => c.id === refId || c.docId === refId || c.shortTitle === refId);
  if (!cand) return null;

  const quoteByLimitation = new Map(
    analysis.quotes
      .filter((q) => q.candidateId === cand.id && q.verification.status === "VERIFIED")
      .map((q) => [q.limitationIndex, q]),
  );

  return {
    refId: cand.id,
    shortTitle: cand.shortTitle,
    docId: cand.docId,
    citation: cand.citation,
    pubDate: cand.pubDate,
    kind: cand.kind,
    statutoryBar: cand.pubDate !== null && cand.pubDate < "2016-09-22",
    nonEnglish: cand.lang !== "en",
    npl: cand.kind === "NPL",
    cells: Object.entries(cand.coverage).map(([idx, score]) => {
      const limitationIndex = Number(idx);
      const quote = quoteByLimitation.get(limitationIndex);
      return {
        limitationIndex,
        score: Number(score),
        quoteId: quote?.id,
        citation: quote?.citation,
        ratio: quote?.verification.ratio,
      };
    }),
  };
}

/**
 * Side-by-side claim-chart comparison.
 *
 *   GET /api/diff/US10397374B2?left=cand-usbmsc&right=cand-rfc3720
 */
export async function GET(req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();

  const url = new URL(req.url);
  const leftId = url.searchParams.get("left");
  const rightId = url.searchParams.get("right");

  if (!leftId || !rightId) {
    return NextResponse.json(
      { error: "left and right query parameters are required" },
      { status: 400 },
    );
  }

  try {
    const analysis = await loadAnalysis(decodeURIComponent(patentId));
    const left = toSide(analysis, leftId);
    const right = toSide(analysis, rightId);

    if (!left || !right) {
      return NextResponse.json(
        {
          error: !left ? `Unknown reference “${leftId}”` : `Unknown reference “${rightId}”`,
          available: analysis.candidates
            .filter((c) => c.status === "ELIGIBLE")
            .map((c) => ({ id: c.id, docId: c.docId, shortTitle: c.shortTitle })),
        },
        { status: 404 },
      );
    }

    const limitations: DiffLimitation[] = analysis.limitations.map((l) => ({
      index: l.index,
      text: l.text,
      weight: l.weight,
    }));

    const diff = chartDiff(left, right, limitations);

    return NextResponse.json({
      diff,
      eligible: analysis.candidates
        .filter((c) => c.status === "ELIGIBLE")
        .map((c) => ({ id: c.id, docId: c.docId, shortTitle: c.shortTitle, citation: c.citation })),
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Diff failed" },
      { status: 404 },
    );
  }
}
