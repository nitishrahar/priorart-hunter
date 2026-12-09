import { describe, expect, it } from "vitest";

import { cosine, hybridRerank, localEmbedding, RRF_K, tokenize } from "@/lib/rerank";

const DOCS = [
  { id: "rfc", tokens: tokenize("Internet Small Computer Systems Interface iSCSI initiator target protocol data units") },
  { id: "usb", tokens: tokenize("Universal Serial Bus mass storage class transport host logical units disk") },
  { id: "ieee", tokens: tokenize("Wireless LAN medium access control distribution system stations") },
  { id: "unrelated", tokens: tokenize("optical spectrum defragmentation contiguous blocks wavelength") },
];

const QUERY = "iSCSI initiator target storage protocol";

describe("tokenisation", () => {
  it("drops stopwords and short tokens", () => {
    const t = tokenize("the a of and to iSCSI protocol");
    expect(t).toContain("iscsi");
    expect(t).not.toContain("the");
    expect(t).not.toContain("of");
  });

  it("keeps CJK runs as searchable tokens", () => {
    const t = tokenize("記憶装置 と 端末");
    expect(t.length).toBeGreaterThan(0);
  });
});

describe("BM25", () => {
  it("ranks the document containing the query terms first", () => {
    const hits = hybridRerank(QUERY, DOCS, { dense: false });
    expect(hits[0].id).toBe("rfc");
    expect(hits[0].bm25).toBeGreaterThan(hits[hits.length - 1].bm25);
  });

  it("returns finite, non-negative scores", () => {
    const hits = hybridRerank(QUERY, DOCS, { dense: false });
    for (const h of hits) {
      expect(Number.isFinite(h.bm25)).toBe(true);
      expect(h.bm25).toBeGreaterThanOrEqual(0);
      expect(h.rrf).toBeGreaterThan(0);
      expect(h.rrf).toBeLessThanOrEqual(2 / (RRF_K + 1));
    }
  });
});

describe("local dense embedding", () => {
  it("is deterministic for identical input", () => {
    expect(localEmbedding("tunneling client access point")).toEqual(
      localEmbedding("tunneling client access point"),
    );
  });

  it("produces a unit vector", () => {
    const v = localEmbedding("portable storage device terminal conduit");
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    expect(norm).toBeCloseTo(1, 3);
  });

  it("scores similar text higher than unrelated text", () => {
    const q = localEmbedding("tunneling client access point for storage");
    const near = cosine(q, localEmbedding("client access point tunneling storage device"));
    const far = cosine(q, localEmbedding("optical spectrum defragmentation wavelength blocks"));
    expect(near).toBeGreaterThan(far);
  });
});

describe("reciprocal rank fusion", () => {
  it("fuses lexical and dense rankings deterministically", () => {
    const a = hybridRerank(QUERY, DOCS);
    const b = hybridRerank(QUERY, DOCS);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("keeps the lexically relevant document at the top", () => {
    expect(hybridRerank(QUERY, DOCS)[0].id).toBe("rfc");
  });

  it("degrades gracefully on an empty corpus", () => {
    expect(hybridRerank(QUERY, [])).toEqual([]);
  });
});
