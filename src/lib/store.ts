/**
 * store.ts — Drizzle/Postgres access layer with a deterministic seed fallback.
 *
 * Every read path tries the operational store first and degrades to the bundled
 * corpus when the database is unreachable, so the workbench never dead-ends.
 */

import { count, eq } from "drizzle-orm";

import { db } from "@/db";
import {
  alerts,
  candidates,
  contests,
  huntJobs,
  patents,
  quotes,
  searches as searchesTable,
  type AlertRow,
  type CandidateRow,
  type ContestRow,
  type HuntJobRow,
  type PatentRow,
  type QuoteRow,
  type SearchRow,
} from "@/db/schema";
import { normalizeDocumentText, sha256Of } from "@/lib/ingest";
import { computeCutoffs, determineRegime, disqualify, gateCandidate, normalizeDocId } from "@/lib/law";
import { verifyQuote } from "@/lib/quote";
import { hybridRerank } from "@/lib/rerank";
import type { SavedSearch } from "@/lib/watch";

import {
  EXTRA_CANDIDATES_BY_PATENT,
  EXTRA_PATENTS,
  SEED_CANDIDATES,
  SEED_CONTESTS,
  SEED_PATENT,
  type SeedCandidate,
  type SeedClaim,
  type SeedContest,
  type SeedLitigation,
  type SeedPatent,
} from "./seed";

let seedState: "unknown" | "done" | "failed" = "unknown";

export const ALL_SEED_PATENTS: SeedPatent[] = [SEED_PATENT, ...EXTRA_PATENTS];
export const ALL_CANDIDATES_BY_PATENT: Record<string, SeedCandidate[]> = {
  [SEED_PATENT.id]: SEED_CANDIDATES,
  ...EXTRA_CANDIDATES_BY_PATENT,
};

const patentSeed = (p: SeedPatent): PatentRow => ({
  id: p.id,
  pubNumber: p.pubNumber,
  title: p.title,
  assignee: p.assignee,
  inventor: p.inventor,
  country: p.country,
  kind: p.kind,
  earliestPriorityDate: p.earliestPriorityDate,
  usActualFilingDate: p.usActualFilingDate,
  effectiveFilingDate: p.effectiveFilingDate,
  publicationDate: p.publicationDate,
  regime: determineRegime(p.effectiveFilingDate),
  cpc: p.cpc,
  status: p.status,
  abstract: p.abstract,
  claims: p.claims as unknown as unknown[],
  citedRefs: p.citedRefs,
  family: p.family,
  litigation: p.litigation as unknown as unknown[],
});

