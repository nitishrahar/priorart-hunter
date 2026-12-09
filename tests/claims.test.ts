import { describe, expect, it } from "vitest";

import { decomposeClaim, limitationLabel, weightBarWidth } from "@/lib/claims";
import { SEED_PATENT } from "@/lib/seed";

const CLAIM1 = SEED_PATENT.claims[0].text;

describe("claim decomposition", () => {
  const parsed = decomposeClaim(CLAIM1, 1, true);

  it("produces seven atomic limitations for claim 1", () => {
    expect(parsed.limitations).toHaveLength(7);
    expect(parsed.number).toBe(1);
    expect(parsed.independent).toBe(true);
  });

  it("labels the preamble and both wherein clauses", () => {
    expect(parsed.limitations[0].kind).toBe("PREAMBLE");
    expect(parsed.limitations.filter((l) => l.kind === "WHEREIN")).toHaveLength(2);
    expect(parsed.limitations[5].kind).toBe("WHEREIN");
    expect(parsed.limitations[6].kind).toBe("WHEREIN");
  });

  it("produces contiguous indices", () => {
    expect(parsed.limitations.map((l) => l.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("normalises weights to a probability vector", () => {
    const sum = parsed.limitations.reduce((s, l) => s + l.weight, 0);
    expect(sum).toBeCloseTo(1, 2);
    for (const l of parsed.limitations) expect(l.weight).toBeGreaterThan(0);
  });

  it("weights the wherein clauses above the preamble", () => {
    const preamble = parsed.limitations[0];
    const tunneling = parsed.limitations[5];
    expect(tunneling.weight).toBeGreaterThan(preamble.weight * 3);
    expect(preamble.isPointOfNovelty).toBe(false);
    expect(tunneling.isPointOfNovelty).toBe(true);
  });

  it("captures drafting cues", () => {
    expect(parsed.limitations[6].cues).toContain("without requiring");
    expect(parsed.limitations[5].cues).toContain("tunnel");
  });

  it("reports a novelty index concentrated in the point-of-novelty clauses", () => {
    expect(parsed.noveltyIndex).toBeGreaterThan(0.35);
    expect(parsed.noveltyIndex).toBeLessThan(1);
  });

  it("is deterministic across runs", () => {
    const again = decomposeClaim(CLAIM1, 1, true);
    expect(again.limitations.map((l) => l.weight)).toEqual(
      parsed.limitations.map((l) => l.weight),
    );
  });

  it("handles a dependent claim with a single element", () => {
    const dependent = decomposeClaim(SEED_PATENT.claims[1].text, 2, false);
    expect(dependent.independent).toBe(false);
    expect(dependent.limitations.length).toBeGreaterThanOrEqual(2);
    expect(dependent.limitations.reduce((s, l) => s + l.weight, 0)).toBeCloseTo(1, 2);
  });

  it("rejects empty claim text", () => {
    expect(() => decomposeClaim("")).toThrow();
  });

  it("exposes label and bar helpers for the matrix", () => {
    expect(limitationLabel(parsed.limitations[0])).toBe("L1");
    expect(weightBarWidth(parsed.limitations[0], 1)).toBeGreaterThan(0);
    expect(weightBarWidth(parsed.limitations[0], 1)).toBeLessThanOrEqual(100);
  });
});
