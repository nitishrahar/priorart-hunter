import { describe, expect, it } from "vitest";

import {
  parseGooglePatentsClaims,
  parseGooglePatentsDescription,
  parseGooglePatentFull,
  pickIndependentClaim,
} from "@/lib/gp_parse";
import { fetchReferenceFullText } from "@/lib/ingest";
import { sha256Of, normalizeDocumentText } from "@/lib/ingest";

/** Reproduction of the real Google Patents claims markup (verified live). */
const GP_HTML = `<html><head><title>US10397374B2 - Apparatus, method and system for a tunneling client access point - Google Patents</title>
<meta name="description" content="An apparatus, method and system for a tunneling client access point: a portable storage device that disposes its memory for access by a terminal and communicates through a conduit to network nodes."/></head><body>
<section itemprop="claims" itemscope>
  <h2>Claims (<span itemprop="count">3</span>)</h2>
  <div itemprop="content" html><div class="claims" lang="EN" load-source="patent-office">
  <claim-statement>What is claimed is:</claim-statement>
  <div class="claim"> <div class="claim" id="CLM-00001" num="00001">
      <div class="claim-text">1. A method for a portable storage device to access a terminal, the method comprising:</div>
      <div class="claim-text">providing memory disposed on the portable storage device for access by the terminal;</div>
      <div class="claim-text">executing, on the terminal, processing instructions stored in the memory to access the terminal;</div>
      <div class="claim-text">communicating, through a conduit disposed between the portable storage device and a communications network having a plurality of communications network nodes, between the terminal and the plurality of communications network nodes; and</div>
      <div class="claim-text">wherein the portable storage device is tunneled through the terminal such that contents appear to a user as contained on the device.</div>
  </div></div>
  <div class="claim" id="CLM-00002" num="00002">
      <div class="claim-text">2. The method of claim <claim-ref idref="CLM-00001">1</claim-ref>, wherein the terminal mounts the memory as a virtual disk drive through an operating system of the terminal.</div></div>
  <div class="claim" id="CLM-00003" num="00003">
      <div class="claim-text">3. An apparatus comprising a memory and a processor disposed in communication with the memory, and a conduit for external communications disposed in communication with the processor.</div></div>
  </div></div>
</section>
<section itemprop="description">
  <div itemprop="content" html><div class="description">
    <div class="description-paragraph" num="p-0001">CROSS-REFERENCE TO RELATED APPLICATIONS. This application is a continuation of prior filed applications.</div>
    <div class="description-paragraph" num="p-0002">The present invention is directed generally to an apparatus, method, and system of accessing data, and more particularly, to an apparatus, method and system to transmit and process data comprising a portable device in communication with a terminal and a communications network comprising a plurality of communications network nodes.</div>
  </div></div>
</section>
</body></html>`;

