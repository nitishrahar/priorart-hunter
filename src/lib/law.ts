/**
 * patent_law.ts — statutory date engine.
 *
 * Hard-enforced domain rules:
 *   1. Pre-AIA (EFD < 2013-03-16)   : 35 U.S.C. §102(b) one-year statutory bar
 *                                      (= US actual filing date - 1 year) and
 *                                      §102(a)/(e) cutoff (= earliest priority date).
 *   2. AIA     (EFD >= 2013-03-16)  : §102(a)(1) global public disclosure, strictly
 *                                      before earliest priority date; §102(a)(2)
 *                                      secret prior art filed before that date.
 *   3. EPC / UPC (Art. 54(2)/(3))   : absolute novelty, date < earliest priority date.
 *   4. Hard date gate               : publication_date >= cutoff  -> hard reject;
 *                                      missing/unverifiable date  -> UNVERIFIED_DATE
 *                                      quarantine (never ranked as winning art).
 */

export type Regime = "PRE_AIA" | "AIA" | "EPC_UPC";
export type CompareMode = "BEFORE" | "STRICTLY_BEFORE";

export const AIA_TRANSITION_DATE = "2013-03-16";

export interface StatutoryBar {
  id: string;
  statute: string;
  label: string;
  cutoff: string;
  compare: CompareMode;
  basis: string;
  /** Lower = more restrictive / earlier cutoff. */
  rank: number;
  note: string;
  /** Art qualifying here cannot be sworn behind by the patent owner. */
  statutoryBar: boolean;
}

export interface PatentDateInput {
  earliestPriorityDate: string;
  usActualFilingDate?: string | null;
  effectiveFilingDate: string;
  publicationDate?: string | null;
}

export interface CutoffReport {
  regime: Regime;
  regimeLabel: string;
  bars: StatutoryBar[];
  /** Most restrictive controlling cutoff: the hard date gate. */
  hardGateCutoff: string;
  hardGateBarId: string;
  swBehindImpossibleBefore: string | null;
}

export type GateVerdict = "PASS" | "REJECTED_AFTER_CUTOFF" | "UNVERIFIED_DATE";

export interface GateResult {
  verdict: GateVerdict;
  satisfiedBarId: string | null;
  appliedCutoff: string | null;
  publicationDate: string | null;
  reason: string;
  /** Days before the controlling cutoff (negative when rejected). */
  marginDays: number | null;
}

const pad = (n: number): string => String(n).padStart(2, "0");

const toUtcMs = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

const fromUtcMs = (ms: number): string => {
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
};

/** ISO date arithmetic that clamps Feb 29 -> Feb 28 on non-leap years. */
export function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const targetYear = y + years;
  const lastDay = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  return `${pad(targetYear)}-${pad(m)}-${pad(Math.min(d, lastDay))}`;
}

export function addDays(iso: string, days: number): string {
  return fromUtcMs(toUtcMs(iso) + days * 86_400_000);
}

export function diffDays(fromIso: string, toIso: string): number {
  return Math.round((toUtcMs(toIso) - toUtcMs(fromIso)) / 86_400_000);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1) return false;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= lastDay;
}

export function determineRegime(effectiveFilingDate: string): Regime {
  if (!isIsoDate(effectiveFilingDate)) {
    throw new Error(`effectiveFilingDate must be ISO yyyy-mm-dd, got "${effectiveFilingDate}"`);
  }
  return effectiveFilingDate < AIA_TRANSITION_DATE ? "PRE_AIA" : "AIA";
}

export const REGIME_LABEL: Record<Regime, string> = {
  PRE_AIA: "Pre-AIA · 35 U.S.C. §102 (pre-March 16, 2013)",
  AIA: "AIA · 35 U.S.C. §102 (post-March 16, 2013)",
  EPC_UPC: "EPC Art. 54(2)/(3) · UPC (Germany)",
};

/**
 * Build the ordered set of statutory cutoffs applicable to the patent-at-issue.
 */