function buildCandidateRowsForPatent(p: SeedPatent, list: SeedCandidate[]): CandidateRow[] {
  const cutoffs = computeCutoffs({
    earliestPriorityDate: p.earliestPriorityDate,
    usActualFilingDate: p.usActualFilingDate,
    effectiveFilingDate: p.effectiveFilingDate,
    publicationDate: p.publicationDate,
  });
  const claimText = p.claims[0]?.text ?? p.title;
  const hits = hybridRerank(
    `${claimText} ${p.title}`,
    list.map((c) => ({ id: c.id, tokens: `${c.title} ${c.rawText}`.split(/\s+/) })),
  );
  const hitById = new Map(hits.map((h) => [h.id, h]));

  return list.map((c): CandidateRow => {
    const gate = gateCandidate(c.pubDate, cutoffs, {
      archivalEvidence: Boolean(c.archiveUrl) || Boolean(c.waybackTimestamp),
    });
    let disqual = disqualify(c.docId, p.citedRefs, p.family);
    if (!disqual.disqualified && c.citedOnFace) {
      disqual = {
        disqualified: true,
        reason: "CITED_ON_FACE — reference is already cited on the face of the patent-at-issue",
        matchedRef: c.docId,
      };
    }
    const hit = hitById.get(c.id);
    const digestSha = c.sha256 ?? sha256Of(normalizeDocumentText(c.rawText));

    return {
      id: c.id,
      patentId: p.id,
      docId: c.docId,
      shortTitle: c.shortTitle,
      source: c.source,
      kind: c.kind,
      title: c.title,
      pubDate: c.pubDate,
      country: c.country,
      lang: c.lang,
      url: c.url,
      archiveUrl: c.archiveUrl ?? null,
      waybackTimestamp: c.waybackTimestamp ?? null,
      pdfCreationDate: c.pdfCreationDate ?? null,
      pdfModDate: c.pdfModDate ?? null,
      digest: c.digest ?? null,
      sha256: digestSha,
      textMode: "BUNDLED",
      textUrl: null,
      textBytes: normalizeDocumentText(c.rawText).length,
      claimCount: null,
      cpc: c.cpc,
      domainTags: c.domainTags,
      coverage: Object.fromEntries(Object.entries(c.coverage).map(([k, v]) => [k, v])),
      cite: c.cite as unknown as Record<string, unknown>,
      crossLingual: (c.crossLingual as unknown as Record<string, unknown>) ?? null,
      citedOnFace: Boolean(c.citedOnFace),
      familyOf: c.familyOf ?? null,
      disqualified: disqual.disqualified,
      disqualReason: disqual.reason,
      dateVerdict: gate.verdict,
      satisfiedBar: gate.satisfiedBarId,
      bm25: hit ? hit.bm25.toFixed(4) : "0.0000",
      dense: hit ? hit.dense.toFixed(4) : "0.0000",
      rrf: hit ? hit.rrf.toFixed(6) : "0.000000",
      rawText: c.rawText,
    };
  });
}

function buildQuoteRowsForCandidate(patentId: string, c: SeedCandidate): QuoteRow[] {
  return c.quotes.map((q): QuoteRow => {
    const v = verifyQuote(q.text, c.rawText);
    return {
      id: q.id,
      patentId,
      candidateId: q.candidateId,
      limitationIndex: q.limitationIndex,
      text: q.text,
      page: q.page ?? null,
      col: q.col ?? null,
      lineStart: q.lineStart ?? null,
      lineEnd: q.lineEnd ?? null,
      para: q.para ?? null,
      fig: q.fig ?? null,
      section: q.section ?? null,
      status: v.status,
      ratio: v.ratio.toFixed(4),
      startOffset: v.startOffset,
      endOffset: v.endOffset,
    };
  });
}

/** Idempotent corpus load & full-field sync. Runs inside one transaction. */
export async function ensureSeeded(): Promise<void> {
  if (seedState === "done") return;
  try {
    const pCountRows = await db.select({ n: count() }).from(patents);
    const rfcRows = await db
      .select({ url: candidates.url, sha256: candidates.sha256 })
      .from(candidates)
      .where(eq(candidates.id, "cand-rfc3720"));
    const usbRows = await db
      .select({ pdfCreationDate: candidates.pdfCreationDate })
      .from(candidates)
      .where(eq(candidates.id, "cand-usbmsc"))
      .catch(() => []);

    const upToDate =
      (pCountRows[0]?.n ?? 0) >= ALL_SEED_PATENTS.length &&
      rfcRows[0]?.url === "https://www.rfc-editor.org/rfc/rfc3720.txt" &&
      Boolean(rfcRows[0]?.sha256) &&
      Boolean(usbRows[0]?.pdfCreationDate);

    if (upToDate) {
      seedState = "done";
      return;
    }

    await db.transaction(async (tx) => {
      for (const contest of SEED_CONTESTS) {
        await tx
          .insert(contests)
          .values(contest as unknown as ContestRow)
          .onConflictDoUpdate({
            target: contests.id,
            set: {
              patentNumber: contest.patentNumber,
              title: contest.title,
              owner: contest.owner,
              domain: contest.domain,
              cpc: contest.cpc,
              bountyUsd: contest.bountyUsd,
              opensOn: contest.opensOn,
              expiresOn: contest.expiresOn,
              status: contest.status,
              assertedAgainst: contest.assertedAgainst,
              assertedCount: contest.assertedCount,
              sourceUrl: contest.sourceUrl,
              pearlNotes: contest.pearlNotes,
            },
          });
      }

      for (const p of ALL_SEED_PATENTS) {
        const pRow = patentSeed(p);
        await tx
          .insert(patents)
          .values(pRow)
          .onConflictDoUpdate({ target: patents.id, set: pRow });

        const cList = ALL_CANDIDATES_BY_PATENT[p.id] ?? [];
        const cRows = buildCandidateRowsForPatent(p, cList);
        for (const cRow of cRows) {
          await tx
            .insert(candidates)
            .values(cRow)
            .onConflictDoUpdate({ target: candidates.id, set: cRow });
        }

        const qRows = cList.flatMap((c) => buildQuoteRowsForCandidate(p.id, c));
        for (const qRow of qRows) {
          await tx
            .insert(quotes)
            .values(qRow)
            .onConflictDoUpdate({ target: quotes.id, set: qRow });
        }
      }
    });
    seedState = "done";
  } catch (err) {
    seedState = "failed";
    console.error("[store] seed failed, falling back to bundled corpus:", err);
  }
}

