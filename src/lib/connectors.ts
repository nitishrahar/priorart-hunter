/**
 * connectors.ts — external retrieval with a deterministic offline path.
 *
 * Wayback CDX is the one connector that needs no credential at all, so it can
 * run live; everything else stays offline unless CONNECTOR_MODE=live and the
 * relevant key is present. Every live call is bounded by a timeout and falls
 * back to the bundled corpus rather than failing the pipeline.
 */

import { loadConfig } from "./config";
import { SEED_WAYBACK_CAPTURES } from "./seed";

export interface CdxRow {
  timestamp: string;
  original: string;
  statuscode: string;
  mimetype: string;
  digest: string;
  length: number;
  source: "live" | "offline";
}

export interface CdxResult {
  mode: "live" | "offline";
  rows: CdxRow[];
  url: string;
  fetchedAt: string;
  error?: string;
  query: string;
}

export interface CdxQuery {
  url: string;
  from?: string;
  to?: string;
  limit?: number;
  live?: boolean;
}

/** Build the CDX query string exactly as the time-machine UI advertises it. */
export function buildCdxQuery(q: CdxQuery): string {
  const params = new URLSearchParams();
  params.set("url", q.url);
  params.set("output", "json");
  params.set("filter", "statuscode:200");
  params.set("collapse", "digest");
  if (q.from) params.set("from", q.from);
  if (q.to) params.set("to", q.to);
  params.set("limit", String(q.limit ?? 25));
  return `https://web.archive.org/cdx/search/cdx?${params.toString()}`;
}

/** Bundled captures — the $0 path every test runs against. */
export function offlineCaptures(url?: string): CdxRow[] {
  const rows = SEED_WAYBACK_CAPTURES.map((c) => ({
    timestamp: c.timestamp,
    original: c.originalUrl,
    statuscode: String(c.httpStatus),
    mimetype: c.mimeType,
    digest: c.digest,
    length: c.length,
    source: "offline" as const,
  }));
  if (!url) return rows;
  const needle = url.replace(/^https?:\/\//, "").replace(/\*$/, "");
  return rows.filter(
    (r) => r.original.includes(needle) || needle.includes(new URL(r.original).hostname),
  );
}

function parseCdx(payload: unknown, source: "live" | "offline"): CdxRow[] {
  if (!Array.isArray(payload) || payload.length < 2) return [];
  const header = payload[0] as string[];
  const idx = (name: string) => header.indexOf(name);
  const iTs = idx("timestamp");
  const iOrig = idx("original");
  const iStatus = idx("statuscode");
  const iMime = idx("mimetype");
  const iDigest = idx("digest");
  const iLen = idx("length");

  return payload.slice(1).map((r) => {
    const cells = r as string[];
    return {
      timestamp: cells[iTs] ?? "",
      original: cells[iOrig] ?? "",
      statuscode: cells[iStatus] ?? "200",
      mimetype: cells[iMime] ?? "text/html",
      digest: cells[iDigest] ?? "",
      length: Number(cells[iLen] ?? 0),
      source,
    };
  });
}

/**
 * Sweep the Wayback CDX API. Live mode is opt-in per request and always
 * degrades to the bundled captures with an explanatory error.
 */
export async function waybackCdx(q: CdxQuery): Promise<CdxResult> {
  const cfg = loadConfig();
  const query = buildCdxQuery(q);
  const base = {
    url: q.url,
    query,
    fetchedAt: new Date().toISOString(),
  };

  const wantsLive = q.live === true || (q.live === undefined && cfg.waybackLive);
  if (!wantsLive) {
    return { ...base, mode: "offline", rows: offlineCaptures(q.url) };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(query, { signal: controller.signal, headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`CDX responded ${res.status}`);
      const payload = (await res.json()) as unknown;
      const rows = parseCdx(payload, "live");
      if (rows.length === 0) throw new Error("CDX returned no captures for this prefix");
      return { ...base, mode: "live", rows };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return {
      ...base,
      mode: "offline",
      rows: offlineCaptures(q.url),
      error: err instanceof Error ? err.message : "CDX unreachable — offline corpus returned",
    };
  }
}

/**
 * EPO OPS CQL builder (REST v3.2 `published-data/search` syntax).
 *
 * Language-scoped title/abstract clauses are combined with `or`, then bounded
 * by a publication-date range that ends at the controlling cutoff and narrowed
 * by CPC — exactly the query a searcher would type into Espacenet's expert box.
 */
export function buildEpoCql(opts: {
  terms: { lang: string; values: string[] }[];
  cutoff: string;
  classifications?: string[];
}): string {
  const clauses = opts.terms
    .filter((t) => t.values.length > 0)
    .map((t) => {
      const fields = t.values
        .map((v) => `(ti="${v}" or ab="${v}")`)
        .join(" or ");
      return `((${fields}) and la="${t.lang}")`;
    });

  // Parenthesised: `or` binds looser than `and`, so an unparenthesised text
  // clause would let the date and CPC filters bind to only one language.
  const textClause =
    clauses.length > 0
      ? `(${clauses.join(" or ")})`
      : '((ti="tunneling" or ab="tunneling"))';

  const dateClause = `pd within "19000101" "${opts.cutoff.replace(/-/g, "")}"`;
  const cpc = (opts.classifications ?? []).map((c) => `cpc=${c}`).join(" or ");

  return [textClause, dateClause, cpc ? `(${cpc})` : ""].filter(Boolean).join(" and ");
}

/** Returns remaining EPO OPS quota in bytes, or null when unconfigured. */
export function epoQuota(): { used: number; total: number; remaining: number; pct: number } {
  const cfg = loadConfig();
  const pct = Math.round((cfg.epoWeeklyUsedBytes / cfg.epoWeeklyQuotaBytes) * 100);
  return {
    used: cfg.epoWeeklyUsedBytes,
    total: cfg.epoWeeklyQuotaBytes,
    remaining: Math.max(0, cfg.epoWeeklyQuotaBytes - cfg.epoWeeklyUsedBytes),
    pct,
  };
}
