/**
 * gp_parse.ts — Google Patents structured-HTML parser for claims & description.
 *
 * This is the zero-key fallback source for full patent text. The markup is the
 * real USPTO/OPS feed re-published by Google:
 *
 *   <section itemprop="claims" itemscope>
 *     <h2>Claims (<span itemprop="count">205</span>)</h2>
 *     <div itemprop="content" html><div class="claims" ...>
 *       <claim-statement>What is claimed is:</claim-statement>
 *       <div class="claim"> <div class="claim" id="CLM-00001" num="00001">
 *         <div class="claim-text">1. A portable device ...</div>
 *
 * Claims are located by their `id="CLM-NNNNN" num="NNNNN"` anchors, which is
 * stable across granted patents and published applications. Everything here is
 * deterministic string work — no API key, no LLM, no network in unit tests.
 */

export const GP_BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

export const GP_HEADERS: Record<string, string> = {
  accept: "text/html,application/xhtml+xml",
  "accept-language": "en-US,en",
  "user-agent": GP_BROWSER_UA,
};

export interface ParsedClaim {
  number: number;
  independent: boolean;
  text: string;
}

const DECODE: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#x27;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&mdash;": "—",
  "&ndash;": "–",
};

function decode(input: string): string {
  let out = input;
  for (const [ent, ch] of Object.entries(DECODE)) out = out.split(ent).join(ch);
  return out.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

function stripTags(input: string): string {
  return decode(input.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parse every claim from a Google Patents page.
 *
 * Claim boundaries are taken from the `CLM-NNNNN` anchors; nested dependent
 * claim markup is cut at the next `<div class="claim"` so a parent claim never
 * swallows its children's text.
 */
export function parseGooglePatentsClaims(html: string): ParsedClaim[] {
  const anchorRe = /<div class="claim"\s+id="CLM-(\d+)"\s+num="(\d+)">/g;
  const marks = [...html.matchAll(anchorRe)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    num: Number(m[2]),
  }));

  const out: ParsedClaim[] = [];
  for (let i = 0; i < marks.length; i++) {
    const seg = html.slice(marks[i].end, i + 1 < marks.length ? marks[i + 1].start : undefined);

    // 1. Cut at the first nested child claim. Google Patents nests dependent
    //    claims inside the parent's own `<div class="claim">`, so without this
    //    a parent claim would swallow its children.
    const own = seg.split(/<div class="claim"\s/i)[0];

    // 2. Google Patents splits a claim across many `<div class="claim-text">`
    //    blocks (one per indented phrase). Concatenate them in document order.
    const blocks = [...own.matchAll(/<div class="claim-text"[^>]*>([\s\S]*?)<\/div>/gi)].map(
      (m) => m[1],
    );

    // 3. Drop cross-references' surrounding markup but keep their wording.
    const text = stripTags(
      (blocks.length > 0 ? blocks.join(" ") : own)
        .replace(/<claim-statement>[\s\S]*?<\/claim-statement>/g, " "),
    );

    if (text.length < 30) continue;

    // An independent claim never opens with a claim reference. Google marks
    // them with `<claim-ref idref="CLM-00001">`, and the text form is
    // "The method of claim 1" / "The apparatus according to claim 1".
    const head = text.slice(0, 180);
    const independent = !/(?:according\s+to|of)\s+claim\s+\d+|<claim-ref/i.test(head) &&
      !/<claim-ref/i.test(own.slice(0, 400));

    out.push({ number: marks[i].num, independent, text });
  }

  return out;
}

/** Extract the numbered independent claim(s), defaulting to claim 1. */
export function pickIndependentClaim(claims: ParsedClaim[]): ParsedClaim | null {
  const first = claims.find((c) => c.independent) ?? claims[0] ?? null;
  return first;
}

/**
 * Parse the description body (the specification paragraphs). Returns the
 * concatenated text with paragraph breaks preserved for passage windowing.
 */
export function parseGooglePatentsDescription(html: string): string {
  const start = html.search(/<section itemprop="description"/i);
  if (start < 0) return "";
  const rest = html.slice(start);
  const end = rest.search(/<\/section>/i);
  const body = end > 0 ? rest.slice(0, end) : rest;

  // Paragraph-level structure keeps the coverage windower useful.
  const paras = [...body.matchAll(/<div class="[^"]*?(?:description-paragraph|paragraph)[^"]*?"[^>]*>([\s\S]*?)<\/div>/gi)]
    .map((m) => stripTags(m[1]))
    .filter((p) => p.length > 40);

  if (paras.length > 0) return paras.join("\n\n");
  return stripTags(body);
}

export function parseGooglePatentsAbstract(html: string): string | null {
  const m =
    html.match(/<meta name="description" content="([^"]{60,})"/i) ??
    html.match(/<div itemprop="abstract"[^>]*>([\s\S]{40,}?)<\/div>/i);
  return m ? stripTags(m[1]) : null;
}

export interface GooglePatentFull {
  docId: string;
  url: string;
  title: string | null;
  abstract: string | null;
  claims: ParsedClaim[];
  independentClaimCount: number;
  descriptionChars: number;
  description: string;
  claim1Text: string | null;
}

/**
 * Assemble the complete parsed record for a Google Patents document.
 */
export function parseGooglePatentFull(html: string, docId: string): GooglePatentFull {
  const claims = parseGooglePatentsClaims(html);
  const independent = pickIndependentClaim(claims);
  const titleMatch = html.match(/<title>\s*([^<]+?)\s*-\s*Google Patents\s*<\/title>/i);

  return {
    docId,
    url: `https://patents.google.com/patent/${docId}/en`,
    title: titleMatch ? stripTags(titleMatch[1]) : null,
    abstract: parseGooglePatentsAbstract(html),
    claims,
    independentClaimCount: claims.filter((c) => c.independent).length,
    description: parseGooglePatentsDescription(html),
    descriptionChars: 0,
    claim1Text: independent?.text ?? null,
  };
}

/** Fetch a Google Patents page and parse it. Returns null on any failure. */
export async function fetchGooglePatentFull(
  docId: string,
  timeoutMs = 12_000,
): Promise<GooglePatentFull | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://patents.google.com/patent/${encodeURIComponent(docId)}/en`, {
      headers: GP_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const html = await res.text();
    if (html.length < 5_000 || /<title>Sorry\.\.\.<\/title>/i.test(html)) return null;
    const parsed = parseGooglePatentFull(html, docId);
    parsed.descriptionChars = parsed.description.length;
    if (parsed.claims.length === 0) return null;
    return parsed;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
