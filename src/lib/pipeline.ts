/**
 * pipeline.ts — the hunt analysis: law gate → dedup gate → hybrid rank →
 * verbatim quote gate → exact §102/§103 optimisation.
 *
 * Pure with respect to its inputs, so the API routes, the SSE stream, the
 * export builder and the dossier all read from one computed truth.
 */

import type { CandidateRow, QuoteRow } from "@/db/schema";

import { decomposeClaim, type Limitation, type ParsedClaim } from "./claims";
import {
  computeCoverageMatrix,
  type ComputedCoverageCell,
} from "./coverage";
import { normalizeDocumentText, sha256Of } from "./ingest";
import {
  buildArchivalProof,
  formatCitation,
  type ArchivalProof,
  type CiteableRef,
  type CitationCoords,
} from "./citation";
import {
  computeCutoffs,
  disqualify,
  gateCandidate,
  type CutoffReport,
  type DisqualVerdict,
  type GateResult,
} from "./law";
import { hybridRerank } from "./rerank";
import { splitAroundSpan, verifyQuote, type QuoteVerification } from "./quote";
import {
  buildProblem,
  solve,
  type CoverageEntry,
  type SolveReport,
  type SolverRef,
} from "./solver";
import { getPatent, listCandidates, listQuotes, type PatentRecord } from "./store";

export type CandidateStatus = "ELIGIBLE" | "DISQUALIFIED" | "QUARANTINED" | "REJECTED";

export interface CandidateAnalysis {
  id: string;
  docId: string;
  shortTitle: string;
  source: string;
  kind: string;
  title: string;
  pubDate: string | null;
  country: string | null;
  lang: string;
  url: string | null;
  archiveUrl: string | null;
  waybackTimestamp: string | null;
  sha256: string | null;
  cpc: string[];
  domainTags: string[];
  familyOf: string | null;
  citedOnFace: boolean;
  crossLingual: { nativeTitle: string; translatedTitle: string; queryTerms: string[] } | null;
  rawText: string;
  coverage: Record<number, number>;
  cite: CitationCoords;
  gate: GateResult;
  disqual: DisqualVerdict;
  status: CandidateStatus;
  citation: string;
  proof: ArchivalProof | null;
  rank: number;
  bm25: number;
  dense: number;
  rrf: number;
}

export interface VerifiedQuote {
  id: string;
  candidateId: string;
  candidateShortTitle: string;
  limitationIndex: number;
  text: string;
  page: number | null;
  col: number | null;
  lineStart: number | null;
  lineEnd: number | null;
  para: number | null;
  fig: string | null;
  section: string | null;
  citation: string;
  verification: QuoteVerification;
  span: { before: string; match: string; after: string };
}

export interface HuntStats {
  total: number;
  eligible: number;
  disqualified: number;
  quarantined: number;
  rejected: number;
  quotesChecked: number;
  quotesVerified: number;
  quotesRefused: number;
  coverageCells: number;
  nodesEvaluated: number;
}

export interface HuntAnalysis {
  patent: PatentRecord;
  cutoffs: CutoffReport;
  claim: ParsedClaim;
  limitations: Limitation[];
  candidates: CandidateAnalysis[];
  quotes: VerifiedQuote[];
  cells: CoverageEntry[];
  computedCells: ComputedCoverageCell[];
  coverageMode: "hybrid" | "ir";
  solver: SolveReport;
  stats: HuntStats;
  generatedAt: string;
}

const toCitationCoords = (cite: Record<string, unknown>): CitationCoords => ({
  form: (cite.form ?? "NPL_PAGE") as CitationCoords["form"],
  col: typeof cite.col === "number" ? cite.col : undefined,
  endCol: typeof cite.endCol === "number" ? cite.endCol : undefined,
  lineStart: typeof cite.lineStart === "number" ? cite.lineStart : undefined,
  lineEnd: typeof cite.lineEnd === "number" ? cite.lineEnd : undefined,
  paraStart:
    typeof cite.paraStart === "number"
      ? cite.paraStart
      : typeof cite.para === "number"
        ? cite.para
        : undefined,
  paraEnd: typeof cite.paraEnd === "number" ? cite.paraEnd : undefined,
  page: typeof cite.page === "number" ? cite.page : undefined,
  fig: typeof cite.fig === "string" ? cite.fig : undefined,
  section: typeof cite.section === "string" ? cite.section : undefined,
});

