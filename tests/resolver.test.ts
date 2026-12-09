import { describe, expect, it } from "vitest";

import { normalizeQuery } from "@/components/TopNav";
import { getPatent } from "@/lib/store";

describe("top-level resolver input normalisation", () => {
  it("strips separators and kind codes", () => {
    expect(normalizeQuery("US 10,397,374 B2")).toBe("US10397374");
    expect(normalizeQuery("us10397374b2")).toBe("US10397374");
    expect(normalizeQuery("US10397374")).toBe("US10397374");
  });

  it("preserves published-application numbering", () => {
    expect(normalizeQuery("US 2004/0064722 A1")).toBe("US20040064722A1");
    expect(normalizeQuery("US20040064722")).toBe("US20040064722");
  });

  it("never returns a broken identifier", () => {
    expect(normalizeQuery("")).toBe("");
    expect(normalizeQuery("   ")).toBe("");
    expect(normalizeQuery("!!!")).toBe("");
  });
});

describe("patent resolution by id or number", () => {
  it("resolves the canonical id", async () => {
    const patent = await getPatent("US10397374B2");
    expect(patent?.pubNumber).toBe("US 10,397,374 B2");
    expect(patent?.earliestPriorityDate).toBe("2004-03-23");
  });

  it("resolves the display number without a kind code", async () => {
    const patent = await getPatent("US 10,397,374");
    expect(patent?.pubNumber).toBe("US 10,397,374 B2");
  });

  it("resolves the normalised form produced by the top-level search", async () => {
    const patent = await getPatent(normalizeQuery("US 10,397,374 B2"));
    expect(patent?.id).toBe("US10397374B2");
  });

  it("resolves case-insensitively", async () => {
    expect((await getPatent("us10397374b2"))?.id).toBe("US10397374B2");
  });

  it("returns null rather than guessing for an unknown number", async () => {
    expect(await getPatent("US999999999")).toBeNull();
    expect(await getPatent("")).toBeNull();
    expect(await getPatent("   ")).toBeNull();
  });

  it("keeps the real priority chain and litigation record intact", async () => {
    const patent = await getPatent("US10397374B2");
    expect(patent?.assignee).toBe("IOENGINE, LLC");
    expect(patent?.inventor).toBe("Scott McNulty");
    expect(patent?.usActualFilingDate).toBe("2017-09-22");
    expect(patent?.litigation.length).toBeGreaterThan(0);
    expect(patent?.family.length).toBeGreaterThan(10);
  });
});