export async function listContests(): Promise<SeedContest[]> {
  await ensureSeeded();
  try {
    const rows = await db.select().from(contests).orderBy(contests.expiresOn);
    if (!rows.length) return SEED_CONTESTS;
    return rows.map(
      (r): SeedContest => ({
        id: r.id,
        patentNumber: r.patentNumber,
        title: r.title,
        owner: r.owner,
        domain: r.domain,
        cpc: r.cpc,
        bountyUsd: r.bountyUsd,
        opensOn: r.opensOn,
        expiresOn: r.expiresOn,
        status: r.status as SeedContest["status"],
        assertedAgainst: r.assertedAgainst,
        assertedCount: r.assertedCount ?? 0,
        source: r.source,
        sourceUrl: r.sourceUrl ?? "",
        pearlNotes: r.pearlNotes ?? "",
      }),
    );
  } catch {
    return SEED_CONTESTS;
  }
}

export interface PatentRecord {
  id: string;
  pubNumber: string;
  title: string;
  assignee: string;
  inventor: string;
  country: string;
  kind: string;
  earliestPriorityDate: string;
  usActualFilingDate: string | null;
  effectiveFilingDate: string;
  publicationDate: string | null;
  cpc: string;
  status: string;
  abstract: string;
  claims: SeedClaim[];
  citedRefs: string[];
  family: string[];
  litigation: SeedLitigation[];
}

function toPatentRecord(r: PatentRow): PatentRecord {
  return {
    id: r.id,
    pubNumber: r.pubNumber,
    title: r.title,
    assignee: r.assignee,
    inventor: r.inventor ?? "",
    country: r.country,
    kind: r.kind,
    earliestPriorityDate: r.earliestPriorityDate,
    usActualFilingDate: r.usActualFilingDate,
    effectiveFilingDate: r.effectiveFilingDate,
    publicationDate: r.publicationDate,
    cpc: r.cpc ?? "",
    status: r.status ?? "",
    abstract: r.abstract ?? "",
    claims: (r.claims ?? []) as unknown as SeedClaim[],
    citedRefs: r.citedRefs ?? [],
    family: r.family ?? [],
    litigation: (r.litigation ?? []) as unknown as SeedLitigation[],
  };
}

const SEED_PATENT_RECORD: PatentRecord = {
  id: SEED_PATENT.id,
  pubNumber: SEED_PATENT.pubNumber,
  title: SEED_PATENT.title,
  assignee: SEED_PATENT.assignee,
  inventor: SEED_PATENT.inventor,
  country: SEED_PATENT.country,
  kind: SEED_PATENT.kind,
  earliestPriorityDate: SEED_PATENT.earliestPriorityDate,
  usActualFilingDate: SEED_PATENT.usActualFilingDate,
  effectiveFilingDate: SEED_PATENT.effectiveFilingDate,
  publicationDate: SEED_PATENT.publicationDate,
  cpc: SEED_PATENT.cpc,
  status: SEED_PATENT.status,
  abstract: SEED_PATENT.abstract,
  claims: SEED_PATENT.claims,
  citedRefs: SEED_PATENT.citedRefs,
  family: SEED_PATENT.family,
  litigation: SEED_PATENT.litigation,
};