const citeable = (c: {
  docId: string;
  kind: string;
  shortTitle: string;
  lang: string;
}): CiteableRef => ({
  docId: c.docId,
  kind: (c.kind === "FOREIGN_PATENT"
    ? "FOREIGN_PATENT"
    : c.kind === "PUBLICATION"
      ? "PUBLICATION"
      : c.kind === "NPL"
        ? "NPL"
        : "US_PATENT") as CiteableRef["kind"],
  shortTitle: c.shortTitle,
  nplSlug: c.kind === "NPL" ? c.shortTitle : undefined,
});

function statusFor(gate: GateResult, disqual: DisqualVerdict): CandidateStatus {
  if (disqual.disqualified) return "DISQUALIFIED";
  if (gate.verdict === "UNVERIFIED_DATE") return "QUARANTINED";
  if (gate.verdict === "REJECTED_AFTER_CUTOFF") return "REJECTED";
  return "ELIGIBLE";
}

export function analyze(
  patent: PatentRecord,
  candidateRows: CandidateRow[],
  quoteRows: QuoteRow[],
  opts: { coverageMode?: "hybrid" | "ir" } = {},
): HuntAnalysis {
  const cutoffs = computeCutoffs({
    earliestPriorityDate: patent.earliestPriorityDate,
    usActualFilingDate: patent.usActualFilingDate,
    effectiveFilingDate: patent.effectiveFilingDate,
    publicationDate: patent.publicationDate,
  });

  const claimSpec = patent.claims.find((c) => c.independent) ?? patent.claims[0];
  if (!claimSpec) throw new Error(`Patent ${patent.pubNumber} has no claims`);
  const claim = decomposeClaim(claimSpec.text, claimSpec.number, claimSpec.independent);

  // ---- Gate every candidate: date gate first, then the dedup/family gate ----
  const analyses: CandidateAnalysis[] = candidateRows.map((row) => {
    const gate = gateCandidate(row.pubDate, cutoffs, {
      archivalEvidence: Boolean(row.archiveUrl) || Boolean(row.waybackTimestamp),
    });

    // Family membership is checked first inside disqualify(); NPL cited on the
    // face is often listed by description rather than by document number, so
    // the ingest-time citedOnFace flag is authoritative for those.
    let disqual = disqualify(row.docId, patent.citedRefs, patent.family);
    if (!disqual.disqualified && row.citedOnFace) {
      disqual = {
        disqualified: true,
        reason: "CITED_ON_FACE — reference is already cited on the face of the patent-at-issue",
        matchedRef: row.docId,
      };
    }
    const status = statusFor(gate, disqual);
    const coords = toCitationCoords(row.cite as Record<string, unknown>);
    let citation: string;
    try {
      citation = formatCitation(citeable(row), coords);
    } catch {
      citation = row.shortTitle;
    }

    const resolvedSha =
      row.sha256 ||
      (row.rawText ? sha256Of(normalizeDocumentText(row.rawText)) : null);

    let proof: ArchivalProof | null = null;
    if (row.archiveUrl && row.waybackTimestamp) {
      proof = buildArchivalProof({
        timestamp: row.waybackTimestamp,
        originalUrl: row.archiveUrl.replace(
          /^https?:\/\/web\.archive\.org\/web\/\d{14}id_\//,
          "",
        ),
        httpStatus: 200,
        pdfCreationDate: row.pdfCreationDate ?? undefined,
        pdfModDate: row.pdfModDate ?? undefined,
        digest: row.digest ?? undefined,
        sha256: resolvedSha ?? "",
      });
    }

    return {
      id: row.id,
      docId: row.docId,
      shortTitle: row.shortTitle,
      source: row.source,
      kind: row.kind,
      title: row.title,
      pubDate: row.pubDate,
      country: row.country,
      lang: row.lang,
      url: row.url,
      archiveUrl: row.archiveUrl,
      waybackTimestamp: row.waybackTimestamp,
      sha256: resolvedSha,
      cpc: (row.cpc as string[] | null) ?? [],
      domainTags: (row.domainTags as string[] | null) ?? [],
      familyOf: row.familyOf,
      citedOnFace: row.citedOnFace,
      crossLingual: (row.crossLingual as CandidateAnalysis["crossLingual"]) ?? null,
      rawText: row.rawText ?? "",
      coverage: (row.coverage as Record<string, number> | null) ?? {},
      cite: coords,
      gate,
      disqual,
      status,
      citation,
      proof,
      rank: 0,
      bm25: 0,
      dense: 0,
      rrf: 0,
    };
  });

  // ---- Hybrid rank (BM25 + local dense, fused with RRF k=60) ----
  const hits = hybridRerank(
    `${claim.text} ${patent.title}`,
    analyses.map((a) => ({ id: a.id, tokens: `${a.title} ${a.rawText}`.split(/\s+/) })),
  );
  const hitById = new Map(hits.map((h, i) => [h.id, { ...h, rank: i + 1 }]));
  for (const a of analyses) {
    const hit = hitById.get(a.id);
    if (hit) {
      a.rank = hit.rank;
      a.bm25 = hit.bm25;
      a.dense = hit.dense;
      a.rrf = hit.rrf;
    }
  }
  analyses.sort((x, y) => x.rank - y.rank || x.id.localeCompare(y.id));

  // ---- Verbatim quote gate ----
  const rawById = new Map(analyses.map((a) => [a.id, a.rawText]));
  const shortById = new Map(analyses.map((a) => [a.id, a.shortTitle]));
  const candidateCitation = new Map(analyses.map((a) => [a.id, a.citation]));

  const quotes: VerifiedQuote[] = quoteRows.map((q) => {
    const raw = rawById.get(q.candidateId) ?? "";
    const verification = verifyQuote(q.text, raw);
    const span = splitAroundSpan(raw, verification.startOffset, verification.endOffset);
    const coords: CitationCoords = {
      form: (q.para != null
        ? "PUB_PARA"
        : q.col != null
          ? "US_PATENT_COL_LINE"
          : q.fig
            ? "NPL_PAGE_FIG"
            : q.section
              ? "NPL_SEC_PAGE"
              : "NPL_PAGE") as CitationCoords["form"],
      paraStart: q.para ?? undefined,
      paraEnd: q.para ?? undefined,
      col: q.col ?? undefined,
      lineStart: q.lineStart ?? undefined,
      lineEnd: q.lineEnd ?? undefined,
      page: q.page ?? undefined,
      fig: q.fig ?? undefined,
      section: q.section ?? undefined,
    };
    const ref = analyses.find((a) => a.id === q.candidateId);
    let citation = candidateCitation.get(q.candidateId) ?? "";
    if (ref) {
      try {
        citation = formatCitation(citeable(ref), coords);
      } catch {
        citation = `${shortById.get(q.candidateId) ?? ""} ${candidateCitation.get(q.candidateId) ?? ""}`.trim();
      }
    }
    return {
      id: q.id,
      candidateId: q.candidateId,
      candidateShortTitle: shortById.get(q.candidateId) ?? q.candidateId,
      limitationIndex: q.limitationIndex,
      text: q.text,
      page: q.page,
      col: q.col,
      lineStart: q.lineStart,
      lineEnd: q.lineEnd,
      para: q.para,
      fig: q.fig,
      section: q.section,
      citation,
      verification,
      span,
    };
  });

  // ---- Exact §102 / §103 optimisation over the eligible set only ----
  const eligible = analyses.filter((a) => a.status === "ELIGIBLE");
  const solverRefs: SolverRef[] = eligible.map((a) => {
    const bar102b = cutoffs.bars.find((b) => b.id === "102b");
    const beforeBar =
      Boolean(bar102b) && Boolean(a.pubDate) && (a.pubDate as string) < (bar102b?.cutoff ?? "");
    return {
      id: a.id,
      shortTitle: a.shortTitle,
      docId: a.docId,
      kind: a.kind as SolverRef["kind"],
      cpc: a.cpc,
      domainTags: a.domainTags,
      statutoryBar: beforeBar,
      nonEnglish: a.lang !== "en",
      npl: a.kind === "NPL",
    };
  });

  const coverageMode = opts.coverageMode ?? "hybrid";
  const computedCells = computeCoverageMatrix(
    claim.limitations.map((l) => ({
      index: l.index,
      text: l.text,
      weight: l.weight,
    })),
    eligible.map((a) => ({
      id: a.id,
      docId: a.docId,
      shortTitle: a.shortTitle,
      title: a.title,
      lang: a.lang,
      rawText: a.rawText,
      citation: a.citation,
      translatedTitle: a.crossLingual?.translatedTitle ?? null,
      nativeTitle: a.crossLingual?.nativeTitle ?? null,
    })),
    quotes.map((q) => ({
      id: q.id,
      candidateId: q.candidateId,
      limitationIndex: q.limitationIndex,
      text: q.text,
      status: q.verification.status,
      ratio: q.verification.ratio,
      citation: q.citation,
    })),
  );

  // Auto-backfill coverage for any candidate with no stored coverage map (or
  // replace entirely when pure IR mode is requested).
  for (const a of eligible) {
    const hasManual = Object.keys(a.coverage).length > 0;
    if (!hasManual || coverageMode === "ir") {
      const derived: Record<number, number> = {};
      for (const cc of computedCells) {
        if (cc.refId === a.id && cc.score > 0) {
          derived[cc.limitationIndex] = cc.score;
        }
      }
      a.coverage = derived;
    }
  }

  const cells: CoverageEntry[] = eligible.flatMap((a) =>
    Object.entries(a.coverage).map(([idx, score]) => ({
      refId: a.id,
      limitationIndex: Number(idx),
      score: Number(score),
      citation: a.citation,
    })),
  );

  const problem = buildProblem({
    limitations: claim.limitations.map((l) => ({
      index: l.index,
      weight: l.weight,
      binary: true,
      label: `L${l.index + 1}`,
    })),
    refs: solverRefs,
    coverage: cells,
  });

  const solver = solve(problem);

  const stats: HuntStats = {
    total: analyses.length,
    eligible: analyses.filter((a) => a.status === "ELIGIBLE").length,
    disqualified: analyses.filter((a) => a.status === "DISQUALIFIED").length,
    quarantined: analyses.filter((a) => a.status === "QUARANTINED").length,
    rejected: analyses.filter((a) => a.status === "REJECTED").length,
    quotesChecked: quotes.length,
    quotesVerified: quotes.filter((q) => q.verification.status === "VERIFIED").length,
    quotesRefused: quotes.filter((q) => q.verification.status === "MISMATCH").length,
    coverageCells: cells.length,
    nodesEvaluated: solver.nodesEvaluated,
  };

  return {
    patent,
    cutoffs,
    claim,
    limitations: claim.limitations,
    candidates: analyses,
    quotes,
    cells,
    computedCells,
    coverageMode,
    solver,
    stats,
    generatedAt: new Date().toISOString(),
  };
}

