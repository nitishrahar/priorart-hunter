/**
 * ops_client.ts — the single EPO OPS REST v3.2 client.
 *
 * Handles OAuth2 client-credential acquisition and the weekly fair-use guard.
 * Every successful response contributes its exact byte length to the weekly
 * accounting, so the 4 GB guard is measured rather than asserted.
 *
 *   USPTO ODP, EPO OPS and Google Patents are the only bibliographic sources
 *   used; api.patentsview.org (410 Gone) is never called.
 */

import { quotaUsage, recordUsage, type QuotaUsage } from "./bibliographic";

export const OPS_BASE = "https://ops.epo.org/3.2/rest-services";

export interface OpsToken {
  token: string;
  bytes: number;
  expiresAt: number;
}

export interface OpsCallResult<T> {
  ok: boolean;
  payload: T | null;
  bytes: number;
  error: string | null;
  quota: QuotaUsage;
}

export interface OpsCredentials {
  key: string;
  secret: string;
}

/** Cached token — OPS tokens are valid for 20 minutes. */
let cachedToken: OpsToken | null = null;

export function opsCredentials(): OpsCredentials | null {
  const key = process.env.EPO_OPS_KEY?.trim();
  const secret = process.env.EPO_OPS_SECRET?.trim();
  return key && secret ? { key, secret } : null;
}

export function resetOpsToken(): void {
  cachedToken = null;
}

/**
 * Acquire (or reuse) an OPS access token. Returns null when credentials are
 * missing or the endpoint fails — callers degrade to offline rather than throw.
 */
export async function getOpsToken(timeoutMs = 6000): Promise<OpsToken | null> {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken;

  const creds = opsCredentials();
  if (!creds) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${OPS_BASE}/auth/accesstoken`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${creds.key}:${creds.secret}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
      signal: controller.signal,
    });
    if (!res.ok) return null;

    const buf = await res.arrayBuffer();
    recordUsage(buf.byteLength);
    const json = JSON.parse(new TextDecoder().decode(buf)) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!json.access_token) return null;

    cachedToken = {
      token: json.access_token,
      bytes: buf.byteLength,
      // Refresh 60 s before the documented 20-minute lifetime.
      expiresAt: Date.now() + Math.max(60, (json.expires_in ?? 1200) - 60) * 1000,
    };
    return cachedToken;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Authenticated OPS GET with quota accounting. Bounded by `timeoutMs` and
 * refuses to spend when the weekly guard has tripped.
 */
export async function opsGet(
  path: string,
  opts: { accept?: string; timeoutMs?: number } = {},
): Promise<OpsCallResult<string>> {
  const quotaBefore = quotaUsage();
  if (quotaBefore.tripped) {
    return {
      ok: false,
      payload: null,
      bytes: 0,
      error: `EPO OPS weekly fair-use guard tripped at ${quotaBefore.pct}% — no further calls spent.`,
      quota: quotaBefore,
    };
  }

  const token = await getOpsToken(opts.timeoutMs);
  if (!token) {
    return {
      ok: false,
      payload: null,
      bytes: 0,
      error: opsCredentials()
        ? "OPS token endpoint unavailable"
        : "EPO_OPS_KEY / EPO_OPS_SECRET not configured",
      quota: quotaUsage(),
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 8000);
  try {
    const res = await fetch(`${OPS_BASE}${path}`, {
      headers: {
        authorization: `Bearer ${token.token}`,
        accept: opts.accept ?? "application/xml",
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        payload: null,
        bytes: 0,
        error: `OPS responded ${res.status}`,
        quota: quotaUsage(),
      };
    }

    const buf = await res.arrayBuffer();
    recordUsage(buf.byteLength);
    return {
      ok: true,
      payload: new TextDecoder().decode(buf),
      bytes: buf.byteLength,
      error: null,
      quota: quotaUsage(),
    };
  } catch (err) {
    return {
      ok: false,
      payload: null,
      bytes: 0,
      error: err instanceof Error ? err.message : "OPS call failed",
      quota: quotaUsage(),
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ *
 * Tolerant OPS XML extraction — works with and without the ops: prefix
 * ------------------------------------------------------------------ */

export interface OpsPublication {
  docId: string;
  country: string | null;
  kind: string | null;
  date: string | null;
  titles: { lang: string; text: string }[];
}

function localName(tag: string): string {
  const idx = tag.indexOf(":");
  return idx >= 0 ? tag.slice(idx + 1) : tag;
}

/** Every <publication-reference> with its document-id, dates and titles. */
export function parseOpsPublications(xml: string, limit = 25): OpsPublication[] {
  const out: OpsPublication[] = [];
  const blocks = xml.split(/<(?:ops:)?publication-reference\b/i).slice(1);

  for (const block of blocks.slice(0, limit * 3)) {
    const scope = block.split(/<\/(?:ops:)?publication-reference>/i)[0];

    const country = scope.match(/<(?:ops:)?country[^>]*>([^<]+)</i)?.[1]?.trim() ?? null;
    const docNumber = scope.match(/<(?:ops:)?doc-number[^>]*>([^<]+)</i)?.[1]?.trim() ?? null;
    const kind = scope.match(/<(?:ops:)?kind[^>]*>([^<]+)</i)?.[1]?.trim() ?? null;
    const date = scope.match(/<(?:ops:)?date[^>]*>([^<]+)</i)?.[1]?.trim() ?? null;

    if (!country || !docNumber) continue;

    const titles: { lang: string; text: string }[] = [];
    const titleRe = /<(?:ops:)?invention-title([^>]*)>([\s\S]*?)<\/(?:ops:)?invention-title>/gi;
    let match: RegExpExecArray | null;
    while ((match = titleRe.exec(block)) !== null) {
      const lang = match[1].match(/lang="([^"]+)"/i)?.[1]?.toLowerCase() ?? "en";
      const text = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (text) titles.push({ lang, text });
    }

    out.push({
      docId: `${country}${docNumber}${kind ?? ""}`,
      country,
      kind,
      date,
      titles,
    });
    if (out.length >= limit) break;
  }

  return out;
}

/** Extract `<exchange-doc>` abstracts, keyed by document number. */
export function parseOpsAbstracts(xml: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /<(?:ops:)?abstract[^>]*>([\s\S]*?)<\/(?:ops:)?abstract>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    const text = match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const docNum =
      match[1].match(/<(?:ops:)?doc-number[^>]*>([^<]+)</i)?.[1]?.trim() ?? "";
    if (docNum && !map.has(docNum)) map.set(docNum, text.slice(0, 400));
  }
  return map;
}
