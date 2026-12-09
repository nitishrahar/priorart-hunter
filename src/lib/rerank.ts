/**
 * hybrid_reranker.ts — BM25 (lexical) + deterministic local dense vector,
 * fused with Reciprocal Rank Fusion. Zero paid APIs, zero network: the
 * offline fallback every test and pipeline runs against.
 */

export const RRF_K = 60;

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "for", "on", "with", "is",
  "are", "be", "by", "at", "as", "it", "that", "this", "from", "into", "such",
  "can", "may", "one", "more", "than", "when", "where", "having", "comprising",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

export interface ScoredDoc {
  id: string;
  tokens: string[];
  /** Optional pre-computed dense vector (local E5-style embeddings). */
  vector?: number[];
}

function docLength(tokens: string[]): number {
  return Math.max(1, tokens.length);
}

/** Okapi BM25 with k1 = 1.2, b = 0.75. */
export function bm25(
  queryTokens: string[],
  docs: ScoredDoc[],
  k1 = 1.2,
  b = 0.75,
): Map<string, number> {
  const scores = new Map<string, number>();
  const n = docs.length;
  if (n === 0) return scores;

  const avgdl = docs.reduce((s, d) => s + docLength(d.tokens), 0) / n;
  const df = new Map<string, number>();
  for (const doc of docs) {
    const seen = new Set(doc.tokens);
    for (const t of seen) df.set(t, (df.get(t) ?? 0) + 1);
  }

  for (const doc of docs) {
    const tf = new Map<string, number>();
    for (const t of doc.tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    for (const q of queryTokens) {
      const f = tf.get(q);
      if (!f) continue;
      const n_q = df.get(q) ?? 0;
      const idf = Math.log(1 + (n - n_q + 0.5) / (n_q + 0.5));
      score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * docLength(doc.tokens)) / avgdl));
    }
    scores.set(doc.id, score);
  }
  return scores;
}

/**
 * Deterministic local embedding: hashed character trigram buckets projected
 * into a fixed-width unit vector. Used when EMBEDDING_PROVIDER=local_e5 or
 * bm25_only is unavailable; cosine similarity only, never billed.
 */
export function localEmbedding(text: string, dims = 128): number[] {
  const vec = new Array<number>(dims).fill(0);
  const tokens = tokenize(text);
  const source = tokens.join(" ");
  for (let i = 0; i < source.length - 2; i++) {
    const tri = source.slice(i, i + 3);
    let h = 2166136261;
    for (let c = 0; c < tri.length; c++) {
      h ^= tri.charCodeAt(c);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % dims;
    vec[idx] += 1;
    const idx2 = Math.abs(h >>> 8) % dims;
    vec[idx2] += 0.5;
  }
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  return vec.map((v) => v / norm);
}

export function cosine(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export interface RankedHit {
  id: string;
  bm25: number;
  dense: number;
  rrf: number;
}

/**
 * Reciprocal Rank Fusion of the lexical and dense rankings:
 * rrf(d) = Σ_q 1 / (k + rank_q(d)),  k = 60.
 */
export function hybridRerank(
  query: string,
  docs: ScoredDoc[],
  opts: { dense?: boolean } = {},
): RankedHit[] {
  const queryTokens = tokenize(query);
  const useDense = opts.dense !== false;

  const lexical = bm25(queryTokens, docs);
  const queryVec = useDense ? localEmbedding(query) : null;
  const dense = new Map<string, number>();
  if (queryVec) {
    for (const doc of docs) {
      const dv = doc.vector ?? localEmbedding(doc.tokens.join(" "));
      dense.set(doc.id, cosine(queryVec, dv));
    }
  }

  const rankOf = (m: Map<string, number>): Map<string, number> => {
    const sorted = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const ranks = new Map<string, number>();
    sorted.forEach(([id], i) => ranks.set(id, i + 1));
    return ranks;
  };

  const lexRank = rankOf(lexical);
  const denRank = rankOf(dense);

  const rrf = new Map<string, number>();
  for (const doc of docs) {
    const r1 = lexRank.get(doc.id) ?? Infinity;
    const r2 = denRank.get(doc.id) ?? Infinity;
    let score = 1 / (RRF_K + r1);
    if (queryVec) score += 1 / (RRF_K + r2);
    rrf.set(doc.id, score);
  }

  const hits: RankedHit[] = docs.map((d) => ({
    id: d.id,
    bm25: Number((lexical.get(d.id) ?? 0).toFixed(4)),
    dense: Number((dense.get(d.id) ?? 0).toFixed(4)),
    rrf: Number((rrf.get(d.id) ?? 0).toFixed(6)),
  }));

  hits.sort((a, b) => b.rrf - a.rrf || b.bm25 - a.bm25 || a.id.localeCompare(b.id));
  return hits;
}
