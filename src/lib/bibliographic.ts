/**
 * bibliographic.ts — live target-patent resolution.
 *
 * Source order (each step falls through on failure, nothing dead-ends):
 *   1. USPTO Open Data Portal  https://api.uspto.gov/api/v1/       (X-Api-Key)
 *   2. EPO OPS REST v3.2       https://ops.epo.org/3.2/rest-services/ (OAuth2 + 4 GB/wk guard)
 *   3. Google Patents HTML     https://patents.google.com/patent/{DOC_ID}/en  (zero-key fallback)
 *   4. cached / bundled corpus
 *
 * api.patentsview.org (410 Gone) and search.patentsview.org are never called.
 */

import { GP_HEADERS, parseGooglePatentFull } from "./gp_parse";
import { loadConfig } from "./config";
import { epoQuota } from "./connectors";
import type { ParsedClaim } from "./gp_parse";

export type BiblioSource = "uspto_odp" | "epo_ops" | "google_patents" | "cache";

export interface BiblioRecord {
  source: BiblioSource;
  docId: string;
  title: string | null;
  assignee: string | null;
  inventor: string | null;
  earliestPriorityDate: string | null;
  usActualFilingDate: string | null;
  publicationDate: string | null;
  country: string | null;
  kind: string | null;
  cpc: string[];
  abstract: string | null;
  url: string;
  fetchedAt: string;
  /** Parsed claim set when the source exposes one (Google Patents fallback). */
  claims?: ParsedClaim[];
  claimCount?: number;
  claim1Text?: string | null;
}

export interface QuotaUsage {
  usedBytes: number;
  sessionBytes: number;
  totalBytes: number;
  remainingBytes: number;
  pct: number;
  tripped: boolean;
}

export interface Attempt {
  source: BiblioSource;
  ok: boolean;
  note: string;
  bytes: number;
}

export interface ResolveResult {
  mode: "live" | "offline";
  record: BiblioRecord | null;
  attempts: Attempt[];
  error: string | null;
  quota: QuotaUsage;
  elapsedMs: number;
}

/* ------------------------------------------------------------------ *
 * Weekly fair-use accounting (EPO OPS: 4 GB / week)
 * ------------------------------------------------------------------ */

let sessionBytes = 0;

export function recordUsage(bytes: number): void {
  sessionBytes += Math.max(0, bytes);
}

export function resetUsage(): void {
  sessionBytes = 0;
}

export function quotaUsage(): QuotaUsage {
  const q = epoQuota();
  const used = q.used + sessionBytes;
  return {
    usedBytes: used,
    sessionBytes,
    totalBytes: q.total,
    remainingBytes: Math.max(0, q.total - used),
    pct: Math.round((used / q.total) * 100),
    tripped: used >= q.total,
  };
}

/* ------------------------------------------------------------------ *
 * Defensive field extraction — works on any JSON shape
 * ------------------------------------------------------------------ */

function findString(node: unknown, keys: string[], depth = 0): string | null {
  if (depth > 6 || node === null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findString(item, keys, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  const record = node as Record<string, unknown>;
  for (const key of keys) {
    for (const [k, v] of Object.entries(record)) {
      if (k.toLowerCase() === key.toLowerCase() && typeof v === "string" && v.trim()) {
        return v.trim();
      }
    }
  }
  for (const value of Object.values(record)) {
    const hit = findString(value, keys, depth + 1);
    if (hit) return hit;
  }
  return null;
}

const ISO = /^\d{4}-\d{2}-\d{2}/;

function asIso(value: string | null): string | null {
  if (!value) return null;
  const m = value.match(ISO);
  return m ? m[0] : null;
}

function splitDocId(raw: string): { docId: string; country: string | null; kind: string | null } {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const country = clean.slice(0, 2);
  const kindMatch = clean.match(/(A\d|B\d|C\d)$/);
  return {
    docId: clean,
    country: /^[A-Z]{2}$/.test(country) ? country : null,
    kind: kindMatch ? kindMatch[1] : null,
  };
}

/* ------------------------------------------------------------------ *
 * Source 3 — Google Patents structured HTML (zero-key fallback)
 * ------------------------------------------------------------------ */

/** Tolerant parser: returns whatever fields are present, never throws. */
export function parseGooglePatents(html: string, rawDocId: string): BiblioRecord | null {
  const flat = html.replace(/\s+/g, " ");
  const { docId, country, kind } = splitDocId(rawDocId);

  const grab = (re: RegExp): string | null => {
    const m = flat.match(re);
    const value = m?.[1]?.trim();
    return value && value.length > 1 ? decodeEntities(value) : null;
  };

  const title =
    grab(/itemprop="title"\s+content="([^"]+)"/) ??
    grab(/<meta\s+scheme="title"\s+content="([^"]+)"/) ??
    grab(new RegExp(`<title>\\s*([^<]+?)\\s*-\\s*Google Patents\\s*</title>`, "i"));

  const priority = asIso(
    grab(/itemprop="priorityDate"[^>]*>([^<]+)</) ?? grab(/"priorityDate"\s*:\s*"([^"]+)"/),
  );
  const filing = asIso(
    grab(/itemprop="filingDate"[^>]*>([^<]+)</) ?? grab(/"filingDate"\s*:\s*"([^"]+)"/),
  );
  const published = asIso(
    grab(/itemprop="publicationDate"[^>]*>([^<]+)</) ??
      grab(/"publicationDate"\s*:\s*"([^"]+)"/) ??
      grab(/<meta\s+scheme="datePub"[^>]*content="([^"]+)"/),
  );

  const assignee =
    grab(/itemprop="assignee(?:Original|Current)?"[^>]*>([^<]+)</) ??
    grab(/<dd[^>]*itemprop="assignee"[^>]*>([^<]+)</);
  const inventor =
    grab(/itemprop="inventor(?:Original|Current)?"[^>]*>([^<]+)</) ??
    grab(/<dd[^>]*itemprop="inventor"[^>]*>([^<]+)</);

  const cpc = [
    ...new Set(
      [...flat.matchAll(/>([A-HY]\d{2}[A-Z]\d{1,3}(?:\/\d{2,4})?)</g)]
        .map((m) => m[1])
        .filter((c) => c.length >= 6),
    ),
  ].slice(0, 6);

  const abstract = grab(/<meta\s+name="description"\s+content="([^"]{60,})"/);

  if (!title && !priority && !filing && !published) return null;

  return {
    source: "google_patents",
    docId,
    title,
    assignee,
    inventor,
    earliestPriorityDate: priority,
    usActualFilingDate: filing,
    publicationDate: published,
    country,
    kind,
    cpc,
    abstract,
    url: `https://patents.google.com/patent/${docId}/en`,
    fetchedAt: new Date().toISOString(),
  };
}