export function computeCutoffs(dates: PatentDateInput, overrideRegime?: Regime): CutoffReport {
  const regime = overrideRegime ?? determineRegime(dates.effectiveFilingDate);
  const priority = dates.earliestPriorityDate;
  const bars: StatutoryBar[] = [];

  if (regime === "PRE_AIA") {
    if (dates.usActualFilingDate) {
      bars.push({
        id: "102b",
        statute: "35 U.S.C. §102(b)",
        label: "One-year statutory bar",
        cutoff: addYears(dates.usActualFilingDate, -1),
        compare: "BEFORE",
        basis: "US actual filing date − 1 year",
        rank: 1,
        note: "Printed publication or public use more than one year before the US filing date. The patent owner cannot swear behind it — highest-value art.",
        statutoryBar: true,
      });
    }
    bars.push({
      id: "102ae",
      statute: "35 U.S.C. §102(a)/(e)",
      label: "Prior invention / prior US filing cutoff",
      cutoff: priority,
      compare: "STRICTLY_BEFORE",
      basis: "Earliest priority date",
      rank: 0,
      note: "Known or used by others, or patented or described in a printed publication, before the applicant's invention date.",
      statutoryBar: false,
    });
  } else if (regime === "AIA") {
    bars.push({
      id: "102a1",
      statute: "35 U.S.C. §102(a)(1)",
      label: "Global public disclosure cutoff",
      cutoff: priority,
      compare: "STRICTLY_BEFORE",
      basis: "Earliest priority date (worldwide)",
      rank: 0,
      note: "Patented, described in a printed publication, in public use, on sale, or otherwise available to the public before the effective filing date — worldwide, no US nexus required.",
      statutoryBar: false,
    });
    bars.push({
      id: "102a2",
      statute: "35 U.S.C. §102(a)(2)",
      label: "Secret prior art cutoff",
      cutoff: priority,
      compare: "STRICTLY_BEFORE",
      basis: "US patent / published application effectively filed before earliest priority date",
      rank: 0,
      note: "Subject matter of a US patent or published US application that had an effective filing date before the claimed invention's effective filing date.",
      statutoryBar: false,
    });
  } else {
    bars.push({
      id: "epc54_2",
      statute: "EPC Art. 54(2)",
      label: "Absolute novelty — state of the art",
      cutoff: priority,
      compare: "STRICTLY_BEFORE",
      basis: "Earliest priority date (worldwide)",
      rank: 0,
      note: "Everything made available to the public by means of a written or oral description, by use, or in any other way, before the date of filing of the European patent application.",
      statutoryBar: false,
    });
    bars.push({
      id: "epc54_3",
      statute: "EPC Art. 54(3)",
      label: "Prior European applications (internal state of the art)",
      cutoff: priority,
      compare: "STRICTLY_BEFORE",
      basis: "Earliest priority date — designated Contracting States",
      rank: 0,
      note: "Content of earlier European applications filed before the filing date and published on or after that date is prior art only for designated Contracting States.",
      statutoryBar: false,
    });
  }

  bars.sort((a, b) => a.rank - b.rank || a.cutoff.localeCompare(b.cutoff));

  const hardGate = bars[0];
  const swBehind = bars.find((b) => b.statutoryBar)?.cutoff ?? null;

  return {
    regime,
    regimeLabel: REGIME_LABEL[regime],
    bars,
    hardGateCutoff: hardGate.cutoff,
    hardGateBarId: hardGate.id,
    swBehindImpossibleBefore: swBehind,
  };
}

/**
 * Hard date gate. A reference must predate at least one applicable cutoff to be
 * eligible; references with no verifiable archival date are quarantined, never
 * ranked as winning prior art.
 */
