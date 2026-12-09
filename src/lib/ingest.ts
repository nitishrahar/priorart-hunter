/**
 * ingest.ts — document ingestion with a content hash.
 *
 * Every reference the quote gate verifies against is ingested as *text*, not
 * remembered: the raw bytes are fetched (live) or taken from the bundled
 * corpus (offline), normalised, hashed with SHA-256 and stored. The hash is
 * what the claim chart and the .docx export cite, so a chart can be proven to
 * have been built against a specific revision of a specific document.
 *
 * If the ingested text differs from the text a quotation was taken from, the
 * verifier refuses the quotation — which is the point.
 */

import { createHash } from "node:crypto";

import { GP_HEADERS, fetchGooglePatentFull } from "./gp_parse";
import { loadConfig } from "./config";
import { verifyQuote, type QuoteVerification } from "./quote";

export interface IngestResult {
  docId: string;
  source: string;
  mode: "live" | "offline";
  url: string | null;
  text: string;
  sha256: string;
  bytes: number;
  charCount: number;
  fetchedAt: string;
  error: string | null;
}

/* ------------------------------------------------------------------ *
 * Text normalisation
 * ------------------------------------------------------------------ */

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[body.toLowerCase()] ?? match;
  });
}

/**
 * Reduce markup to readable text: drop script/style, turn block boundaries
 * into newlines, decode entities, then collapse whitespace runs.
 */
export function htmlToText(html: string): string {
  const withoutNoise = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");

  const withBreaks = withoutNoise
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return normalizeDocumentText(decodeEntities(withBreaks));
}

