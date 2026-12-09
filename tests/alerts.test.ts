import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  deleteAlert,
  listSavedAlerts,
  saveAlert,
  setAlertStatus,
} from "@/lib/store";

const BASE = {
  contestId: "patroll-10397374",
  patentNumber: "US 10,397,374",
  kind: "CLOSING",
  title: "Apparatus, method and system for a tunneling client access point",
  owner: "IOENGINE, LLC",
  bountyUsd: 2000,
  expiresOn: "2026-11-21",
  daysLeft: 20,
  message: "<b>PATROLL CONTEST CLOSING</b>",
};

/** Sequential so the two specs never fight over the same rows. */
let seq = 0;

beforeEach(() => {
  seq += 1;
});

afterEach(async () => {
  const saved = await listSavedAlerts();
  for (const alert of saved.filter((a) => a.contestId === BASE.contestId)) {
    await deleteAlert(alert.id);
  }
});

describe("saved-alert workspace", () => {
  it("persists an alert and reads it back with every field", async () => {
    const saved = await saveAlert({ ...BASE, message: `${BASE.message} #${seq}` });
    expect(saved.id).toMatch(/^alert-/);
    expect(saved.status).toBe("SAVED");
    expect(saved.bountyUsd).toBe(2000);
    expect(saved.daysLeft).toBe(20);

    const list = await listSavedAlerts();
    const found = list.find((a) => a.id === saved.id);
    expect(found).toBeDefined();
    expect(found?.patentNumber).toBe("US 10,397,374");
    expect(found?.message).toContain("PATROLL CONTEST CLOSING");
  });

  it("moves an alert through SAVED → SENT → DISMISSED", async () => {
    const saved = await saveAlert({ ...BASE, message: `${BASE.message} #${seq}` });

    const sent = await setAlertStatus(saved.id, "SENT");
    expect(sent?.status).toBe("SENT");

    const dismissed = await setAlertStatus(sent?.id ?? saved.id, "DISMISSED");
    expect(dismissed?.status).toBe("DISMISSED");

    const list = await listSavedAlerts();
    expect(list.find((a) => a.id === saved.id)?.status).toBe("DISMISSED");
  });

  it("rejects an unknown status rather than inventing one", async () => {
    const saved = await saveAlert({ ...BASE, message: `${BASE.message} #${seq}` });
    const result = await setAlertStatus(saved.id, "MAYBE");
    expect(result).toBeNull();
  });

  it("reports a missing alert as null instead of throwing", async () => {
    expect(await setAlertStatus("alert-does-not-exist", "SENT")).toBeNull();
  });

  it("deletes an alert", async () => {
    const saved = await saveAlert({ ...BASE, message: `${BASE.message} #${seq}` });
    expect(await deleteAlert(saved.id)).toBe(true);
    const list = await listSavedAlerts();
    expect(list.find((a) => a.id === saved.id)).toBeUndefined();
  });

  it("keeps the newest alert first", async () => {
    const first = await saveAlert({ ...BASE, message: `${BASE.message} #a${seq}` });
    const second = await saveAlert({ ...BASE, message: `${BASE.message} #b${seq}` });
    const list = await listSavedAlerts();
    const iFirst = list.findIndex((a) => a.id === first.id);
    const iSecond = list.findIndex((a) => a.id === second.id);
    expect(iSecond).toBeLessThan(iFirst);
    await deleteAlert(first.id);
    await deleteAlert(second.id);
  });
});
