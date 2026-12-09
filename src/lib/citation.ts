/**
 * citation_formatter.ts — strict Unified Patents PATROLL / Pearl formatting.
 *
 *  Issued US patents      : "567 Patent at Col. 3, Ln. 7-10" / "Smith at 4:65-5:3"
 *  Publications / foreign  : "KR-950 at Para. 0065" / "¶¶ 0065-0068"
 *  NPL (RFC, IEEE, PDFs)   : "802.11-1999 at pg. 4, Fig. 5" / "RFC-3720 at Sec. 3.2, pg. 14"
 *
 *  Every Wayback NPL citation carries an immutable archival proof block.
 */

import { normalizeDocId } from "./law";

export type ReferenceKind = "US_PATENT" | "PUBLICATION" | "FOREIGN_PATENT" | "NPL";

export type CitationForm =
  | "US_PATENT_COL_LINE"
  | "PUB_PARA"
  | "NPL_PAGE"
  | "NPL_PAGE_FIG"
  | "NPL_SEC_PAGE";

export interface CiteableRef {
  docId: string;
  kind: ReferenceKind;
  /** Override the derived short title (e.g. an inventor surname). */
  shortTitle?: string;
  inventorShort?: string;
  /** NPL slug, e.g. "802.11-1999" or "RFC-3720". */
  nplSlug?: string;
}

export interface CitationCoords {
  form: CitationForm;
  col?: number;
  endCol?: number;
  lineStart?: number;
  lineEnd?: number;
  paraStart?: number;
  paraEnd?: number;
  page?: number;
  fig?: string;
  section?: string;
}

const pad4 = (n: number): string => String(n).padStart(4, "0");

/**
 * Derive the PATROLL short title for a reference.
 *
 * Document identifiers are normalised first so that kind-code and
 * leading-zero drift cannot leak into the short title:
 *   US10397374B2       -> "374 Patent"
 *   US08539047B2       -> "047 Patent"
 *   KR1020010084950A   -> "KR-950"
 *   US20040064722A1    -> "US-2004-0064722"
 */
export function shortTitle(ref: CiteableRef): string {
  if (ref.shortTitle) return ref.shortTitle;
  const id = ref.docId.toUpperCase().replace(/[^A-Z0-9]/g, "");

  if (ref.kind === "NPL") {
    if (ref.nplSlug) return ref.nplSlug;
    const rfc = id.match(/^RFC(\d+)$/);
    if (rfc) return `RFC-${rfc[1]}`;
    return ref.docId.slice(0, 18);
  }

  const normalised = normalizeDocId(ref.docId);

  if (ref.kind === "US_PATENT") {
    if (ref.inventorShort) return ref.inventorShort;
    const digits = normalised.replace(/^[A-Z]{2}/, "");
    return `${digits.slice(-3)} Patent`;
  }

  if (ref.kind === "PUBLICATION") {
    const m = normalised.match(/^([A-Z]{2})(\d{4})(\d+)$/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    return normalised;
  }

  // FOREIGN_PATENT -> "KR-950", "JP-427", "CN-290"
  const country = normalised.slice(0, 2);
  const serial = normalised.slice(2);
  return `${country}-${serial.slice(-3)}`;
}

/** Format a citation exactly as PATROLL/Pearl require. */
export function formatCitation(ref: CiteableRef, coords: CitationCoords): string {
  const st = shortTitle(ref);

  switch (coords.form) {
    case "US_PATENT_COL_LINE": {
      const { col, endCol, lineStart, lineEnd } = coords;
      if (col === undefined || lineStart === undefined) {
        throw new Error("US_PATENT_COL_LINE requires col and lineStart");
      }
      const end = lineEnd ?? lineStart;
      if (endCol !== undefined && endCol !== col) {
        return `${st} at ${col}:${lineStart}-${endCol}:${end}`;
      }
      return `${st} at Col. ${col}, Ln. ${lineStart}-${end}`;
    }
    case "PUB_PARA": {
      const start = coords.paraStart;
      if (start === undefined) throw new Error("PUB_PARA requires paraStart");
      const end = coords.paraEnd ?? start;
      if (end === start) return `${st} at Para. ${pad4(start)}`;
      return `${st} at ¶¶ ${pad4(start)}-${pad4(end)}`;
    }
    case "NPL_PAGE": {
      if (coords.page === undefined) throw new Error("NPL_PAGE requires page");
      return `${st} at pg. ${coords.page}`;
    }
    case "NPL_PAGE_FIG": {
      if (coords.page === undefined || !coords.fig) {
        throw new Error("NPL_PAGE_FIG requires page and fig");
      }
      return `${st} at pg. ${coords.page}, Fig. ${coords.fig}`;
    }
    case "NPL_SEC_PAGE": {
      if (!coords.section || coords.page === undefined) {
        throw new Error("NPL_SEC_PAGE requires section and page");
      }
      return `${st} at Sec. ${coords.section}, pg. ${coords.page}`;
    }
    default: {
      const never: never = coords.form;
      throw new Error(`Unknown citation form: ${String(never)}`);
    }
  }
}

export interface ArchivalProof {
  permalink: string;
  captureTimestamp: string;
  originalUrl: string;
  httpStatus: number;
  /** PDF document info dictionary, when the capture is a PDF. */
  pdfCreationDate?: string;
  pdfModDate?: string;
  sha256: string;
  /** Digest collapse id from the CDX API. */
  digest?: string;
}

/** Immutable archival proof block for every Wayback-hosted NPL citation. */
export function waybackPermalink(timestamp: string, originalUrl: string): string {
  if (!/^\d{14}$/.test(timestamp)) {
    throw new Error(`Wayback timestamp must be 14 digits, got "${timestamp}"`);
  }
  return `https://web.archive.org/web/${timestamp}id_/${originalUrl}`;
}

export function buildArchivalProof(input: {
  timestamp: string;
  originalUrl: string;
  httpStatus?: number;
  pdfCreationDate?: string;
  pdfModDate?: string;
  sha256: string;
  digest?: string;
}): ArchivalProof {
  return {
    permalink: waybackPermalink(input.timestamp, input.originalUrl),
    captureTimestamp: input.timestamp,
    originalUrl: input.originalUrl,
    httpStatus: input.httpStatus ?? 200,
    pdfCreationDate: input.pdfCreationDate,
    pdfModDate: input.pdfModDate,
    sha256: input.sha256,
    digest: input.digest,
  };
}

export function formatTimestamp(ts: string): string {
  if (!/^\d{14}$/.test(ts)) return ts;
  return `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)} ${ts.slice(8, 10)}:${ts.slice(10, 12)}:${ts.slice(12, 14)} UTC`;
}
