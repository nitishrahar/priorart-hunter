import { describe, expect, it } from "vitest";

import { chartDiff, type DiffLimitation, type DiffSide } from "@/lib/chartdiff";

const LIMITATIONS: DiffLimitation[] = [
  { index: 0, text: "providing memory for access by the terminal", weight: 0.25 },
  { index: 1, text: "executing processing instructions on the terminal", weight: 0.25 },
  { index: 2, text: "communicating through a conduit", weight: 0.25 },
  { index: 3, text: "wherein the device is tunneled through the terminal", weight: 0.25 },
];

const side = (over: Partial<DiffSide>): DiffSide => ({
  refId: "ref",
  shortTitle: "REF",
  docId: "US0000001B2",
  citation: "001 Patent at Col. 1, Ln. 1-4",
  pubDate: "2002-01-01",
  kind: "US_PATENT",
  statutoryBar: false,
  nonEnglish: false,
  npl: false,
  cells: [],
  ...over,
});

const cells = (...pairs: [number, number][]): DiffSide["cells"] =>
  pairs.map(([limitationIndex, score]) => ({ limitationIndex, score }));

describe("row classification", () => {
  const diff = chartDiff(
    side({ refId: "a", shortTitle: "Alpha", cells: cells([0, 0.9], [1, 0.85], [2, 0.8]) }),
    side({ refId: "b", shortTitle: "Beta", cells: cells([2, 0.9], [3, 0.88]) }),
    LIMITATIONS,
  );

  it("labels each limitation BOTH, LEFT_ONLY, RIGHT_ONLY or NEITHER", () => {
    expect(diff.rows.map((r) => r.verdict)).toEqual([
      "LEFT_ONLY",
      "LEFT_ONLY",
      "BOTH",
      "RIGHT_ONLY",
    ]);
  });

  it("partitions the limitation set exactly once", () => {
    const all = [...diff.shared, ...diff.onlyLeft, ...diff.onlyRight, ...diff.gaps].sort();
    expect(all).toEqual([0, 1, 2, 3]);
    expect(diff.shared).toEqual([2]);
    expect(diff.onlyLeft).toEqual([0, 1]);
    expect(diff.onlyRight).toEqual([3]);
    expect(diff.gaps).toEqual([]);
  });

  it("carries the weight and text of every limitation", () => {
    expect(diff.rows).toHaveLength(4);
    for (const row of diff.rows) {
      expect(row.weight).toBe(0.25);
      expect(row.text.length).toBeGreaterThan(10);
      expect(row.label).toBe(`L${row.limitationIndex + 1}`);
    }
  });

  it("marks exclusive ownership for the complementary case", () => {
    expect(diff.rows.find((r) => r.limitationIndex === 0)?.exclusiveTo).toBe("LEFT");
    expect(diff.rows.find((r) => r.limitationIndex === 3)?.exclusiveTo).toBe("RIGHT");
    expect(diff.rows.find((r) => r.limitationIndex === 2)?.exclusiveTo).toBe("SHARED");
  });
});

describe("verdicts", () => {
  it("calls a pair COMPLEMENTARY when neither alone closes claim 1 but the pair does", () => {
    const diff = chartDiff(
      side({ shortTitle: "Alpha", cells: cells([0, 0.9], [1, 0.85]) }),
      side({ shortTitle: "Beta", cells: cells([2, 0.9], [3, 0.88]) }),
      LIMITATIONS,
    );
    expect(diff.verdict).toBe("COMPLEMENTARY");
    expect(diff.substitutes).toBe(true);
    expect(diff.unionCompletes).toBe(true);
    expect(diff.unionCoverage).toBeCloseTo(1, 4);
    expect(diff.gaps).toEqual([]);
    expect(diff.rationale).toContain("Neither reference anticipates alone");
    expect(diff.rationale).toContain("Chart both; do not treat them as alternatives");
  });

  it("calls a complete reference LEFT_SUPERIOR over an incomplete one", () => {
    const diff = chartDiff(
      side({ shortTitle: "Alpha", cells: cells([0, 0.9], [1, 0.9], [2, 0.9], [3, 0.9]) }),
      side({ shortTitle: "Beta", cells: cells([2, 0.95]) }),
      LIMITATIONS,
    );
    expect(diff.verdict).toBe("LEFT_SUPERIOR");
    expect(diff.left.openLimitations).toEqual([]);
    expect(diff.right.openLimitations).toEqual([0, 1, 3]);
    expect(diff.rationale).toContain("closes all 4 limitations");
  });

  it("calls the mirror case RIGHT_SUPERIOR", () => {
    const diff = chartDiff(
      side({ shortTitle: "Alpha", cells: cells([2, 0.95]) }),
      side({ shortTitle: "Beta", cells: cells([0, 0.9], [1, 0.9], [2, 0.9], [3, 0.9]) }),
      LIMITATIONS,
    );
    expect(diff.verdict).toBe("RIGHT_SUPERIOR");
    expect(diff.delta.taught).toBeLessThan(0);
    expect(diff.delta.weightedCoverage).toBeLessThan(0);
  });

  it("calls identical coverage EQUIVALENT", () => {
    const same = cells([0, 0.9], [1, 0.85], [2, 0.8]);
    const diff = chartDiff(
      side({ shortTitle: "Alpha", cells: same }),
      side({ shortTitle: "Beta", cells: same }),
      LIMITATIONS,
    );
    expect(diff.verdict).toBe("EQUIVALENT");
    expect(diff.delta.weightedCoverage).toBeCloseTo(0, 6);
    expect(diff.rationale).toContain("Choose on citation quality");
  });

  it("calls two empty references INSUFFICIENT", () => {
    const diff = chartDiff(side({ shortTitle: "Alpha" }), side({ shortTitle: "Beta" }), LIMITATIONS);
    expect(diff.verdict).toBe("INSUFFICIENT");
    expect(diff.left.taught).toBe(0);
    expect(diff.gaps).toEqual([0, 1, 2, 3]);
    expect(diff.unionCompletes).toBe(false);
    expect(diff.rationale).toContain("unusable for claim 1");
  });

  it("reports remaining gaps when even the union falls short", () => {
    const diff = chartDiff(
      side({ shortTitle: "Alpha", cells: cells([0, 0.9]) }),
      side({ shortTitle: "Beta", cells: cells([1, 0.9]) }),
      LIMITATIONS,
    );
    expect(diff.unionCompletes).toBe(false);
    expect(diff.gaps).toEqual([2, 3]);
    expect(diff.rationale).toContain("L3, L4");
  });
});

