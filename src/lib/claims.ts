/**
 * claim_decomposer.ts — deterministic claim -> atomic limitation parser.
 *
 * No LLM is required: claims are split on drafting grammar (transitions,
 * semicolons, wherein-clauses), classified, and weighted so that the inventive
 * "point of novelty" carries more mass than the preamble and boilerplate.
 * The weights feed the §102 / §103 optimisation directly.
 */

export type LimitationKind =
  | "PREAMBLE"
  | "TRANSITION"
  | "ELEMENT"
  | "WHEREIN"
  | "CONCLUSION";

export interface Limitation {
  index: number;
  text: string;
  kind: LimitationKind;
  /** Normalised importance weight, sums to 1 across the claim. */
  weight: number;
  weightRaw: number;
  cues: string[];
  isPointOfNovelty: boolean;
}

export interface ParsedClaim {
  number: number;
  independent: boolean;
  text: string;
  limitations: Limitation[];
  totalWeight: number;
  noveltyIndex: number;
}

const CUES: { phrase: string; bonus: number }[] = [
  { phrase: "configured to", bonus: 0.12 },
  { phrase: "operably", bonus: 0.1 },
  { phrase: "in response to", bonus: 0.12 },
  { phrase: "without requiring", bonus: 0.14 },
  { phrase: "plurality of", bonus: 0.06 },
  { phrase: "tunnel", bonus: 0.14 },
  { phrase: "whereby", bonus: 0.1 },
  { phrase: "such that", bonus: 0.08 },
  { phrase: "mapped", bonus: 0.08 },
  { phrase: "appear", bonus: 0.06 },
];

const KIND_BASE: Record<LimitationKind, number> = {
  PREAMBLE: 0.35,
  TRANSITION: 0.3,
  ELEMENT: 0.7,
  WHEREIN: 0.95,
  CONCLUSION: 0.8,
};

const WHEREIN_RE = /^(wherein|and wherein|in which|whereby|provided that)\b/i;
const TRANSITION_RE = /^(comprising|comprises|comprising:|including at least|consisting of)\b/i;

function classify(segment: string): LimitationKind {
  const s = segment.trim();
  if (WHEREIN_RE.test(s)) return "WHEREIN";
  if (TRANSITION_RE.test(s)) return "TRANSITION";
  if (/^(a|an|the)\s+(method|system|apparatus|computer[- ]implemented method|device|network)\b/i.test(s)) {
    return "PREAMBLE";
  }
  return "ELEMENT";
}

function cuesIn(segment: string): string[] {
  const lower = segment.toLowerCase();
  return CUES.filter((c) => lower.includes(c.phrase)).map((c) => c.phrase);
}

function rawWeight(kind: LimitationKind, segment: string, cues: string[]): number {
  let raw = KIND_BASE[kind];
  for (const cue of cues) {
    const found = CUES.find((c) => c.phrase === cue);
    if (found) raw += found.bonus;
  }
  if (segment.trim().length < 40) raw -= 0.08;
  if (segment.trim().length > 180) raw += 0.05;
  return Math.max(0.12, Number(raw.toFixed(4)));
}

/**
 * Split claim text into atomic limitations.
 *
 * Grammar-driven, fully deterministic, and stable across runs so that the
 * coverage matrix columns never drift between the hunt, export and dossier
 * views.
 */
export function decomposeClaim(
  claimText: string,
  claimNumber = 1,
  independent = true,
): ParsedClaim {
  const text = claimText.replace(/\s+/g, " ").trim();
  if (!text) throw new Error("decomposeClaim: empty claim text");

  let preamble = "";
  let body = text;

  const colon = text.indexOf(":");
  const transitionMatch = text.match(/\b(comprising|comprises|consisting of)\b/i);
  let cut: number | undefined;
  if (colon >= 0 && colon < 320) {
    // Preamble runs through the transition word and its colon.
    cut = colon;
  } else if (transitionMatch && transitionMatch.index !== undefined) {
    cut = transitionMatch.index + transitionMatch[0].length;
  }
  if (cut !== undefined && cut > 0) {
    preamble = text.slice(0, cut + 1).trim();
    body = text.slice(cut + 1).trim();
  } else {
    // Dependent claim: "The method of claim 1, wherein ..." — the claim
    // reference is the preamble, everything after the comma is the limitation.
    const dependent = text.match(/^(.+?\bof claim \d+)\s*,\s*/i);
    if (dependent) {
      preamble = `${dependent[1].trim()},`;
      body = text.slice(dependent[0].length).trim();
    }
  }

  const segments: string[] = [];
  if (preamble) segments.push(preamble);

  const parts = body
    .split(/;\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    // "and wherein ..." / "and processing ..." stays attached to its own clause
    segments.push(part.replace(/\.$/, ""));
  }

  if (segments.length === 0) segments.push(text);

  const provisional: { text: string; kind: LimitationKind; cues: string[]; raw: number }[] =
    segments.map((segment, i) => {
      let kind = classify(segment);
      if (i === 0 && !preamble && kind === "ELEMENT") kind = "PREAMBLE";
      if (kind === "PREAMBLE" && i === 0 && /comprising/i.test(segment)) {
        // preamble + transition combined in one segment
        kind = "PREAMBLE";
      }
      const cues = cuesIn(segment);
      return { text: segment, kind, cues, raw: rawWeight(kind, segment, cues) };
    });

  // The final clause that carries "whereby / such that" reads as a conclusion.
  const last = provisional[provisional.length - 1];
  if (last && last.kind === "ELEMENT" && /\b(whereby|such that|thereby)\b/i.test(last.text)) {
    last.kind = "CONCLUSION";
    last.raw = rawWeight("CONCLUSION", last.text, last.cues);
  }

  const totalRaw = provisional.reduce((sum, p) => sum + p.raw, 0) || 1;

  const limitations: Limitation[] = provisional.map((p, i) => {
    const weight = Number((p.raw / totalRaw).toFixed(4));
    return {
      index: i,
      text: p.text,
      kind: p.kind,
      weight,
      weightRaw: p.raw,
      cues: p.cues,
      isPointOfNovelty: p.kind === "WHEREIN" || p.kind === "CONCLUSION" || weight >= 0.15,
    };
  });

  const noveltyIndex = Number(
    limitations
      .filter((l) => l.isPointOfNovelty)
      .reduce((s, l) => s + l.weight, 0)
      .toFixed(4),
  );

  return {
    number: claimNumber,
    independent,
    text,
    limitations,
    totalWeight: Number(limitations.reduce((s, l) => s + l.weight, 0).toFixed(4)),
    noveltyIndex,
  };
}

/** Human-readable limitation label used across matrix / export / dossier. */
export function limitationLabel(l: Limitation): string {
  return `L${l.index + 1}`;
}

export function weightBarWidth(l: Limitation, max = 1): number {
  return Math.min(100, Math.round((l.weight / max) * 100));
}