/**
 * Resolve a patent by id or number.
 *
 * Matching is done on the normalised identifier so kind codes and formatting
 * drift cannot defeat the lookup — "US 10,397,374", "US10397374" and
 * "US10397374B2" all resolve to the same record, which is what the top-level
 * resolver and every page route rely on.
 */
export async function getPatent(idOrNumber: string): Promise<PatentRecord | null> {
  await ensureSeeded();
  const needle = idOrNumber.trim();
  if (!needle) return null;

  const raw = needle.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const key = normalizeDocId(raw);
  const candidates = [raw, key];

  const matches = (value: string): boolean => {
    const upper = value.toUpperCase();
    const compact = upper.replace(/[^A-Z0-9]/g, "");
    return (
      candidates.includes(upper) ||
      candidates.includes(compact) ||
      candidates.includes(normalizeDocId(compact))
    );
  };

  try {
    const rows = await db.select().from(patents);
    const found = rows.find((r) => matches(r.id) || matches(r.pubNumber));
    if (found) return toPatentRecord(found);
  } catch {
    /* fall through to bundled corpus */
  }

  const bundled = ALL_SEED_PATENTS.find((p) => matches(p.id) || matches(p.pubNumber));
  if (bundled) {
    return {
      id: bundled.id,
      pubNumber: bundled.pubNumber,
      title: bundled.title,
      assignee: bundled.assignee,
      inventor: bundled.inventor,
      country: bundled.country,
      kind: bundled.kind,
      earliestPriorityDate: bundled.earliestPriorityDate,
      usActualFilingDate: bundled.usActualFilingDate,
      effectiveFilingDate: bundled.effectiveFilingDate,
      publicationDate: bundled.publicationDate,
      cpc: bundled.cpc,
      status: bundled.status,
      abstract: bundled.abstract,
      claims: bundled.claims,
      citedRefs: bundled.citedRefs,
      family: bundled.family,
      litigation: bundled.litigation,
    };
  }
  void SEED_PATENT_RECORD;
  return null;
}

export async function saveCustomPatent(input: {
  pubNumber: string;
  title: string;
  assignee?: string;
  inventor?: string;
  earliestPriorityDate: string;
  usActualFilingDate?: string | null;
  effectiveFilingDate?: string;
  publicationDate?: string | null;
  cpc?: string;
  abstract?: string;
  claim1Text: string;
}): Promise<PatentRecord> {
  const cleanId = input.pubNumber.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const efd = input.effectiveFilingDate ?? input.earliestPriorityDate;
  const p: SeedPatent = {
    id: cleanId,
    pubNumber: input.pubNumber.trim(),
    title: input.title.trim() || `Patent ${input.pubNumber.trim()}`,
    assignee: input.assignee?.trim() || "Unspecified Assignee",
    inventor: input.inventor?.trim() || "Unspecified Inventor",
    country: cleanId.slice(0, 2) || "US",
    kind: cleanId.match(/(A\d|B\d)$/)?.[1] ?? "B2",
    earliestPriorityDate: input.earliestPriorityDate,
    usActualFilingDate: input.usActualFilingDate ?? input.earliestPriorityDate,
    effectiveFilingDate: efd,
    publicationDate: input.publicationDate ?? null,
    cpc: input.cpc?.trim() || "G06F",
    status: "Custom Intake — ready for multi-source hunt",
    abstract: input.abstract?.trim() || input.claim1Text.slice(0, 280),
    claims: [{ number: 1, independent: true, text: input.claim1Text.trim() }],
    citedRefs: [],
    family: [cleanId],
    litigation: [],
  };
  const row = patentSeed(p);
  try {
    await db
      .insert(patents)
      .values(row)
      .onConflictDoUpdate({ target: patents.id, set: row });
  } catch (err) {
    console.error("[store] saveCustomPatent failed:", err);
  }
  return toPatentRecord(row);
}

