import { describe, expect, it } from "vitest";

import {
  normalize,
  normalizeWithMap,
  similarity,
  splitAroundSpan,
  VERIFICATION_THRESHOLD,
  verifyQuote,
} from "@/lib/quote";

const RAW =
  "The device stores its contents in flash memory that remains powered by the host bus.";

describe("normalisation", () => {
  it("collapses whitespace, folds typography and lowercases", () => {
    expect(normalize("  The   Device\tstores\n contents ”quoted” ")).toBe(
      "the device stores contents \"quoted\"",
    );
  });

  it("keeps an index map back to the original string", () => {
    const source = "A  \n B";
    const n = normalizeWithMap(source);
    expect(n.text).toBe("a b");
    expect(source[n.map[0]]).toBe("A");
    expect(source[n.map[1]]).toBe("B");
  });
});

describe("difflib-compatible ratio", () => {
  it("is 1 for identical strings and 0 against empty", () => {
    expect(similarity("abc", "abc")).toBe(1);
    expect(similarity("", "abc")).toBe(0);
    expect(similarity("abc", "")).toBe(0);
  });

  it("rewards shared subsequences and stays inside [0,1]", () => {
    const near = similarity("the quick brown fox", "the quick red fox");
    const far = similarity("the quick brown fox", "spectral quantum vortex");
    expect(near).toBeGreaterThan(0.6);
    expect(near).toBeLessThan(1);
    expect(far).toBeLessThan(near);
    expect(far).toBeGreaterThanOrEqual(0);
    expect(similarity("portable storage device", "portable storage device")).toBe(1);
  });
});

describe("verbatim quote gate", () => {
  it("accepts a byte-exact quotation with offsets", () => {
    const r = verifyQuote(RAW, RAW);
    expect(r.status).toBe("VERIFIED");
    expect(r.method).toBe("EXACT");
    expect(r.ratio).toBe(1);
    expect(r.startOffset).toBe(0);
    expect(r.endOffset).toBe(RAW.length);
  });

  it("accepts a whitespace-normalised quotation and maps offsets back to raw", () => {
    const messy = "The device stores\n\n its contents in flash memory\nthat remains powered by the host bus.";
    const r = verifyQuote(messy, RAW);
    expect(r.status).toBe("VERIFIED");
    expect(r.method).toBe("NORMALIZED_EXACT");
    expect(r.startOffset).toBe(0);
    expect(r.endOffset).toBe(RAW.length);
  });

  it("finds a quotation located mid-document", () => {
    const prefix = "4.2 Bulk-Only Transport. ";
    const raw = prefix + RAW;
    const r = verifyQuote("remains powered by the host bus.", raw);
    expect(r.status).toBe("VERIFIED");
    expect(r.startOffset).toBe(raw.indexOf("remains powered by the host bus."));
  });

  it("refuses altered wording below the threshold", () => {
    const altered = "The device stores its contents in magnetic memory that remains powered by the host bus.";
    const r = verifyQuote(altered, RAW);
    expect(r.status).toBe("MISMATCH");
    expect(r.ratio).toBeGreaterThan(0.8);
    expect(r.ratio).toBeLessThan(VERIFICATION_THRESHOLD);
    expect(r.startOffset).toBeNull();
    expect(r.endOffset).toBeNull();
    expect(r.reason).toContain("below");
  });

  it("refuses a quotation absent from the source entirely", () => {
    const r = verifyQuote("the archive holds no record of this sentence whatsoever", RAW);
    expect(r.status).toBe("MISMATCH");
    expect(r.ratio).toBeLessThan(VERIFICATION_THRESHOLD);
    expect(["NOT_FOUND", "FUZZY_0.96"]).toContain(r.method);
    expect(r.startOffset).toBeNull();
  });

  it("refuses empty quotations and missing sources", () => {
    expect(verifyQuote("", RAW).status).toBe("MISMATCH");
    expect(verifyQuote("anything", "").status).toBe("MISMATCH");
    expect(verifyQuote("anything", "").reason).toContain("cannot be verified");
  });

  it("honours a configurable threshold", () => {
    // One token away from the source: inside a 0.90 gate, outside 0.96.
    const minor = "The device stores its contents in flash memory that remains powered by the local bus.";
    const strict = verifyQuote(minor, RAW);
    const relaxed = verifyQuote(minor, RAW, { threshold: 0.9 });
    expect(strict.status).toBe("MISMATCH");
    expect(strict.ratio).toBeGreaterThan(0.9);
    expect(strict.ratio).toBeLessThan(VERIFICATION_THRESHOLD);
    expect(relaxed.status).toBe("VERIFIED");
    expect(relaxed.method).toBe("FUZZY_0.96");
    expect(relaxed.startOffset).not.toBeNull();
    expect(relaxed.endOffset).toBeGreaterThan(relaxed.startOffset as number);
  });
});

describe("viewer span split", () => {
  it("returns the three segments around a verified span", () => {
    const raw = "AAA BBB CCC";
    const { before, match, after } = splitAroundSpan(raw, 4, 7);
    expect(before).toBe("AAA ");
    expect(match).toBe("BBB");
    expect(after).toBe(" CCC");
  });

  it("degrades to the whole document when there is no span", () => {
    const raw = "AAA BBB";
    expect(splitAroundSpan(raw, null, null)).toEqual({ before: raw, match: "", after: "" });
    expect(splitAroundSpan(raw, 5, 2)).toEqual({ before: raw, match: "", after: "" });
  });
});