describe("coverage arithmetic", () => {
  const diff = chartDiff(
    side({ shortTitle: "Alpha", cells: cells([0, 0.9], [1, 0.85]) }),
    side({ shortTitle: "Beta", cells: cells([2, 0.9], [3, 0.88]) }),
    LIMITATIONS,
  );

  it("sums each side's weighted coverage independently", () => {
    expect(diff.left.weightedCoverage).toBeCloseTo(0.5, 4);
    expect(diff.right.weightedCoverage).toBeCloseTo(0.5, 4);
    expect(diff.unionCoverage).toBeCloseTo(1, 4);
  });

  it("treats a score below τ as not taught", () => {
    const below = chartDiff(
      side({ shortTitle: "Alpha", cells: cells([0, 0.719], [1, 0.72]) }),
      side({ shortTitle: "Beta", cells: [] }),
      LIMITATIONS,
    );
    expect(below.left.taught).toBe(1); // exactly at τ counts, 0.719 does not
    expect(below.onlyLeft).toEqual([1]);
    expect(below.rows[0].verdict).toBe("NEITHER");
  });

  it("computes the delta as left minus right", () => {
    const asymmetric = chartDiff(
      side({ shortTitle: "Alpha", cells: cells([0, 0.9], [1, 0.9], [2, 0.9]) }),
      side({ shortTitle: "Beta", cells: cells([0, 0.9]) }),
      LIMITATIONS,
    );
    expect(asymmetric.delta.weightedCoverage).toBeCloseTo(0.5, 4);
    expect(asymmetric.delta.taught).toBe(2);
  });
});

describe("bonus consistency with the optimiser", () => {
  const coverage = cells([0, 0.9], [1, 0.9], [2, 0.9], [3, 0.9]);

  it("credits a statutory-bar reference over an otherwise identical one", () => {
    const barred = chartDiff(
      side({ shortTitle: "Barred", statutoryBar: true, cells: coverage }),
      side({ shortTitle: "Plain", cells: coverage }),
      LIMITATIONS,
    );
    expect(barred.left.bonus).toBeCloseTo(0.05, 4);
    expect(barred.right.bonus).toBe(0);
    expect(barred.delta.bonus).toBeCloseTo(0.05, 4);
    expect(barred.verdict).toBe("EQUIVALENT"); // coverage identical, bonus reported separately
  });

  it("adds the non-English and NPL bonuses", () => {
    const foreign = chartDiff(
      side({ shortTitle: "JP", nonEnglish: true, npl: true, cells: coverage }),
      side({ shortTitle: "Plain", cells: coverage }),
      LIMITATIONS,
    );
    expect(foreign.left.bonus).toBeCloseTo(0.06, 4);
  });
});

describe("determinism", () => {
  it("produces byte-identical output for identical input", () => {
    const a = side({ refId: "a", shortTitle: "Alpha", cells: cells([0, 0.9], [2, 0.8]) });
    const b = side({ refId: "b", shortTitle: "Beta", cells: cells([1, 0.9], [3, 0.88]) });
    expect(JSON.stringify(chartDiff(a, b, LIMITATIONS))).toBe(
      JSON.stringify(chartDiff(a, b, LIMITATIONS)),
    );
  });
});