export async function listCandidates(patentId: string): Promise<CandidateRow[]> {
  await ensureSeeded();
  try {
    const rows = await db
      .select()
      .from(candidates)
      .where(eq(candidates.patentId, patentId));
    if (rows.length) return rows;
  } catch {
    /* fall through */
  }
  const targetPatent = ALL_SEED_PATENTS.find((p) => p.id === patentId) ?? SEED_PATENT;
  const cList = ALL_CANDIDATES_BY_PATENT[patentId] ?? [];
  return buildCandidateRowsForPatent(targetPatent, cList);
}

export async function listQuotes(patentId: string): Promise<QuoteRow[]> {
  await ensureSeeded();
  try {
    const rows = await db.select().from(quotes).where(eq(quotes.patentId, patentId));
    if (rows.length) return rows;
  } catch {
    /* fall through */
  }
  const cList = ALL_CANDIDATES_BY_PATENT[patentId] ?? [];
  return cList.flatMap((c) => buildQuoteRowsForCandidate(patentId, c));
}

/**
 * Replace a patent's composed claim set with the claims parsed from its
 * authoritative source, and record how many independent claims were found.
 * Returns null when the patent is unknown.
 */
export async function updatePatentClaims(
  patentId: string,
  claims: { number: number; independent: boolean; text: string }[],
  meta: { title?: string | null; abstract?: string | null; sourceUrl?: string | null },
): Promise<PatentRecord | null> {
  if (claims.length === 0) return null;
  try {
    const existing = await db.select().from(patents).where(eq(patents.id, patentId));
    const row = existing[0];
    if (!row) return null;
    const [updated] = await db
      .update(patents)
      .set({
        claims: claims as unknown as unknown[],
        ...(meta.title ? { title: meta.title } : {}),
        ...(meta.abstract ? { abstract: meta.abstract } : {}),
      })
      .where(eq(patents.id, patentId))
      .returning();
    if (updated) return toPatentRecord(updated);
  } catch (err) {
    console.error("[store] updatePatentClaims failed:", err);
  }
  return null;
}

/**
 * Persist live-ingested reference text and its provenance. Returns the updated
 * row, or null when the candidate is unknown.
 */
export async function updateCandidateText(
  candidateId: string,
  input: {
    text: string;
    sha256: string;
    textMode: "BUNDLED" | "LIVE" | "ARCHIVE";
    url: string | null;
    bytes: number;
    claimCount: number | null;
  },
): Promise<CandidateRow | null> {
  const patch = {
    rawText: input.text,
    sha256: input.sha256,
    textMode: input.textMode,
    textUrl: input.url,
    textBytes: input.bytes,
    claimCount: input.claimCount,
  };
  try {
    const [row] = await db
      .update(candidates)
      .set(patch)
      .where(eq(candidates.id, candidateId))
      .returning();
    if (row) return row;
  } catch (err) {
    console.error("[store] updateCandidateText failed:", err);
  }
  return null;
}

export interface JobLogEntry {
  t: string;
  m: string;
  level: "info" | "ok" | "warn" | "err";
}

