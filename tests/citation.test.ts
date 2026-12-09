import { describe, expect, it } from "vitest";

import {
  buildArchivalProof,
  formatCitation,
  formatTimestamp,
  shortTitle,
  waybackPermalink,
} from "@/lib/citation";

describe("short titles", () => {
  it("derives the PATROLL short title for an issued US patent", () => {
    expect(shortTitle({ docId: "US10397374B2", kind: "US_PATENT" })).toBe("374 Patent");
    expect(shortTitle({ docId: "US08539047B2", kind: "US_PATENT" })).toBe("047 Patent");
  });

  it("honours an inventor surname override", () => {
    expect(shortTitle({ docId: "US0000001B2", kind: "US_PATENT", inventorShort: "Smith" })).toBe(
      "Smith",
    );
  });

  it("derives foreign and publication short titles", () => {
    expect(shortTitle({ docId: "KR1020010084950A", kind: "FOREIGN_PATENT" })).toBe("KR-950");
    expect(shortTitle({ docId: "US20040064722A1", kind: "PUBLICATION" })).toBe("US-2004-0064722");
  });

  it("derives NPL slugs", () => {
    expect(shortTitle({ docId: "RFC3720", kind: "NPL" })).toBe("RFC-3720");
    expect(shortTitle({ docId: "IEEE80211-1999", kind: "NPL", nplSlug: "802.11-1999" })).toBe(
      "802.11-1999",
    );
  });
});

describe("PATROLL / Pearl citation formats", () => {
  const us = { docId: "US0000567B2", kind: "US_PATENT" as const };
  const kr = { docId: "KR1020010084950A", kind: "FOREIGN_PATENT" as const };
  const rfc = { docId: "RFC3720", kind: "NPL" as const, nplSlug: "RFC-3720" };
  const ieee = { docId: "IEEE80211-1999", kind: "NPL" as const, nplSlug: "802.11-1999" };

  it("formats issued-patent column and line citations", () => {
    expect(formatCitation(us, { form: "US_PATENT_COL_LINE", col: 3, lineStart: 7, lineEnd: 10 })).toBe(
      "567 Patent at Col. 3, Ln. 7-10",
    );
    expect(
      formatCitation(us, { form: "US_PATENT_COL_LINE", col: 4, lineStart: 65, endCol: 5, lineEnd: 3 }),
    ).toBe("567 Patent at 4:65-5:3");
  });

  it("defaults a single-line citation when lineEnd is absent", () => {
    expect(formatCitation(us, { form: "US_PATENT_COL_LINE", col: 3, lineStart: 7 })).toBe(
      "567 Patent at Col. 3, Ln. 7-7",
    );
  });

  it("formats publication and foreign paragraph citations", () => {
    expect(formatCitation(kr, { form: "PUB_PARA", paraStart: 65 })).toBe("KR-950 at Para. 0065");
    expect(formatCitation(kr, { form: "PUB_PARA", paraStart: 65, paraEnd: 68 })).toBe(
      "KR-950 at ¶¶ 0065-0068",
    );
  });

  it("formats NPL page, figure and section citations", () => {
    expect(formatCitation(ieee, { form: "NPL_PAGE", page: 4 })).toBe("802.11-1999 at pg. 4");
    expect(formatCitation(ieee, { form: "NPL_PAGE_FIG", page: 4, fig: "5" })).toBe(
      "802.11-1999 at pg. 4, Fig. 5",
    );
    expect(formatCitation(rfc, { form: "NPL_SEC_PAGE", section: "3.2", page: 14 })).toBe(
      "RFC-3720 at Sec. 3.2, pg. 14",
    );
  });

  it("refuses to emit a citation with missing coordinates", () => {
    expect(() => formatCitation(us, { form: "US_PATENT_COL_LINE" })).toThrow();
    expect(() => formatCitation(kr, { form: "PUB_PARA" })).toThrow();
    expect(() => formatCitation(rfc, { form: "NPL_PAGE" })).toThrow();
    expect(() => formatCitation(ieee, { form: "NPL_PAGE_FIG", page: 4 })).toThrow();
    expect(() => formatCitation(rfc, { form: "NPL_SEC_PAGE", page: 14 })).toThrow();
  });
});

describe("Wayback archival proof", () => {
  it("builds the immutable id_ permalink", () => {
    const proof = buildArchivalProof({
      timestamp: "20030412074510",
      originalUrl: "http://www.usb.org/developers/class_docs/mass_storage_10.pdf",
      sha256: "abc123",
      pdfCreationDate: "1999-11-15T08:12:04Z",
      pdfModDate: "2001-06-04T17:41:55Z",
    });
    expect(proof.permalink).toBe(
      "https://web.archive.org/web/20030412074510id_/http://www.usb.org/developers/class_docs/mass_storage_10.pdf",
    );
    expect(proof.httpStatus).toBe(200);
    expect(proof.pdfCreationDate).toBe("1999-11-15T08:12:04Z");
  });

  it("rejects a malformed capture timestamp", () => {
    expect(() => waybackPermalink("2003", "http://example.com")).toThrow();
    expect(() =>
      buildArchivalProof({ timestamp: "03041207451", originalUrl: "x", sha256: "y" }),
    ).toThrow();
  });

  it("formats a capture timestamp for display", () => {
    expect(formatTimestamp("20030412074510")).toBe("2003-04-12 07:45:10 UTC");
  });
});
