import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * Operational state store (the "SQLite operational state" of the reference
 * architecture, realised on PostgreSQL + Drizzle in this deployment target).
 *
 * Contests  -> PATROLL radar rows
 * Patents   -> patent-at-issue records incl. parsed claim sets + cited/family refs
 * Jobs      -> async hunt runs + SSE progress log
 * Candidates-> multi-source retrieval hits with date/dedup/rerank verdicts
 * Quotes    -> verbatim claim-chart quotes with verification coordinates
 */

export const contests = pgTable(
  "contests",
  {
    id: text("id").primaryKey(),
    patentNumber: text("patent_number").notNull(),
    title: text("title").notNull(),
    owner: text("owner").notNull(),
    domain: text("domain").notNull(),
    cpc: text("cpc").notNull(),
    bountyUsd: integer("bounty_usd").notNull(),
    opensOn: date("opens_on").notNull(),
    expiresOn: date("expires_on").notNull(),
    status: text("status").notNull(),
    assertedAgainst: text("asserted_against"),
    assertedCount: integer("asserted_count").default(0),
    source: text("source").notNull().default("PATROLL"),
    sourceUrl: text("source_url"),
    pearlNotes: text("pearl_notes"),
  },
  (t) => [index("contests_expiry_idx").on(t.expiresOn)],
);

export const patents = pgTable("patents", {
  id: text("id").primaryKey(),
  pubNumber: text("pub_number").notNull().unique(),
  title: text("title").notNull(),
  assignee: text("assignee").notNull(),
  inventor: text("inventor"),
  country: text("country").notNull().default("US"),
  kind: text("kind").notNull().default("B2"),
  earliestPriorityDate: date("earliest_priority_date").notNull(),
  usActualFilingDate: date("us_actual_filing_date"),
  effectiveFilingDate: date("effective_filing_date").notNull(),
  publicationDate: date("publication_date"),
  regime: text("regime").notNull(),
  cpc: text("cpc"),
  status: text("status"),
  abstract: text("abstract"),
  claims: jsonb("claims").$type<unknown[]>().notNull(),
  citedRefs: jsonb("cited_refs").$type<string[]>().notNull().default([]),
  family: jsonb("family").$type<string[]>().notNull().default([]),
  litigation: jsonb("litigation").$type<unknown[]>().notNull().default([]),
});

export const huntJobs = pgTable(
  "hunt_jobs",
  {
    id: text("id").primaryKey(),
    patentId: text("patent_id").notNull(),
    status: text("status").notNull().default("QUEUED"),
    progress: integer("progress").notNull().default(0),
    phase: text("phase").notNull().default("IDLE"),
    log: jsonb("log")
      .$type<{ t: string; m: string; level: "info" | "ok" | "warn" | "err" }[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("hunt_jobs_patent_idx").on(t.patentId)],
);

export const candidates = pgTable(
  "candidates",
  {
    id: text("id").primaryKey(),
    patentId: text("patent_id").notNull(),
    docId: text("doc_id").notNull(),
    shortTitle: text("short_title").notNull(),
    source: text("source").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    pubDate: date("pub_date"),
    country: text("country"),
    lang: text("lang").notNull().default("en"),
    url: text("url"),
    archiveUrl: text("archive_url"),
    waybackTimestamp: text("wayback_timestamp"),
    pdfCreationDate: text("pdf_creation_date"),
    pdfModDate: text("pdf_mod_date"),
    digest: text("digest"),
    sha256: text("sha256"),
    /** Where the verification text came from: BUNDLED | LIVE | ARCHIVE. */
    textMode: text("text_mode").notNull().default("BUNDLED"),
    textUrl: text("text_url"),
    textBytes: integer("text_bytes"),
    claimCount: integer("claim_count"),
    cpc: jsonb("cpc").$type<string[]>().notNull().default([]),
    domainTags: jsonb("domain_tags").$type<string[]>().notNull().default([]),
    coverage: jsonb("coverage").$type<Record<string, number>>().notNull().default({}),
    cite: jsonb("cite").$type<Record<string, unknown>>().notNull().default({}),
    crossLingual: jsonb("cross_lingual").$type<Record<string, unknown> | null>(),
    citedOnFace: boolean("cited_on_face").notNull().default(false),
    familyOf: text("family_of"),
    disqualified: boolean("disqualified").notNull().default(false),
    disqualReason: text("disqual_reason"),
    dateVerdict: text("date_verdict"),
    satisfiedBar: text("satisfied_bar"),
    bm25: numeric("bm25", { precision: 12, scale: 4 }),
    dense: numeric("dense", { precision: 12, scale: 4 }),
    rrf: numeric("rrf", { precision: 12, scale: 6 }),
    rawText: text("raw_text"),
  },
  (t) => [index("candidates_patent_idx").on(t.patentId)],
);

export const quotes = pgTable(
  "quotes",
  {
    id: text("id").primaryKey(),
    patentId: text("patent_id").notNull(),
    candidateId: text("candidate_id").notNull(),
    limitationIndex: integer("limitation_index").notNull(),
    text: text("text").notNull(),
    page: integer("page"),
    col: integer("col"),
    lineStart: integer("line_start"),
    lineEnd: integer("line_end"),
    para: integer("para"),
    fig: text("fig"),
    section: text("section"),
    status: text("status").notNull().default("PENDING"),
    ratio: numeric("ratio", { precision: 6, scale: 4 }),
    startOffset: integer("start_offset"),
    endOffset: integer("end_offset"),
  },
  (t) => [index("quotes_patent_idx").on(t.patentId)],
);

export type ContestRow = typeof contests.$inferSelect;
export type PatentRow = typeof patents.$inferSelect;
export const alerts = pgTable(
  "alerts",
  {
    id: text("id").primaryKey(),
    contestId: text("contest_id").notNull(),
    patentNumber: text("patent_number").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    owner: text("owner").notNull(),
    bountyUsd: integer("bounty_usd").notNull(),
    expiresOn: date("expires_on").notNull(),
    daysLeft: integer("days_left").notNull(),
    message: text("message").notNull(),
    status: text("status").notNull().default("SAVED"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("alerts_status_idx").on(t.status)],
);

export const searches = pgTable(
  "searches",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    value: text("value").notNull(),
    label: text("label").notNull(),
    notifyOn: text("notify_on").notNull().default("MATCH"),
    status: text("status").notNull().default("ACTIVE"),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    lastMatchCount: integer("last_match_count").default(0),
    // Contest ids matched on the previous run — the delta the notifier reports.
    lastMatchIds: jsonb("last_match_ids").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("searches_status_idx").on(t.status)],
);

export type HuntJobRow = typeof huntJobs.$inferSelect;
export type CandidateRow = typeof candidates.$inferSelect;
export type QuoteRow = typeof quotes.$inferSelect;
export type AlertRow = typeof alerts.$inferSelect;
export type SearchRow = typeof searches.$inferSelect;
