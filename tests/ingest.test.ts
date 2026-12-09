import { describe, expect, it } from "vitest";

import {
  decodeEntities,
  htmlToText,
  ingestDocument,
  normalizeDocumentText,
  reverifyQuotes,
  sha256Of,
} from "@/lib/ingest";
import { verifyQuote } from "@/lib/quote";

describe("text normalisation", () => {
  it("collapses whitespace and normalises line endings", () => {
    expect(normalizeDocumentText("a  b\r\nc\n\n\n d ")).toBe("a b\nc\n\nd");
    expect(normalizeDocumentText("  spaced \t out  ")).toBe("spaced out");
  });

  it("decodes named, decimal and hexadecimal entities", () => {
    expect(decodeEntities("a &amp; b &lt;c&gt; &quot;d&quot;")).toBe('a & b <c> "d"');
    expect(decodeEntities("caf&#233; &#x2014; dash")).toBe("café — dash");
    expect(decodeEntities("&unknown; stays")).toBe("&unknown; stays");
  });

  it("drops script and style blocks entirely", () => {
    const html = `<html><head><style>.a{color:red}</style>
      <script>alert("x")</script></head>
      <body><h1>Title</h1><p>First paragraph.</p><p>Second&nbsp;paragraph.</p></body></html>`;
    const text = htmlToText(html);
    expect(text).toContain("Title");
    expect(text).toContain("First paragraph.");
    expect(text).toContain("Second paragraph.");
    expect(text).not.toContain("alert");
    expect(text).not.toContain("color:red");
  });

  it("turns block boundaries into line breaks", () => {
    expect(htmlToText("<div>one</div><div>two</div>three")).toBe("one\ntwo\nthree");
    // A <br> immediately after a block close is a real paragraph break, so it
    // correctly yields a blank line rather than being silently swallowed.
    expect(htmlToText("<div>one</div><div>two</div><br>three")).toBe("one\ntwo\n\nthree");
  });

  it("handles plain text sources without markup", () => {
    expect(htmlToText("plain rfc body\n\nsecond line")).toBe("plain rfc body\n\nsecond line");
  });
});

describe("content hashing", () => {
  it("matches the published SHA-256 of a known string", () => {
    // FIPS 180-4 worked example: SHA-256("abc")
    expect(sha256Of("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("is stable for identical input and differs for one character", () => {
    expect(sha256Of("tunneling")).toBe(sha256Of("tunneling"));
    expect(sha256Of("tunneling")).not.toBe(sha256Of("tunneling "));
  });
});

describe("offline ingestion", () => {
  it("hashes the bundled corpus and reports offline mode", async () => {
    const result = await ingestDocument({
      docId: "RFC3720",
      source: "IETF_DATATRACKER",
      url: "https://www.rfc-editor.org/rfc/rfc3720.html",
      bundledText: "  The connection carries the commands and the data blocks. ",
      live: false,
    });
    expect(result.mode).toBe("offline");
    expect(result.text).toBe("The connection carries the commands and the data blocks.");
    expect(result.sha256).toBe(sha256Of(result.text));
    expect(result.charCount).toBe(result.text.length);
    expect(result.error).toBeNull();
  });

  it("records why a live fetch did not happen when no url exists", async () => {
    const result = await ingestDocument({
      docId: "NOURL",
      source: "CORPUS",
      url: null,
      bundledText: "body text",
      live: true,
    });
    expect(result.mode).toBe("offline");
    expect(result.error).toContain("no source url");
    expect(result.sha256).toBe(sha256Of("body text"));
  });

  it("falls back to the bundled corpus when the live source is unreachable", async () => {
    const result = await ingestDocument({
      docId: "DEAD",
      source: "TEST",
      url: "http://127.0.0.1:1/does-not-exist",
      bundledText: "bundled wording",
      live: true,
      timeoutMs: 800,
    });
    expect(result.mode).toBe("offline");
    expect(result.text).toBe("bundled wording");
    expect(result.error).toContain("live fetch failed");
    expect(result.sha256).toBe(sha256Of("bundled wording"));
  });
});

describe("re-verification against ingested text", () => {
  const quote = "The host may map the device logical units as ordinary disks under the existing file system without a custom driver";

  it("keeps a quotation when the ingested text matches", () => {
    const before = verifyQuote(quote, quote);
    const [row] = reverifyQuotes(
      [{ id: "q1", limitationIndex: 1, text: quote, verification: before }],
      quote,
    );
    expect(row.after.status).toBe("VERIFIED");
    expect(row.changed).toBe(false);
  });

  it("tolerates whitespace drift in the ingested text", () => {
    const before = verifyQuote(quote, quote);
    const spaced = quote.replace(/ /g, "  ");
    const [row] = reverifyQuotes(
      [{ id: "q1", limitationIndex: 1, text: quote, verification: before }],
      spaced,
    );
    expect(row.after.status).toBe("VERIFIED");
    expect(row.changed).toBe(false);
  });

  it("flips to MISMATCH when the source no longer contains the wording", () => {
    const before = verifyQuote(quote, quote);
    expect(before.status).toBe("VERIFIED");

    const ingested =
      "The apparatus maps logical units as removable volumes through the standard file system driver.";
    const [row] = reverifyQuotes(
      [{ id: "q1", limitationIndex: 1, text: quote, verification: before }],
      ingested,
    );

    expect(row.before.status).toBe("VERIFIED");
    expect(row.after.status).toBe("MISMATCH");
    expect(row.changed).toBe(true);
    expect(row.after.startOffset).toBeNull();
  });

  it("reports flips per quote so the export can reopen limitations", () => {
    const before = verifyQuote(quote, quote);
    const other = "The conduit issues the communication instructions without requiring a power source.";

    const rows = reverifyQuotes(
      [
        { id: "keep", limitationIndex: 1, text: quote, verification: before },
        // Verified against its own source, then the source changes underneath it.
        { id: "drop", limitationIndex: 5, text: other, verification: verifyQuote(other, other) },
      ],
      quote,
    );

    expect(rows.find((r) => r.id === "drop")?.before.status).toBe("VERIFIED");
    expect(rows.find((r) => r.id === "drop")?.after.status).toBe("MISMATCH");
    expect(rows.filter((r) => r.changed)).toHaveLength(1);
    expect(rows.find((r) => r.id === "keep")?.changed).toBe(false);
    expect(rows.find((r) => r.id === "drop")?.changed).toBe(true);
  });
});