function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/* ------------------------------------------------------------------ *
 * Source 1 — USPTO Open Data Portal
 * ------------------------------------------------------------------ */

async function fromUspto(docId: string, timeoutMs: number): Promise<BiblioRecord | null> {
  const key = process.env.USPTO_API_KEY;
  if (!key) return null;

  const url =
    "https://api.uspto.gov/api/v1/patent/applications/search" +
    `?q=${encodeURIComponent(`applicationNumber:"${docId}"`)}&rows=1`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "X-Api-Key": key, accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`USPTO ODP responded ${res.status}`);
    const buf = await res.arrayBuffer();
    recordUsage(buf.byteLength);
    const json = JSON.parse(new TextDecoder().decode(buf)) as unknown;

    const title = findString(json, ["inventionTitle", "title"]);
    const priority = asIso(
      findString(json, ["priorityDate", "earliestPriorityDate", "filingDate"]),
    );
    const filing = asIso(findString(json, ["filingDate", "applicationFilingDate"]));
    const published = asIso(findString(json, ["publicationDate", "datePublished"]));
    const assignee = findString(json, ["assigneeName", "currentAssignee", "assignee"]);
    const inventor = findString(json, ["inventorName", "inventor"]);

    if (!title && !priority) return null;
    return {
      source: "uspto_odp",
      docId,
      title,
      assignee,
      inventor,
      earliestPriorityDate: priority,
      usActualFilingDate: filing,
      publicationDate: published,
      country: docId.slice(0, 2),
      kind: docId.match(/(A\d|B\d)$/)?.[1] ?? null,
      cpc: [],
      abstract: findString(json, ["abstract"]),
      url: `https://patents.google.com/patent/${docId}/en`,
      fetchedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ *
 * Source 2 — EPO OPS REST v3.2 (quota-guarded)
 * ------------------------------------------------------------------ */

async function fromEpo(docId: string, timeoutMs: number): Promise<BiblioRecord | null> {
  const key = process.env.EPO_OPS_KEY;
  const secret = process.env.EPO_OPS_SECRET;
  if (!key || !secret) return null;
  if (quotaUsage().tripped) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const tokenRes = await fetch(
      "https://ops.epo.org/3.2/rest-services/auth/accesstoken",
      {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: "grant_type=client_credentials",
        signal: controller.signal,
      },
    );
    if (!tokenRes.ok) throw new Error(`OPS token endpoint responded ${tokenRes.status}`);
    const tokenBuf = await tokenRes.arrayBuffer();
    recordUsage(tokenBuf.byteLength);
    const tokenJson = JSON.parse(new TextDecoder().decode(tokenBuf)) as { access_token?: string };
    if (!tokenJson.access_token) return null;

    const searchRes = await fetch(
      `https://ops.epo.org/3.2/rest-services/published-data/search?q=${encodeURIComponent(
        `pn=${docId}`,
      )}&Range=1-1`,
      {
        headers: { authorization: `Bearer ${tokenJson.access_token}`, accept: "application/xml" },
        signal: controller.signal,
      },
    );
    if (!searchRes.ok) throw new Error(`OPS search responded ${searchRes.status}`);
    const xmlBuf = await searchRes.arrayBuffer();
    recordUsage(xmlBuf.byteLength);
    const xml = new TextDecoder().decode(xmlBuf);

    const tag = (name: string): string | null =>
      xml.match(new RegExp(`<${name}[^>]*>([^<]+)</${name}>`))?.[1]?.trim() ?? null;

    const title = tag("invention-title");
    const priority = asIso(tag("date-published") ?? tag("date-of-filing"));
    if (!title && !priority) return null;

    return {
      source: "epo_ops",
      docId,
      title,
      assignee: null,
      inventor: null,
      earliestPriorityDate: priority,
      usActualFilingDate: null,
      publicationDate: asIso(tag("date-published")),
      country: docId.slice(0, 2),
      kind: docId.match(/(A\d|B\d)$/)?.[1] ?? null,
      cpc: [...xml.matchAll(/<classification-scheme[^>]*>[\s\S]*?<symbol>([^<]+)<\/symbol>/g)]
        .map((m) => m[1])
        .slice(0, 6),
      abstract: null,
      url: `https://worldwide.espacenet.com/patent/search?q=${docId}`,
      fetchedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ *
 * Resolution
 * ------------------------------------------------------------------ */

export async function resolveBibliographic(
  rawNumber: string,
  opts: { live?: boolean; timeoutMs?: number } = {},
): Promise<ResolveResult> {
  const started = Date.now();
  const cfg = loadConfig();
  const attempts: Attempt[] = [];
  const { docId } = splitDocId(rawNumber);
  const timeoutMs = opts.timeoutMs ?? 7000;

  if (!docId) {
    return {
      mode: "offline",
      record: null,
      attempts,
      error: "No parseable document number supplied.",
      quota: quotaUsage(),
      elapsedMs: Date.now() - started,
    };
  }

  const wantsLive = opts.live === true || (opts.live === undefined && cfg.connectorMode === "live");
  if (!wantsLive) {
    return {
      mode: "offline",
      record: null,
      attempts,
      error: "CONNECTOR_MODE=offline — pass live: true to attempt bibliographic resolution.",
      quota: quotaUsage(),
      elapsedMs: Date.now() - started,
    };
  }

  try {
    const uspto = await fromUspto(docId, timeoutMs).catch((err: unknown) => {
      attempts.push({
        source: "uspto_odp",
        ok: false,
        note: err instanceof Error ? err.message : "unavailable",
        bytes: 0,
      });
      return null;
    });
    if (uspto) {
      attempts.push({ source: "uspto_odp", ok: true, note: "resolved", bytes: 0 });
      return {
        mode: "live",
        record: uspto,
        attempts,
        error: null,
        quota: quotaUsage(),
        elapsedMs: Date.now() - started,
      };
    }
    if (!process.env.USPTO_API_KEY) {
      attempts.push({ source: "uspto_odp", ok: false, note: "USPTO_API_KEY not configured", bytes: 0 });
    }

    const epo = await fromEpo(docId, timeoutMs).catch((err: unknown) => {
      attempts.push({
        source: "epo_ops",
        ok: false,
        note: err instanceof Error ? err.message : "unavailable",
        bytes: 0,
      });
      return null;
    });
    if (epo) {
      attempts.push({ source: "epo_ops", ok: true, note: "resolved", bytes: 0 });
      return {
        mode: "live",
        record: epo,
        attempts,
        error: null,
        quota: quotaUsage(),
        elapsedMs: Date.now() - started,
      };
    }
    if (!process.env.EPO_OPS_KEY) {
      attempts.push({ source: "epo_ops", ok: false, note: "EPO_OPS_KEY not configured", bytes: 0 });
    } else if (quotaUsage().tripped) {
      attempts.push({ source: "epo_ops", ok: false, note: "4 GB/week quota exhausted", bytes: 0 });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`https://patents.google.com/patent/${docId}/en`, {
        headers: GP_HEADERS,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Google Patents responded ${res.status}`);
      const buf = await res.arrayBuffer();
      recordUsage(buf.byteLength);
      const html = new TextDecoder().decode(buf);
      const record = parseGooglePatents(html, docId);
      if (record) {
        // Enrich with the parsed claim set so live resolution yields real,
        // chartable claim text instead of a placeholder.
        const full = parseGooglePatentFull(html, docId);
        record.claim1Text = full.claim1Text;
        record.claimCount = full.claims.length;
        record.claims = full.claims;
        attempts.push({
          source: "google_patents",
          ok: true,
          note: `parsed ${buf.byteLength} bytes`,
          bytes: buf.byteLength,
        });
        return {
          mode: "live",
          record,
          attempts,
          error: null,
          quota: quotaUsage(),
          elapsedMs: Date.now() - started,
        };
      }
      attempts.push({
        source: "google_patents",
        ok: false,
        note: "no bibliographic fields found in the structured parse",
        bytes: buf.byteLength,
      });
    } catch (err) {
      attempts.push({
        source: "google_patents",
        ok: false,
        note: err instanceof Error ? err.message : "unreachable",
        bytes: 0,
      });
    } finally {
      clearTimeout(timer);
    }

    return {
      mode: "offline",
      record: null,
      attempts,
      error: "No live source resolved this number — all connectors fell through.",
      quota: quotaUsage(),
      elapsedMs: Date.now() - started,
    };
  } finally {
    // elapsed time is reported by the caller
  }
}
