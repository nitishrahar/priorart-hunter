import { describe, expect, it } from "vitest";

import {
  addDays,
  addYears,
  AIA_TRANSITION_DATE,
  computeCutoffs,
  determineRegime,
  diffDays,
  disqualify,
  gateCandidate,
  isIsoDate,
  normalizeDocId,
} from "@/lib/law";

const PRE_AIA = {
  earliestPriorityDate: "2004-03-23",
  usActualFilingDate: "2017-09-22",
  effectiveFilingDate: "2004-03-23",
  publicationDate: "2019-08-27",
};

describe("regime determination", () => {
  it("assigns Pre-AIA when the effective filing date precedes the transition", () => {
    expect(determineRegime("2004-03-23")).toBe("PRE_AIA");
    expect(determineRegime("2013-03-15")).toBe("PRE_AIA");
  });

  it("assigns AIA on and after 2013-03-16", () => {
    expect(determineRegime(AIA_TRANSITION_DATE)).toBe("AIA");
    expect(determineRegime("2020-01-01")).toBe("AIA");
  });

  it("rejects malformed dates instead of guessing", () => {
    expect(() => determineRegime("03/23/2004")).toThrow();
    expect(isIsoDate("2004-02-30")).toBe(false);
    expect(isIsoDate("2004-02-29")).toBe(true);
  });
});

describe("date arithmetic", () => {
  it("subtracts a year and clamps 29 February", () => {
    expect(addYears("2017-09-22", -1)).toBe("2016-09-22");
    expect(addYears("2016-02-29", -1)).toBe("2015-02-28");
    expect(addYears("2016-03-01", -1)).toBe("2015-03-01");
  });

  it("adds days across month boundaries", () => {
    expect(addDays("2004-03-23", 1)).toBe("2004-03-24");
    expect(addDays("2004-03-31", 1)).toBe("2004-04-01");
  });

  it("measures the margin between a reference and the cutoff", () => {
    expect(diffDays("1999-09-15", "2004-03-23")).toBeGreaterThan(1600);
    expect(diffDays("2004-03-23", "2004-03-23")).toBe(0);
  });
});

describe("pre-AIA cutoffs", () => {
  const report = computeCutoffs(PRE_AIA);

  it("engages the Pre-AIA regime", () => {
    expect(report.regime).toBe("PRE_AIA");
  });

  it("orders the priority cutoff ahead of the one-year statutory bar", () => {
    expect(report.bars.map((b) => b.id)).toEqual(["102ae", "102b"]);
    expect(report.bars[0].cutoff).toBe("2004-03-23");
    expect(report.bars[1].cutoff).toBe("2016-09-22");
    expect(report.bars[1].statutoryBar).toBe(true);
  });

  it("sets the hard gate to the earliest priority date", () => {
    expect(report.hardGateCutoff).toBe("2004-03-23");
    expect(report.hardGateBarId).toBe("102ae");
  });

  it("reports the date before which the owner cannot swear behind art", () => {
    expect(report.swBehindImpossibleBefore).toBe("2016-09-22");
  });

  it("computes the §102(b) bar from the US actual filing date", () => {
    expect(report.bars.find((b) => b.id === "102b")?.basis).toContain("US actual filing date");
  });
});

describe("AIA cutoffs", () => {
  const report = computeCutoffs({
    earliestPriorityDate: "2014-06-01",
    usActualFilingDate: "2015-06-01",
    effectiveFilingDate: "2015-06-01",
    publicationDate: "2016-01-01",
  });

  it("engages §102(a)(1) and §102(a)(2) with no one-year bar", () => {
    expect(report.regime).toBe("AIA");
    expect(report.bars.map((b) => b.id)).toEqual(["102a1", "102a2"]);
    expect(report.hardGateCutoff).toBe("2014-06-01");
    expect(report.swBehindImpossibleBefore).toBeNull();
  });
});

