import { NextResponse } from "next/server";

import { fetchReferenceFullText, reverifyQuotes, sha256Of, normalizeDocumentText } from "@/lib/ingest";
import { fetchGooglePatentFull } from "@/lib/gp_parse";
import { loadAnalysis } from "@/lib/pipeline";
import { ensureSeeded, updateCandidateText, updatePatentClaims } from "@/lib/store";

export const dynamic = "force-dynamic";

export type CorpusAuditStatus = "LIVE_VERIFIED" | "LIVE_MISMATCH" | "ARCHIVE_VERIFIED" | "BUNDLED_ONLY" | "FETCH_FAILED";

export interface CorpusAudit {
  refId: string;
  docId: string;
  shortTitle: string;
  kind: string;
  status: CorpusAuditStatus;
  mode: string;
  route: string;
  url: string | null;
  chars: number;
  sha256: string;
  claims: number | null;
  claim1Verified: boolean;
  quotesChecked: number;
  quotesVerified: number;
  quotesFlipped: number;
  coverageCells: number;
  error: string | null;
}

/**
 * Live corpus verification — the filing-grade audit for a whole hunt.
 *
 *   POST /api/verify-corpus/US10397374B2
 *
 * For every eligible reference the platform fetches the authoritative full
 * text (Google Patents claims+description, rfc-editor plain text, or a Wayback
 * `id_` capture), persists it with its provenance, re-runs the verbatim gate,
 * and recomputes the coverage matrix against the real text. The result tells
 * you exactly which exhibits are filing-grade and which are still bundled
 * excerpts — the human verification step, made explicit rather than assumed.
 */
interface AuditPersist {
  refId: string;
  text: string;
  sha256: string;
  /** Named `textMode` to match the `updateCandidateText` signature exactly. */
  textMode: "BUNDLED" | "LIVE" | "ARCHIVE";
  url: string | null;
  bytes: number;
  claimCount: number | null;
}

/**
 * Fetch, re-verify and audit a single reference.
 *
 * `persist` is false during chunked dry-runs so the caller can preview a
 * reference's live verdict before committing it to Postgres.
 */
async function auditReference(
  analysis: Awaited<ReturnType<typeof loadAnalysis>>,
  cand: Awaited<ReturnType<typeof loadAnalysis>>["candidates"][number],
  live: boolean,
  timeoutMs: number | undefined,
  persist: boolean,
): Promise<{ audit: CorpusAudit; persistItem: AuditPersist | null }> {
  const fetched = await fetchReferenceFullText({
    docId: cand.docId,
    shortTitle: cand.shortTitle,
    kind: cand.kind,
    lang: cand.lang,
    url: cand.url,
    archiveUrl: cand.archiveUrl,
    bundledText: cand.rawText,
    live,
    timeoutMs,
  });

  const quoteRows = analysis.quotes.filter((q) => q.candidateId === cand.id);
  const reverified = reverifyQuotes(
    quoteRows.map((q) => ({
      id: q.id,
      limitationIndex: q.limitationIndex,
      text: q.text,
      verification: q.verification,
    })),
    fetched.text,
  );
  const verifiedNow = reverified.filter((r) => r.after.status === "VERIFIED").length;
  const flipped = reverified.filter((r) => r.changed).length;

  const claim1Ok =
    fetched.claim1Text !== null
      ? fetched.claim1Text.length > 120 &&
        /comprising|comprises|wherein|the method|the apparatus|an apparatus|a method/i.test(
          fetched.claim1Text,
        )
      : false;

  let status: CorpusAuditStatus;
  if (fetched.mode === "BUNDLED") {
    status = fetched.error ? "FETCH_FAILED" : "BUNDLED_ONLY";
  } else if (quoteRows.length === 0 || verifiedNow === quoteRows.length) {
    status = fetched.mode === "ARCHIVE" ? "ARCHIVE_VERIFIED" : "LIVE_VERIFIED";
  } else {
    status = "LIVE_MISMATCH";
  }

  const audit: CorpusAudit = {
    refId: cand.id,
    docId: cand.docId,
    shortTitle: cand.shortTitle,
    kind: cand.kind,
    status,
    mode: fetched.mode,
    route: fetched.route,
    url: fetched.url,
    chars: fetched.text.length,
    sha256: fetched.sha256,
    claims: fetched.claims,
    claim1Verified: claim1Ok,
    quotesChecked: quoteRows.length,
    quotesVerified: verifiedNow,
    quotesFlipped: flipped,
    coverageCells: Object.values(cand.coverage).length,
    error: fetched.error,
  };

  return {
    audit,
    persistItem:
      fetched.mode !== "BUNDLED" && persist
        ? {
            refId: cand.id,
            text: fetched.text,
            sha256: fetched.sha256,
            textMode: fetched.mode,
            url: fetched.url,
            bytes: fetched.bytes,
            claimCount: fetched.claims,
          }
        : null,
  };
}

