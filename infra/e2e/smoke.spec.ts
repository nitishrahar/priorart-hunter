import { expect, test } from "@playwright/test";

/**
 * End-to-end smoke suite.
 *
 *   npm i -D @playwright/test && npx playwright install chromium
 *   npx playwright test infra/e2e --config infra/e2e/playwright.config.ts
 *
 * Asserts the invariants the platform promises: the ledger renders, the date
 * engine answers, the quote gate refuses exactly one quotation, the exact
 * optimiser stamps a 100% combination, and the export downloads.
 */

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PATENT = "US10397374B2";

test.describe.configure({ mode: "serial" });

test("PATROLL bounty radar renders the live ledger", async ({ page }) => {
  await page.goto(`${BASE}/`);
  await expect(page.getByRole("heading", { name: /PATROLL Bounty Radar/ })).toBeVisible();
  await expect(page.getByText("US 10,397,374")).toBeVisible();
  await expect(page.getByText(/\$2,000/).first()).toBeVisible();
  await expect(page.getByText("Every claim has a date")).toBeVisible();
});

test("intake terminal computes the statutory cutoffs", async ({ page }) => {
  await page.goto(`${BASE}/#intake`);
  await page.getByRole("button", { name: /run date engine/i }).click();
  await expect(page.getByText("Hard date gate")).toBeVisible();
  await expect(page.getByText("2004-03-23").first()).toBeVisible();
  await expect(page.getByText("2016-09-22").first()).toBeVisible();
});

test("date engine API reports the Pre-AIA regime", async ({ request }) => {
  const res = await request.post(`${BASE}/api/contests`, {
    data: { patentNumber: "US 10,397,374 B2" },
  });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  expect(body.found).toBe(true);
  expect(body.cutoffs.regime).toBe("PRE_AIA");
  expect(body.cutoffs.hardGateCutoff).toBe("2004-03-23");
});

test("hunt workbench decomposes claim 1 and renders the matrix", async ({ page }) => {
  await page.goto(`${BASE}/hunt/${PATENT}`);
  await expect(page.getByText("coverage matrix · click a cell to override")).toBeVisible();
  await expect(page.getByText("split verbatim viewer · source ⇄ quotation")).toBeVisible();
  await expect(page.getByRole("button", { name: /run §102\/§103 solver/i })).toBeVisible();
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(6); // eligible references only
});

test("quote gate verifies ten quotations and refuses one", async ({ page }) => {
  await page.goto(`${BASE}/hunt/${PATENT}`);
  await expect(page.getByText("checking…")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText(/VERIFIED 1\.000/)).toHaveCount(10);
  await expect(page.getByText(/MISMATCH 0\.\d+/)).toHaveCount(1);
  await expect(page.getByText(/below the 0\.96 gate/)).toBeVisible();
});

test("exact optimiser reports an incomplete §102 and a full §103", async ({ page }) => {
  await page.goto(`${BASE}/hunt/${PATENT}`);
  await page.getByRole("button", { name: /run §102\/§103 solver/i }).click();
  await expect(page.getByText("§103 · optimal combination")).toBeVisible();
  await expect(page.getByText(/USB-MSC-1\.0 \+ RFC-3720/)).toBeVisible();
  await expect(page.getByText(/Closes every binary limitation/)).toBeVisible();
  await expect(page.locator("svg[aria-label*='100% WEIGHTED']")).toBeVisible();
});

test("dedup register lists OWN_FAMILY and CITED_ON_FACE disqualifications", async ({ page }) => {
  await page.goto(`${BASE}/hunt/${PATENT}`);
  await expect(page.getByText("disqualification register · dedup gate")).toBeVisible();
  await expect(page.getByText(/OWN_FAMILY/)).toHaveCount(3);
  await expect(page.getByText(/CITED_ON_FACE/)).toHaveCount(2);
  await expect(page.getByText(/UNVERIFIED_DATE/).first()).toBeVisible();
});

test("time-machine builds CQL and sweeps the CDX API", async ({ page }) => {
  await page.goto(`${BASE}/time-machine/${PATENT}`);
  await expect(page.getByText("generated CQL")).toBeVisible();
  await expect(page.getByText(/記憶装置/).first()).toBeVisible();
  await page.getByRole("button", { name: /run cdx sweep/i }).click();
  await expect(page.getByText(/mode (LIVE|OFFLINE)/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/id_\//).first()).toBeVisible();
});

test("export downloads a real .docx claim chart", async ({ page, request }) => {
  await page.goto(`${BASE}/export/${PATENT}`);
  await expect(page.getByRole("button", { name: /copy dossier json/i })).toBeVisible();

  const docx = await request.get(`${BASE}/api/export/${PATENT}?format=docx`);
  expect(docx.ok()).toBeTruthy();
  expect(docx.headers()["content-type"]).toContain("wordprocessingml");
  const bytes = await docx.body();
  expect(bytes.length).toBeGreaterThan(4_000);
  // PK zip magic — a genuine Office Open XML package
  expect(bytes.subarray(0, 2).toString("ascii")).toBe("PK");

  const json = await (await request.get(`${BASE}/api/export/${PATENT}?format=json`)).json();
  expect(json.schema).toBe("pearl.claim-chart/v1");
  expect(json.entries).toHaveLength(6);
  expect(json.unresolved).toHaveLength(1);
  expect(json.audit.sha256).toMatch(/^[0-9a-f]{64}$/);
});

test("SEO dossier exposes the US PTAB and UPC Germany funnel", async ({ page, request }) => {
  await page.goto(`${BASE}/patent/${PATENT}`);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
  await expect(page.getByText(/USPTO PTAB/)).toBeVisible();
  await expect(page.getByText(/Unified Patent Court/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const dossier = await (await request.get(`${BASE}/api/dossier/${PATENT}`)).json();
  expect(dossier.regime).toBe("PRE_AIA");
  expect(dossier.jurisdictions.de.standard).toContain("Art. 54(2)");
});

test("health endpoint stays up and no endpoint dead-ends", async ({ request }) => {
  for (const path of ["/api/health", "/api/contests", `/api/hunt/${PATENT}`, "/api/config"]) {
    const res = await request.get(`${BASE}${path}`);
    expect(res.ok(), `${path} returned ${res.status()}`).toBeTruthy();
  }
  const wayback = await request.get(`${BASE}/api/wayback?url=usb.org/developers/*`);
  expect(wayback.ok()).toBeTruthy();
  const body = await wayback.json();
  expect(["live", "offline"]).toContain(body.mode);
  expect(body.rows.length).toBeGreaterThan(0);
});