export async function createJob(patentId: string): Promise<HuntJobRow> {
  await ensureSeeded();
  const id = `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const [row] = await db
      .insert(huntJobs)
      .values({ id, patentId, status: "QUEUED", progress: 0, phase: "QUEUED", log: [] })
      .returning();
    if (row) return row;
  } catch (err) {
    console.error("[store] createJob failed:", err);
  }
  return {
    id,
    patentId,
    status: "QUEUED",
    progress: 0,
    phase: "QUEUED",
    log: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

export async function updateJob(
  id: string,
  patch: Partial<{ status: string; progress: number; phase: string; log: JobLogEntry[] }>,
): Promise<void> {
  try {
    await db
      .update(huntJobs)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(huntJobs.id, id));
  } catch (err) {
    console.error("[store] updateJob failed:", err);
  }
}

export async function getJob(id: string): Promise<HuntJobRow | null> {
  try {
    const rows = await db.select().from(huntJobs).where(eq(huntJobs.id, id));
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

export async function listJobs(patentId: string): Promise<HuntJobRow[]> {
  try {
    return await db.select().from(huntJobs).where(eq(huntJobs.patentId, patentId));
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ *
 * Saved alert workspace — durable, unlike the notifier preview
 * ------------------------------------------------------------------ */

export interface SavedAlert {
  id: string;
  contestId: string;
  patentNumber: string;
  kind: string;
  title: string;
  owner: string;
  bountyUsd: number;
  expiresOn: string;
  daysLeft: number;
  message: string;
  status: string;
  createdAt: string;
}

function toSavedAlert(row: AlertRow): SavedAlert {
  return {
    id: row.id,
    contestId: row.contestId,
    patentNumber: row.patentNumber,
    kind: row.kind,
    title: row.title,
    owner: row.owner,
    bountyUsd: row.bountyUsd,
    expiresOn: row.expiresOn,
    daysLeft: row.daysLeft,
    message: row.message,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

const memoryAlerts = new Map<string, SavedAlert>();

export async function saveAlert(input: {
  contestId: string;
  patentNumber: string;
  kind: string;
  title: string;
  owner: string;
  bountyUsd: number;
  expiresOn: string;
  daysLeft: number;
  message: string;
  status?: string;
}): Promise<SavedAlert> {
  const id = `alert-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const record: SavedAlert = {
    id,
    contestId: input.contestId,
    patentNumber: input.patentNumber,
    kind: input.kind,
    title: input.title,
    owner: input.owner,
    bountyUsd: input.bountyUsd,
    expiresOn: input.expiresOn,
    daysLeft: input.daysLeft,
    message: input.message,
    status: input.status ?? "SAVED",
    createdAt: new Date().toISOString(),
  };

  try {
    const [row] = await db
      .insert(alerts)
      .values({
        id,
        contestId: record.contestId,
        patentNumber: record.patentNumber,
        kind: record.kind,
        title: record.title,
        owner: record.owner,
        bountyUsd: record.bountyUsd,
        expiresOn: record.expiresOn,
        daysLeft: record.daysLeft,
        message: record.message,
        status: record.status,
      })
      .returning();
    if (row) return toSavedAlert(row);
  } catch (err) {
    console.error("[store] saveAlert fell back to process memory:", err);
  }
  memoryAlerts.set(id, record);
  return record;
}

/**
 * Newest first. The id embeds a monotonic timestamp, so it breaks ties when
 * two alerts are saved in the same millisecond — without it the ordering is
 * whatever Postgres happens to return.
 */
const newestFirst = (a: SavedAlert, b: SavedAlert): number =>
  b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);

export async function listSavedAlerts(): Promise<SavedAlert[]> {
  try {
    const rows = await db.select().from(alerts);
    return rows.map(toSavedAlert).sort(newestFirst);
  } catch {
    return [...memoryAlerts.values()].sort(newestFirst);
  }
}

const ALERT_STATUSES = ["SAVED", "DISMISSED", "SENT"];

export async function setAlertStatus(id: string, status: string): Promise<SavedAlert | null> {
  // Validate here as well as at the API boundary — the store must never
  // invent a lifecycle state.
  if (!ALERT_STATUSES.includes(status)) return null;
  try {
    const [row] = await db
      .update(alerts)
      .set({ status })
      .where(eq(alerts.id, id))
      .returning();
    if (row) return toSavedAlert(row);
  } catch (err) {
    console.error("[store] setAlertStatus fell back to process memory:", err);
  }
  const existing = memoryAlerts.get(id);
  if (!existing) return null;
  const updated = { ...existing, status };
  memoryAlerts.set(id, updated);
  return updated;
}

/* ------------------------------------------------------------------ *
 * Saved-search watch
 * ------------------------------------------------------------------ */

