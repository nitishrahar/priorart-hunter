/**
 * quote_verifier.ts — zero-tolerance anti-hallucination gate.
 *
 * A claim-chart entry may only be marked VERIFIED when the quoted string is
 * found inside the stored raw source document text, either exactly or after
 * whitespace/typographic normalisation, at a difflib-compatible similarity
 * ratio >= 0.96. The verifier returns exact character offsets into the raw
 * text so the viewer can highlight the precise span.
 */

export const VERIFICATION_THRESHOLD = 0.96;

export interface NormalizedText {
  text: string;
  /** normalized[i] === raw[map[i]] */
  map: number[];
}

const isSpace = (ch: string): boolean => /\s/.test(ch);
const isCollapse = (ch: string): boolean => ch === " " || isSpace(ch);

function fold(ch: string): string {
  switch (ch) {
    case "\u2018":
    case "\u2019":
      return "'";
    case "\u201c":
    case "\u201d":
      return '"';
    case "\u2013":
    case "\u2014":
      return "-";
    case "\u00a0":
      return " ";
    case "\u2026":
      return "...";
    default:
      return ch;
  }
}

/**
 * Whitespace-normalised, case-folded copy of `raw` plus an index map back to
 * the original string, so verification offsets stay exact.
 */
export function normalizeWithMap(raw: string): NormalizedText {
  let out = "";
  const map: number[] = [];
  let pendingSpace = false;
  let started = false;

  for (let i = 0; i < raw.length; i++) {
    const original = raw[i];
    if (isCollapse(original)) {
      pendingSpace = started;
      continue;
    }
    if (pendingSpace) {
      out += " ";
      map.push(i);
      pendingSpace = false;
    }
    const folded = fold(original).toLowerCase();
    for (const ch of folded) {
      out += ch;
      map.push(i);
    }
    started = true;
  }

  return { text: out, map };
}

export function normalize(s: string): string {
  return normalizeWithMap(s).text;
}

/* ------------------------------------------------------------------ *
 * difflib.SequenceMatcher-compatible ratio
 * ------------------------------------------------------------------ */

function buildIndex(b: string): Map<string, number[]> {
  const idx = new Map<string, number[]>();
  for (let j = 0; j < b.length; j++) {
    const ch = b[j];
    const arr = idx.get(ch);
    if (arr) arr.push(j);
    else idx.set(ch, [j]);
  }
  return idx;
}

interface Block {
  a: number;
  b: number;
  size: number;
}

/**
 * difflib.SequenceMatcher.find_longest_match — the real j2len dynamic
 * program, so the ratio the gate reports is the ratio difflib would report.
 */
function longestMatch(
  a: string,
  b: string,
  b2j: Map<string, number[]>,
  alo: number,
  blo: number,
  ahi: number,
  bhi: number,
): Block {
  let besti = alo;
  let bestj = blo;
  let bestsize = 0;
  let j2len = new Map<number, number>();

  for (let i = alo; i < ahi; i++) {
    const newJ2len = new Map<number, number>();
    const positions = b2j.get(a[i]);
    if (positions) {
      for (const j of positions) {
        if (j < blo || j >= bhi) continue;
        const k = (j2len.get(j - 1) ?? 0) + 1;
        newJ2len.set(j, k);
        if (k > bestsize) {
          bestsize = k;
          besti = i - k + 1;
          bestj = j - k + 1;
        }
      }
    }
    j2len = newJ2len;
  }

  return { a: besti, b: bestj, size: bestsize };
}

function matchingBlocks(
  a: string,
  b: string,
  b2j: Map<string, number[]>,
  alo: number,
  blo: number,
  ahi: number,
  bhi: number,
  out: Block[],
): void {
  const i = longestMatch(a, b, b2j, alo, blo, ahi, bhi);
  if (i.size === 0) return;
  if (alo < i.a && blo < i.b) matchingBlocks(a, b, b2j, alo, blo, i.a, i.b, out);
  out.push(i);
  if (i.a + i.size < ahi && i.b + i.size < bhi) {
    matchingBlocks(a, b, b2j, i.a + i.size, i.b + i.size, ahi, bhi, out);
  }
}

/** difflib ratio: 2 * M / T, in [0, 1]. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const blocks: Block[] = [];
  matchingBlocks(a, b, buildIndex(b), 0, 0, a.length, b.length, blocks);
  let matches = 0;
  for (const blk of blocks) matches += blk.size;
  return (2 * matches) / (a.length + b.length);
}

export type VerificationStatus = "VERIFIED" | "MISMATCH";
export type VerificationMethod = "EXACT" | "NORMALIZED_EXACT" | "FUZZY_0.96" | "NOT_FOUND";

export interface QuoteVerification {
  status: VerificationStatus;
  method: VerificationMethod;
  ratio: number;
  threshold: number;
  /** Character offsets into the raw source text (inclusive start, exclusive end). */
  startOffset: number | null;
  endOffset: number | null;
  reason: string;
}