describe("EPC / UPC cutoffs", () => {
  const report = computeCutoffs(PRE_AIA, "EPC_UPC");

  it("applies absolute novelty under Art. 54(2) and internal art under 54(3)", () => {
    expect(report.regime).toBe("EPC_UPC");
    expect(report.bars.map((b) => b.id)).toEqual(["epc54_2", "epc54_3"]);
    expect(report.hardGateCutoff).toBe("2004-03-23");
  });
});

describe("hard date gate", () => {
  const report = computeCutoffs(PRE_AIA);

  it("passes art published before the priority date and names the bar", () => {
    const r = gateCandidate("1999-09-15", report);
    expect(r.verdict).toBe("PASS");
    expect(r.satisfiedBarId).toBe("102ae");
    expect(r.marginDays).toBeGreaterThan(0);
  });

  it("passes later art under the §102(b) statutory bar", () => {
    const r = gateCandidate("2010-01-01", report);
    expect(r.verdict).toBe("PASS");
    expect(r.satisfiedBarId).toBe("102b");
  });

  it("hard-rejects art published on or after the controlling cutoff", () => {
    const r = gateCandidate("2018-04-12", report);
    expect(r.verdict).toBe("REJECTED_AFTER_CUTOFF");
    expect(r.satisfiedBarId).toBeNull();
    expect(r.reason).toContain("2016-09-22");
  });

  it("quarantines anything without a verifiable date", () => {
    expect(gateCandidate(null, report).verdict).toBe("UNVERIFIED_DATE");
    expect(gateCandidate(undefined, report).verdict).toBe("UNVERIFIED_DATE");
    expect(gateCandidate("not-a-date", report).verdict).toBe("UNVERIFIED_DATE");
    const undated = gateCandidate(null, report, { archivalEvidence: false });
    expect(undated.reason).toContain("No verifiable archival date");
  });
});

describe("document id normalisation", () => {
  it("strips kind codes and leading zeros", () => {
    expect(normalizeDocId("US 06/285,999 B1")).toBe("US6285999");
    expect(normalizeDocId("US06285999")).toBe("US6285999");
    expect(normalizeDocId("US8539047B2")).toBe("US8539047");
  });

  it("preserves published-application serial structure", () => {
    expect(normalizeDocId("US2004/0064722 A1")).toBe("US20040064722");
    expect(normalizeDocId("us 20040064722")).toBe("US20040064722");
    expect(normalizeDocId("WO2005094475A2")).toBe("WO2005094475");
  });

  it("handles foreign numbering without kind drift", () => {
    expect(normalizeDocId("KR 10-2001-0084950")).toBe("KR1020010084950");
    expect(normalizeDocId("JPH05235744A")).toBe("JPH05235744");
    expect(normalizeDocId("CN1592290A")).toBe("CN1592290");
  });

  it("is idempotent", () => {
    const once = normalizeDocId("US 06/285,999 B1");
    expect(normalizeDocId(once)).toBe(once);
  });
});

describe("deduplication / family disqualification", () => {
  const family = ["US7861006B2", "US8539047B2", "WO2005094475A2"];
  const cited = ["US 6,285,999 B1", "RFC3720"];

  it("disqualifies own family members first", () => {
    const v = disqualify("US7861006B2", cited, family);
    expect(v.disqualified).toBe(true);
    expect(v.reason).toContain("OWN_FAMILY");
    expect(v.matchedRef).toBe("US7861006B2");
  });

  it("matches cited references across kind-code and formatting drift", () => {
    const v = disqualify("US06285999", cited, family);
    expect(v.disqualified).toBe(true);
    expect(v.reason).toContain("CITED_ON_FACE");
  });

  it("leaves genuinely new art alone", () => {
    const v = disqualify("RFC3720", [], []);
    expect(v.disqualified).toBe(false);
    expect(v.reason).toBeNull();
    expect(disqualify("JP2004178427", cited, family).disqualified).toBe(false);
  });

  it("rejects an empty identifier rather than passing it through", () => {
    expect(disqualify("", [], []).disqualified).toBe(true);
  });
});