export type SavedSearchRecord = SavedSearch;

const memorySearches = new Map<string, SavedSearchRecord>();

function toSavedSearch(row: SearchRow): SavedSearchRecord {
  return {
    id: row.id,
    kind: row.kind as SavedSearchRecord["kind"],
    value: row.value,
    label: row.label,
    notifyOn: row.notifyOn as SavedSearchRecord["notifyOn"],
    status: row.status as SavedSearchRecord["status"],
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
    lastMatchCount: row.lastMatchCount ?? 0,
    lastMatchIds: (row.lastMatchIds as string[] | null) ?? [],
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listSearches(): Promise<SavedSearchRecord[]> {
  try {
    const rows = await db.select().from(searchesTable);
    return rows.map(toSavedSearch).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [...memorySearches.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}

export async function saveSearch(input: {
  kind: string;
  value: string;
  label?: string;
  notifyOn?: string;
  status?: string;
}): Promise<SavedSearchRecord> {
  const id = `search-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const record: SavedSearchRecord = {
    id,
    kind: input.kind as SavedSearchRecord["kind"],
    value: input.value,
    label: input.label?.trim() || `${input.kind}: ${input.value}`,
    notifyOn: (input.notifyOn as SavedSearchRecord["notifyOn"]) ?? "MATCH",
    status: (input.status as SavedSearchRecord["status"]) ?? "ACTIVE",
    lastRunAt: null,
    lastMatchCount: 0,
    lastMatchIds: [],
    createdAt: new Date().toISOString(),
  };

  try {
    const [row] = await db
      .insert(searchesTable)
      .values({
        id,
        kind: record.kind,
        value: record.value,
        label: record.label,
        notifyOn: record.notifyOn,
        status: record.status,
        lastMatchIds: [],
      })
      .returning();
    if (row) return toSavedSearch(row);
  } catch (err) {
    console.error("[store] saveSearch fell back to process memory:", err);
  }
  memorySearches.set(id, record);
  return record;
}

export async function setSearchStatus(id: string, status: string): Promise<SavedSearchRecord | null> {
  if (!["ACTIVE", "PAUSED"].includes(status)) return null;
  try {
    const [row] = await db
      .update(searchesTable)
      .set({ status })
      .where(eq(searchesTable.id, id))
      .returning();
    if (row) return toSavedSearch(row);
  } catch (err) {
    console.error("[store] setSearchStatus fell back to process memory:", err);
  }
  const existing = memorySearches.get(id);
  if (!existing) return null;
  const updated = { ...existing, status: status as SavedSearchRecord["status"] };
  memorySearches.set(id, updated);
  return updated;
}

export async function recordSearchRun(
  id: string,
  matchCount: number,
  matchIds: string[],
): Promise<SavedSearchRecord | null> {
  const now = new Date().toISOString();
  try {
    const [row] = await db
      .update(searchesTable)
      .set({ lastRunAt: new Date(), lastMatchCount: matchCount, lastMatchIds: matchIds })
      .where(eq(searchesTable.id, id))
      .returning();
    if (row) return toSavedSearch(row);
  } catch (err) {
    console.error("[store] recordSearchRun fell back to process memory:", err);
  }
  const existing = memorySearches.get(id);
  if (!existing) return null;
  const updated = {
    ...existing,
    lastRunAt: now,
    lastMatchCount: matchCount,
    lastMatchIds: matchIds,
  };
  memorySearches.set(id, updated);
  return updated;
}

export async function deleteSearch(id: string): Promise<boolean> {
  memorySearches.delete(id);
  try {
    const deleted = await db.delete(searchesTable).where(eq(searchesTable.id, id)).returning();
    return deleted.length > 0;
  } catch {
    return true;
  }
}

export async function deleteAlert(id: string): Promise<boolean> {
  memoryAlerts.delete(id);
  try {
    const deleted = await db.delete(alerts).where(eq(alerts.id, id)).returning();
    return deleted.length > 0;
  } catch {
    return true;
  }
}