/** Collapse whitespace, trim, and normalise line endings. */
export function normalizeDocumentText(input: string): string {
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** SHA-256 of the exact bytes the gate verified against. */
export function sha256Of(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/* ------------------------------------------------------------------ *
 * Fetching
 * ------------------------------------------------------------------ */

export interface FetchResult {
  text: string;
  bytes: number;
  error: string | null;
}

/**
 * Fetch a document and reduce it to text. Bounded by `timeoutMs`; any network
 * failure resolves to an error rather than throwing.
 */
export async function fetchDocumentText(
  url: string,
  opts: { timeoutMs?: number; accept?: string } = {},
): Promise<FetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 9000);
  try {
    const res = await fetch(url, {
      headers: {
        accept: opts.accept ?? "text/html,application/xhtml+xml,application/xml,text/plain",
        "user-agent": "PriorArt-Hunter-Pro/1.0 (prior-art research)",
      },
      signal: controller.signal,
    });
    if (!res.ok) return { text: "", bytes: 0, error: `source responded ${res.status}` };

    const buf = await res.arrayBuffer();
    const raw = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    const isHtml = /<html|<!doctype html|<body/i.test(raw.slice(0, 2000));
    const text = isHtml ? htmlToText(raw) : normalizeDocumentText(raw);

    if (!text) return { text: "", bytes: buf.byteLength, error: "source returned no text" };
    return { text, bytes: buf.byteLength, error: null };
  } catch (err) {
    return {
      text: "",
      bytes: 0,
      error: err instanceof Error ? err.message : "fetch failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ *
 * Candidate ingestion
 * ------------------------------------------------------------------ */

export interface IngestInput {
  docId: string;
  source: string;
  url?: string | null;
  /** The text already held in the corpus — the offline path. */
  bundledText: string;
  live?: boolean;
  timeoutMs?: number;
}

/**
 * Produce the authoritative text + hash for a reference.
 *
 * Offline: the bundled excerpt is hashed as-is, so the chart cites a real,
 * stable digest. Live: the source is re-fetched and the digest reflects the
 * bytes actually served today.
 */
export async function ingestDocument(input: IngestInput): Promise<IngestResult> {
  const started = Date.now();
  const cfg = loadConfig();
  const base = {
    docId: input.docId,
    source: input.source,
    url: input.url ?? null,
    fetchedAt: new Date().toISOString(),
  };

  const wantsLive =
    input.live === true || (input.live === undefined && cfg.connectorMode === "live");

  if (wantsLive && input.url) {
    const fetched = await fetchDocumentText(input.url, { timeoutMs: input.timeoutMs });
    if (!fetched.error && fetched.text) {
      return {
        ...base,
        mode: "live",
        text: fetched.text,
        sha256: sha256Of(fetched.text),
        bytes: fetched.bytes,
        charCount: fetched.text.length,
        error: null,
      };
    }
    // Fall through to the bundled text and record why.
    const bundled = normalizeDocumentText(input.bundledText);
    return {
      ...base,
      mode: "offline",
      text: bundled,
      sha256: sha256Of(bundled),
      bytes: bundled.length,
      charCount: bundled.length,
      error: `live fetch failed (${fetched.error ?? "no url"}) — bundled corpus used`,
    };
  }

  const bundled = normalizeDocumentText(input.bundledText);
  return {
    ...base,
    mode: "offline",
    text: bundled,
    sha256: sha256Of(bundled),
    bytes: bundled.length,
    charCount: bundled.length,
    error: wantsLive ? "no source url for live ingestion" : null,
  };
}

export type TextMode = "BUNDLED" | "LIVE" | "ARCHIVE";

export interface ReferenceFetchResult {
  docId: string;
  mode: TextMode;
  source: string;
  text: string;
  sha256: string;
  bytes: number;
  url: string | null;
  error: string | null;
  /** Parsed claim set when the reference is a patent/publication. */
  claims: number | null;
  claim1Text: string | null;
  /** Human-readable explanation of why this mode was chosen. */
  route: string;
}

/** Fetch a single URL as text, bounded, never throwing. */
async function fetchUrlText(
  url: string,
  opts: { timeoutMs?: number } = {},
): Promise<{ text: string; bytes: number; error: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 12_000);
  try {
    const isGoogle = /patents\.google\.com/.test(url);
    const res = await fetch(url, {
      headers: isGoogle
        ? GP_HEADERS
        : {
            accept: "text/html,application/xhtml+xml,application/xml,text/plain",
            "user-agent": "PriorArt-Hunter-Pro/1.0 (prior-art research)",
          },
      signal: controller.signal,
    });
    if (!res.ok) return { text: "", bytes: 0, error: `source responded ${res.status}` };
    const buf = await res.arrayBuffer();
    const raw = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    if (/<title>Sorry\.\.\.<\/title>/i.test(raw.slice(0, 400))) {
      return { text: "", bytes: buf.byteLength, error: "source rate-limited the request" };
    }
    const isHtml = /<html|<!doctype html|<body/i.test(raw.slice(0, 2000));
    const text = isHtml ? htmlToText(raw) : normalizeDocumentText(raw);
    if (!text) return { text: "", bytes: buf.byteLength, error: "source returned no text" };
    return { text, bytes: buf.byteLength, error: null };
  } catch (err) {
    return { text: "", bytes: 0, error: err instanceof Error ? err.message : "fetch failed" };
  } finally {
    clearTimeout(timer);
  }
}

export interface ReferenceFetchInput {
  docId: string;
  shortTitle: string;
  kind: string;
  lang: string;
  url?: string | null;
  archiveUrl?: string | null;
  bundledText: string;
  live?: boolean;
  timeoutMs?: number;
}

/**
 * Fetch the authoritative full text for a reference, routed by source type:
 *
 *   1. Google Patents (patent / publication / foreign patent) — real claims
 *      and description from the published document.
 *   2. rfc-editor.org plain text for RFC NPL (avoids HTML reflow drift).
 *   3. Wayback `id_` permalink for archived web captures.
 *   4. Bundled corpus otherwise, with the reason recorded.
 */
export async function fetchReferenceFullText(
  input: ReferenceFetchInput,
): Promise<ReferenceFetchResult> {
  const wantsLive = input.live !== false;
  const bundled = normalizeDocumentText(input.bundledText);
  const bundledResult = (route: string, error: string | null): ReferenceFetchResult => ({
    docId: input.docId,
    mode: "BUNDLED",
    source: "corpus",
    text: bundled,
    sha256: sha256Of(bundled),
    bytes: bundled.length,
    url: null,
    error,
    claims: null,
    claim1Text: null,
    route,
  });

  if (!wantsLive) return bundledResult("live=false — bundled corpus used", null);

  // 1. Patent-family references via Google Patents (real claims + description).
  const isPatentFamily = ["PATENT", "PUBLICATION", "FOREIGN_PATENT"].includes(input.kind);
  if (isPatentFamily && input.url) {
    // Every patent-family reference is resolved through Google Patents by its
    // own document number, regardless of which catalogue the seed URL pointed
    // at — Espacenet, USPTO and OPS numbers all resolve there. This is what
    // makes foreign-language (JP / KR / CN / DE) art live-fetchable at $0.
    const gpId = input.docId.replace(/[^A-Z0-9]/gi, "");
    const full = await fetchGooglePatentFull(gpId);
    if (full) {
      const text = normalizeDocumentText(
        `${full.claim1Text ?? ""}\n\n${full.description}`.trim() || full.abstract || input.shortTitle,
      );
      return {
        docId: input.docId,
        mode: "LIVE",
        source: "google_patents",
        text,
        sha256: sha256Of(text),
        bytes: text.length,
        url: full.url,
        error: null,
        claims: full.claims.length,
        claim1Text: full.claim1Text,
        route: `google_patents · ${full.claims.length} claims (${full.independentClaimCount} independent) · ${full.descriptionChars} description chars`,
      };
    }
    return bundledResult(
      `google_patents has no record for ${gpId} — bundled excerpt retained`,
      "google_patents fetch failed",
    );
  }

  // 2. RFC NPL — fetch the authoritative plain-text rendering.
  if (input.url && /rfc-editor\.org/.test(input.url)) {
    const txtUrl = input.url.replace(/\.html?$/i, ".txt");
    const got = await fetchUrlText(txtUrl, { timeoutMs: input.timeoutMs });
    if (!got.error && got.text) {
      return {
        docId: input.docId,
        mode: "LIVE",
        source: "ietf_rfc",
        text: got.text,
        sha256: sha256Of(got.text),
        bytes: got.bytes,
        url: txtUrl,
        error: null,
        claims: null,
        claim1Text: null,
        route: `rfc-editor plain text (${txtUrl.split("/").pop()})`,
      };
    }
    const fallbackHtml = await fetchUrlText(input.url, { timeoutMs: input.timeoutMs });
    if (!fallbackHtml.error && fallbackHtml.text) {
      return {
        docId: input.docId,
        mode: "LIVE",
        source: "ietf_rfc",
        text: fallbackHtml.text,
        sha256: sha256Of(fallbackHtml.text),
        bytes: fallbackHtml.bytes,
        url: input.url,
        error: null,
        claims: null,
        claim1Text: null,
        route: "rfc-editor html fallback",
      };
    }
    const reason = `rfc-editor unreachable (${got.error ?? fallbackHtml.error ?? "no text"})`;
    return bundledResult(reason, reason);
  }

  // 3. Wayback-archived web capture via the immutable id_ permalink.
  if (input.archiveUrl) {
    const got = await fetchUrlText(input.archiveUrl, { timeoutMs: input.timeoutMs });
    if (!got.error && got.text) {
      return {
        docId: input.docId,
        mode: "ARCHIVE",
        source: "wayback",
        text: got.text,
        sha256: sha256Of(got.text),
        bytes: got.bytes,
        url: input.archiveUrl,
        error: null,
        claims: null,
        claim1Text: null,
        route: "wayback id_ permalink (archived capture)",
      };
    }
    return bundledResult(`wayback capture unreachable (${got.error ?? "no text"})`, got.error);
  }

  return bundledResult("no live route for this source type — bundled corpus used", null);
}

export interface ReverifiedQuote {
  id: string;
  limitationIndex: number;
  text: string;
  before: QuoteVerification;
  after: QuoteVerification;
  changed: boolean;
}

/**
 * Re-run the verbatim gate against freshly ingested text.
 *
 * This is the honest test: if a quotation was taken from different wording
 * than the document now serves, it flips to MISMATCH and the chart shows an
 * open limitation rather than a fabricated citation.
 */
export function reverifyQuotes(
  quotes: { id: string; limitationIndex: number; text: string; verification: QuoteVerification }[],
  ingestedText: string,
): ReverifiedQuote[] {
  return quotes.map((q) => {
    const after = verifyQuote(q.text, ingestedText);
    return {
      id: q.id,
      limitationIndex: q.limitationIndex,
      text: q.text,
      before: q.verification,
      after,
      changed: after.status !== q.verification.status,
    };
  });
}
