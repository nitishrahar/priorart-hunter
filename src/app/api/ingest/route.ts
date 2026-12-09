import { NextResponse } from "next/server";

import { ingestDocument, reverifyQuotes } from "@/lib/ingest";
import { loadAnalysis } from "@/lib/pipeline";
import { ensureSeeded } from "@/lib/store";

export const dynamic = "force-dynamic";

interface IngestBody {
  patentId?: string;
  docId?: string;
  live?: boolean;
  timeoutMs?: number;
}

/**
 * Ingest a reference as text and re-run the verbatim gate against it.
 *
 *   POST /api/ingest {"patentId":"US10397374B2","docId":"RFC3720","live":true}
 *
 * Returns the SHA-256 of the text that was actually verified, plus any quote
 * whose verdict changed once the ingested text replaced the bundled excerpt —
 * a refusal is reported, never hidden.
 */
export async function POST(req: Request) {
  let body: IngestBody = {};
  try {
    body = (await req.json()) as IngestBody;
  } catch {
    body = {};
  }

  if (!body.docId) {
    return NextResponse.json({ error: "docId is required" }, { status: 400 });
  }

  await ensureSeeded();
  try {
    const analysis = await loadAnalysis(body.patentId ?? "US10397374B2");
    const candidate = analysis.candidates.find(
      (c) => c.docId === body.docId || c.id === body.docId || c.shortTitle === body.docId,
    );
    if (!candidate) {
      return NextResponse.json(
        {
          error: `No candidate “${body.docId}” in this hunt`,
          available: analysis.candidates.map((c) => c.docId),
        },
        { status: 404 },
      );
    }

    const result = await ingestDocument({
      docId: candidate.docId,
      source: candidate.source,
      url: candidate.url,
      bundledText: candidate.rawText,
      live: body.live,
      timeoutMs: body.timeoutMs,
    });

    const quotesForCandidate = analysis.quotes.filter((q) => q.candidateId === candidate.id);
    const reverified = reverifyQuotes(
      quotesForCandidate.map((q) => ({
        id: q.id,
        limitationIndex: q.limitationIndex,
        text: q.text,
        verification: q.verification,
      })),
      result.text,
    );

    const flipped = reverified.filter((r) => r.changed);

    return NextResponse.json({
      candidate: {
        id: candidate.id,
        docId: candidate.docId,
        shortTitle: candidate.shortTitle,
        source: candidate.source,
        citation: candidate.citation,
        pubDate: candidate.pubDate,
        lang: candidate.lang,
      },
      ingest: {
        mode: result.mode,
        source: result.source,
        url: result.url,
        sha256: result.sha256,
        bytes: result.bytes,
        charCount: result.charCount,
        fetchedAt: result.fetchedAt,
        error: result.error,
      },
      quotes: reverified,
      flippedCount: flipped.length,
      note:
        flipped.length > 0
          ? `${flipped.length} quotation(s) no longer verify against the ingested text — those limitations are now open.`
          : "All quotations still verify against the ingested text.",
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ingest failed" },
      { status: 404 },
    );
  }
}