export async function POST(req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();

  let body: { live?: boolean; timeoutMs?: number; ref?: string } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    body = {};
  }

  try {
    const analysis = await loadAnalysis(decodeURIComponent(patentId));
    const live = body.live !== false;

    // Chunked mode: audit ONE reference per request.
    //
    // Auditing the whole corpus fetches every document live and can exceed
    // 150 s, which blows past the 100 s proxy timeout on Cloudflare's free
    // plan (HTTP 524). Accepting a single `ref` lets the UI loop references
    // one at a time so every request stays comfortably inside the limit.
    if (body.ref) {
      const needle = body.ref;
      const single = analysis.candidates.find(
        (c) => c.status === "ELIGIBLE" && (c.id === needle || c.docId === needle || c.shortTitle === needle),
      );
      if (!single) {
        return NextResponse.json(
          {
            error: `No eligible reference “${needle}”`,
            available: analysis.candidates
              .filter((c) => c.status === "ELIGIBLE")
              .map((c) => c.docId),
          },
          { status: 404 },
        );
      }

      const started = Date.now();
      const { audit, persistItem } = await auditReference(
        analysis,
        single,
        live,
        body.timeoutMs,
        true,
      );

      let persisted = 0;
      if (persistItem) {
        const row = await updateCandidateText(persistItem.refId, persistItem);
        if (row) persisted = 1;
      }

      const filingGrade =
        audit.status === "LIVE_VERIFIED" || audit.status === "ARCHIVE_VERIFIED" ? 1 : 0;

      return NextResponse.json({
        patentId: analysis.patent.id,
        pubNumber: analysis.patent.pubNumber,
        chunked: true,
        ref: single.docId,
        summary: {
          eligible: 1,
          filingGrade,
          bundledOnly: audit.status === "BUNDLED_ONLY" ? 1 : 0,
          failed: audit.status === "FETCH_FAILED" ? 1 : 0,
          mismatched: audit.status === "LIVE_MISMATCH" ? 1 : 0,
          persisted,
          targetPatentClaims: null,
          quotesVerifiedAfter: audit.quotesVerified,
          quotesRefusedAfter: audit.quotesChecked - audit.quotesVerified,
        },
        audits: [audit],
        elapsedMs: Date.now() - started,
        generatedAt: new Date().toISOString(),
      });
    }
    const audits: CorpusAudit[] = [];
    const persistable: AuditPersist[] = [];

    for (const cand of analysis.candidates.filter((c) => c.status === "ELIGIBLE")) {
      const { audit, persistItem } = await auditReference(
        analysis,
        cand,
        live,
        body.timeoutMs,
        true,
      );
      audits.push(audit);
      if (persistItem) persistable.push(persistItem);
    }

    // Persist verified live text so every later page reads the real document.
    let persisted = 0;
    for (const p of persistable) {
      const row = await updateCandidateText(p.refId, {
        text: p.text,
        sha256: p.sha256,
        textMode: p.textMode,
        url: p.url,
        bytes: p.bytes,
        claimCount: p.claimCount,
      });
      if (row) persisted += 1;
    }

    // The patent-at-issue itself: replace composed claims with the real ones
    // parsed from Google Patents, so the decomposition runs on actual text.
    let targetPatentClaims: number | null = null;
    const targetDocId = analysis.patent.id;
    if (live && /^[A-Z]{2}[A-Z0-9]+$/.test(targetDocId)) {
      const full = await fetchGooglePatentFull(targetDocId);
      if (full && full.claims.length > 0) {
        targetPatentClaims = full.claims.length;
        await updatePatentClaims(analysis.patent.id, full.claims, {
          title: full.title,
          abstract: full.abstract,
          sourceUrl: full.url,
        });
      }
    }

    const after = persistable.length > 0 ? await loadAnalysis(decodeURIComponent(patentId)) : analysis;
    const filingGrade = audits.filter(
      (a) => a.status === "LIVE_VERIFIED" || a.status === "ARCHIVE_VERIFIED",
    ).length;

    return NextResponse.json({
      patentId: analysis.patent.id,
      pubNumber: analysis.patent.pubNumber,
      summary: {
        eligible: audits.length,
        filingGrade,
        bundledOnly: audits.filter((a) => a.status === "BUNDLED_ONLY").length,
        failed: audits.filter((a) => a.status === "FETCH_FAILED").length,
        mismatched: audits.filter((a) => a.status === "LIVE_MISMATCH").length,
        persisted,
        targetPatentClaims,
        quotesVerifiedAfter: after.stats.quotesVerified,
        quotesRefusedAfter: after.stats.quotesRefused,
      },
      audits,
      solver: after.solver,
      stats: after.stats,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Corpus verification failed" },
      { status: 404 },
    );
  }
}

/** Read-only audit of what is already persisted (no network spent). */
export async function GET(_req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();
  try {
    const analysis = await loadAnalysis(decodeURIComponent(patentId));
    return NextResponse.json({
      patentId: analysis.patent.id,
      candidates: analysis.candidates.map((c) => ({
        refId: c.id,
        docId: c.docId,
        shortTitle: c.shortTitle,
        sha256: c.sha256,
        chars: c.rawText.length,
        digestMatch: c.sha256 === sha256Of(normalizeDocumentText(c.rawText)),
        url: c.url,
        archiveUrl: c.archiveUrl,
        proof: c.proof,
      })),
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Audit read failed" },
      { status: 404 },
    );
  }
}