describe("Google Patents claims parser", () => {
  const claims = parseGooglePatentsClaims(GP_HTML);

  it("extracts every claim anchored by its CLM identifier", () => {
    expect(claims).toHaveLength(3);
    expect(claims.map((c) => c.number)).toEqual([1, 2, 3]);
  });

  it("concatenates phrase-split claim-text blocks and excludes nested claims", () => {
    expect(claims[0].text.startsWith("1. A method for a portable storage device")).toBe(true);
    expect(claims[0].text).toContain("tunneled through the terminal");
    expect(claims[0].text).toContain("communicating, through a conduit");
    // The nested claim-2 markup must not leak into claim 1's body.
    expect(claims[0].text).not.toContain("virtual disk drive");
    expect(claims[0].text.length).toBeGreaterThan(400);
  });

  it("classifies independent vs dependent claims", () => {
    expect(claims[0].independent).toBe(true);
    expect(claims[1].independent).toBe(false); // "The method of claim 1, wherein ..."
    expect(claims[2].independent).toBe(true);
    expect(claims.filter((c) => c.independent)).toHaveLength(2);
  });

  it("preserves the statutory transition language used by the decomposer", () => {
    expect(claims[0].text).toContain("comprising:");
    expect(claims[0].text).toContain("wherein");
    expect(claims[2].text).toContain("An apparatus comprising");
  });

  it("picks the first independent claim as claim 1", () => {
    const picked = pickIndependentClaim(claims);
    expect(picked?.number).toBe(1);
    expect(picked?.independent).toBe(true);
    expect(picked?.text).toContain("A method for a portable storage device");
  });

  it("returns nothing rather than a hollow record on non-claim markup", () => {
    expect(parseGooglePatentsClaims("<html><body><p>no claims here</p></body></html>")).toEqual([]);
    expect(parseGooglePatentsClaims("")).toEqual([]);
    expect(pickIndependentClaim([])).toBeNull();
  });

  it("parses the description into paragraph-separated text", () => {
    const desc = parseGooglePatentsDescription(GP_HTML);
    expect(desc).toContain("CROSS-REFERENCE TO RELATED APPLICATIONS");
    expect(desc).toContain("plurality of communications network nodes");
    expect(desc).toContain("\n\n");
  });

  it("assembles a complete record with real claim-1 text", () => {
    const full = parseGooglePatentFull(GP_HTML, "US10397374B2");
    expect(full.docId).toBe("US10397374B2");
    expect(full.claims).toHaveLength(3);
    expect(full.independentClaimCount).toBe(2);
    expect(full.claim1Text).toContain("providing memory disposed on the portable storage device");
    expect(full.title).toContain("tunneling client access point");
    expect(full.abstract).toContain("tunneling client access point");
    expect(full.url).toBe("https://patents.google.com/patent/US10397374B2/en");
  });
});

describe("reference full-text routing", () => {
  it("keeps the bundled corpus when live is disabled", async () => {
    const r = await fetchReferenceFullText({
      docId: "RFC3720",
      shortTitle: "RFC-3720",
      kind: "NPL",
      lang: "en",
      url: "https://www.rfc-editor.org/rfc/rfc3720.txt",
      bundledText: "  bundled wording  ",
      live: false,
    });
    expect(r.mode).toBe("BUNDLED");
    expect(r.text).toBe("bundled wording");
    expect(r.sha256).toBe(sha256Of("bundled wording"));
    expect(r.route).toContain("live=false");
    expect(r.claims).toBeNull();
  });

  it("reports why no live route exists for an unknown source", async () => {
    const r = await fetchReferenceFullText({
      docId: "MYSTERY",
      shortTitle: "X",
      kind: "NPL",
      lang: "en",
      url: null,
      archiveUrl: null,
      bundledText: "text",
      live: true,
    });
    expect(r.mode).toBe("BUNDLED");
    expect(r.route).toContain("no live route");
    expect(r.error).toBeNull();
  });

  it("falls back to the bundled corpus when the live source does not exist", async () => {
    // A real RFC-editor request for a number that was never issued returns 404,
    // which must degrade to the bundled corpus rather than fail the pipeline.
    const r = await fetchReferenceFullText({
      docId: "RFC999999",
      shortTitle: "X",
      kind: "NPL",
      lang: "en",
      url: "https://www.rfc-editor.org/rfc/rfc999999.txt",
      bundledText: "bundled wording",
      live: true,
      timeoutMs: 8000,
    });
    expect(r.mode).toBe("BUNDLED");
    expect(r.text).toBe("bundled wording");
    expect(r.sha256).toBe(sha256Of("bundled wording"));
    expect(r.route).toContain("rfc-editor");
    expect(r.error).toContain("unreachable");
  });
});

describe("digest integrity", () => {
  it("produces a stable digest for normalised text", () => {
    const a = normalizeDocumentText("A  B\n\nC");
    const b = normalizeDocumentText("A B\n\nC");
    expect(sha256Of(a)).toBe(sha256Of(b));
    expect(sha256Of(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});