/** Load + analyse for a patent id (DB first, bundled corpus as fallback). */
export async function loadAnalysis(
  patentId?: string,
  opts: { coverageMode?: "hybrid" | "ir" } = {},
): Promise<HuntAnalysis> {
  const patent = await getPatent(patentId ?? "US10397374B2");
  if (!patent) throw new Error(`Unknown patent: ${patentId}`);
  const [candidateRows, quoteRows] = await Promise.all([
    listCandidates(patent.id),
    listQuotes(patent.id),
  ]);
  return analyze(patent, candidateRows, quoteRows, opts);
}

/**
 * Apply manual coverage overrides (the practitioner's own reading of the
 * reference) and re-solve. Overrides are clamped to [0, 1].
 */
export function withOverrides(
  analysis: HuntAnalysis,
  overrides: { refId: string; limitationIndex: number; score: number }[],
): HuntAnalysis {
  if (!overrides.length) return analysis;
  const map = new Map(analysis.candidates.map((c) => [c.id, c]));
  const cells: CoverageEntry[] = analysis.cells.filter(
    (c) => !overrides.some((o) => o.refId === c.refId && o.limitationIndex === c.limitationIndex),
  );
  for (const o of overrides) {
    const target = map.get(o.refId);
    if (!target || target.status !== "ELIGIBLE") continue;
    const score = Math.max(0, Math.min(1, Number(o.score)));
    cells.push({
      refId: o.refId,
      limitationIndex: o.limitationIndex,
      score,
      citation: target.citation,
    });
  }

  const eligible = analysis.candidates.filter((c) => c.status === "ELIGIBLE");
  const solverRefs: SolverRef[] = eligible.map((a) => ({
    id: a.id,
    shortTitle: a.shortTitle,
    docId: a.docId,
    kind: a.kind as SolverRef["kind"],
    cpc: a.cpc,
    domainTags: a.domainTags,
    statutoryBar: Boolean(a.pubDate) && (a.pubDate as string) < "2016-09-22",
    nonEnglish: a.lang !== "en",
    npl: a.kind === "NPL",
  }));

  const solver = solve(
    buildProblem({
      limitations: analysis.limitations.map((l) => ({
        index: l.index,
        weight: l.weight,
        binary: true,
        label: `L${l.index + 1}`,
      })),
      refs: solverRefs,
      coverage: cells,
    }),
  );

  return {
    ...analysis,
    cells,
    solver,
    stats: { ...analysis.stats, nodesEvaluated: solver.nodesEvaluated },
    generatedAt: new Date().toISOString(),
  };
}