export function gateCandidate(
  publicationDate: string | null | undefined,
  report: CutoffReport,
  opts: { archivalEvidence?: boolean } = {},
): GateResult {
  if (!isIsoDate(publicationDate)) {
    return {
      verdict: "UNVERIFIED_DATE",
      satisfiedBarId: null,
      appliedCutoff: null,
      publicationDate: null,
      reason:
        opts.archivalEvidence === false
          ? "No verifiable archival date on the face of the document and no Wayback capture carrying a timestamp."
          : "Publication date missing or not in ISO form — quarantined as UNVERIFIED_DATE, excluded from ranking.",
      marginDays: null,
    };
  }

  for (const bar of report.bars) {
    const ok =
      bar.compare === "STRICTLY_BEFORE"
        ? publicationDate < bar.cutoff
        : publicationDate < bar.cutoff;
    if (ok) {
      return {
        verdict: "PASS",
        satisfiedBarId: bar.id,
        appliedCutoff: bar.cutoff,
        publicationDate,
        reason: `Published ${diffDays(publicationDate, bar.cutoff)} days before the ${bar.statute} cutoff (${bar.cutoff}).`,
        marginDays: diffDays(publicationDate, bar.cutoff),
      };
    }
  }

  const latest = report.bars[report.bars.length - 1];
  return {
    verdict: "REJECTED_AFTER_CUTOFF",
    satisfiedBarId: null,
    appliedCutoff: latest.cutoff,
    publicationDate,
    reason: `Publication date ${publicationDate} is on or after the controlling cutoff ${latest.cutoff} (${latest.statute}). Hard-rejected by the date gate.`,
    marginDays: diffDays(publicationDate, latest.cutoff),
  };
}

/* ------------------------------------------------------------------ *
 * Document ID normalisation + dedup / family disqualification gate
 * ------------------------------------------------------------------ */

const KIND_CODES = [
  "A1", "A2", "A3", "A8", "A9",
  "B1", "B2", "B3", "B8", "B9",
  "C1", "C2", "C8", "C9",
  "E1", "E2",
  "F1", "G1",
  "S1",
  "T1", "U1", "U2", "U3", "U4", "U5",
  "Y1", "Y2",
  // Bare publication kind codes (JP/CN/WO applications). Guarded below so a
  // short identifier can never lose its trailing character.
  "A",
];

/**
 * Normalise a document identifier so that kind-code drift and leading-zero
 * drift cannot defeat the cited-reference / family dedup gate.
 *   "US 06/285,999 B1" -> "US6285999"
 *   "US2004/0064722 A1" -> "US20040064722"
 *   "KR 10-2001-0084950" -> "KR1020010084950"
 *   "JPH05235744A"      -> "JPH05235744"
 */
export function normalizeDocId(raw: string): string {
  let s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!s) return "";

  // Strip a trailing kind code (longest match first).
  for (const kind of KIND_CODES) {
    if (s.length > kind.length && s.endsWith(kind)) {
      const before = s.slice(0, s.length - kind.length);
      if (/[0-9]$/.test(before)) {
        s = before;
        break;
      }
    }
  }

  const m = s.match(/^([A-Z]{2})(.*)$/);
  if (m) {
    const [, country, rest] = m;
    const stripped = rest.replace(/^0+(?=\d)/, "");
    return country + stripped;
  }
  return s.replace(/^0+(?=\d)/, "");
}

export type DisqualVerdict = {
  disqualified: boolean;
  reason: string | null;
  matchedRef: string | null;
};

/**
 * Mandatory dedup gate: disqualify any candidate matching a reference cited on
 * the face of the patent-at-issue, or belonging to the patent's own family.
 */
export function disqualify(
  candidateDocId: string,
  citedRefs: string[],
  family: string[],
): DisqualVerdict {
  const target = normalizeDocId(candidateDocId);
  if (!target) {
    return { disqualified: true, reason: "EMPTY_DOC_ID", matchedRef: null };
  }

  // Own family first: it is the more specific disqualification.
  for (const member of family) {
    if (normalizeDocId(member) === target) {
      return {
        disqualified: true,
        reason: "OWN_FAMILY — reference is an INPADOC family member of the patent-at-issue",
        matchedRef: member,
      };
    }
  }

  for (const cited of citedRefs) {
    if (normalizeDocId(cited) === target) {
      return {
        disqualified: true,
        reason: "CITED_ON_FACE — reference is already cited on the face of the patent-at-issue",
        matchedRef: cited,
      };
    }
  }

  return { disqualified: false, reason: null, matchedRef: null };
}

export const LAW_HELPERS = {
  pad,
  toUtcMs,
  fromUtcMs,
};