export interface VerifyOptions {
  threshold?: number;
}

/**
 * Deterministic verification of a claimed verbatim quote against the stored
 * raw source document text.
 */
export function verifyQuote(quote: string, raw: string, opts: VerifyOptions = {}): QuoteVerification {
  const threshold = opts.threshold ?? VERIFICATION_THRESHOLD;

  if (!quote || !quote.trim()) {
    return {
      status: "MISMATCH",
      method: "NOT_FOUND",
      ratio: 0,
      threshold,
      startOffset: null,
      endOffset: null,
      reason: "Empty quotation — nothing to verify against the source document.",
    };
  }

  if (!raw || !raw.trim()) {
    return {
      status: "MISMATCH",
      method: "NOT_FOUND",
      ratio: 0,
      threshold,
      startOffset: null,
      endOffset: null,
      reason: "Source document text unavailable — the quote cannot be verified and may not be marked VERIFIED.",
    };
  }

  // 1. Byte-exact match.
  const exactAt = raw.indexOf(quote);
  if (exactAt >= 0) {
    return {
      status: "VERIFIED",
      method: "EXACT",
      ratio: 1,
      threshold,
      startOffset: exactAt,
      endOffset: exactAt + quote.length,
      reason: `Exact character match at offset ${exactAt}.`,
    };
  }

  // 2. Normalised exact match (whitespace + typographic folding), mapped back
  //    to raw offsets through the normalisation index map.
  const normQuote = normalizeWithMap(quote);
  const normRaw = normalizeWithMap(raw);
  const normAt = normRaw.text.indexOf(normQuote.text);
  if (normAt >= 0 && normQuote.text.length > 0) {
    const startOffset = normRaw.map[normAt];
    const endOffset = normRaw.map[normAt + normQuote.text.length - 1] + 1;
    return {
      status: "VERIFIED",
      method: "NORMALIZED_EXACT",
      ratio: 1,
      threshold,
      startOffset,
      endOffset,
      reason: `Whitespace/typography-normalised match at raw offsets ${startOffset}-${endOffset}.`,
    };
  }

  // 3. Fuzzy: slide a token window across the source and keep the best ratio.
  const qTokens = normQuote.text.split(" ").filter(Boolean);
  const rTokens = normRaw.text.split(" ").filter(Boolean);
  const tokenStarts: number[] = [];
  {
    let acc = 0;
    for (const t of rTokens) {
      tokenStarts.push(acc);
      acc += t.length + 1;
    }
  }

  let bestRatio = 0;
  let bestRawStart: number | null = null;
  let bestRawEnd: number | null = null;

  if (qTokens.length > 0 && rTokens.length >= qTokens.length) {
    const first = qTokens[0];
    for (let i = 0; i + qTokens.length <= rTokens.length; i++) {
      if (rTokens[i] !== first) continue;
      const windowTokens = rTokens.slice(i, i + qTokens.length).join(" ");
      const ratio = similarity(normQuote.text, windowTokens);
      if (ratio > bestRatio) {
        bestRatio = ratio;
        const normStart = tokenStarts[i];
        const normEnd = tokenStarts[i + qTokens.length - 1] + rTokens[i + qTokens.length - 1].length;
        bestRawStart = normRaw.map[normStart] ?? null;
        bestRawEnd = (normRaw.map[normEnd - 1] ?? 0) + 1;
      }
    }
  }

  if (bestRatio >= threshold && bestRawStart !== null && bestRawEnd !== null) {
    return {
      status: "VERIFIED",
      method: "FUZZY_0.96",
      ratio: Number(bestRatio.toFixed(4)),
      threshold,
      startOffset: bestRawStart,
      endOffset: bestRawEnd,
      reason: `Normalised similarity ${bestRatio.toFixed(4)} >= ${threshold.toFixed(2)} at raw offsets ${bestRawStart}-${bestRawEnd}.`,
    };
  }

  return {
    status: "MISMATCH",
    method: bestRatio > 0 ? "FUZZY_0.96" : "NOT_FOUND",
    ratio: Number(bestRatio.toFixed(4)),
    threshold,
    startOffset: null,
    endOffset: null,
    reason:
      bestRatio > 0
        ? `Highest normalised similarity ${bestRatio.toFixed(4)} is below the ${threshold.toFixed(2)} gate — quoted text is not present in the stored source.`
        : "No token window in the source document matches the quotation — quoted text is not present in the stored source.",
  };
}

/** Render a raw span with the verified quote marked, for the split viewer. */
export function splitAroundSpan(raw: string, start: number | null, end: number | null): {
  before: string;
  match: string;
  after: string;
} {
  if (start === null || end === null || start < 0 || end > raw.length || start >= end) {
    return { before: raw, match: "", after: "" };
  }
  return {
    before: raw.slice(0, start),
    match: raw.slice(start, end),
    after: raw.slice(end),
  };
}
