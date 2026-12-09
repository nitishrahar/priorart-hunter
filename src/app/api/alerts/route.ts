import { NextResponse } from "next/server";

import { buildContestAlert, planAlerts } from "@/lib/notify";
import { deleteAlert, ensureSeeded, listSavedAlerts, listContests, saveAlert, setAlertStatus } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Saved-alert workspace — durable, unlike the notifier preview.
 *
 *   GET    /api/alerts                 → saved alerts + the pending plan
 *   POST   /api/alerts                 → save an alert from the pending plan
 *   PATCH  /api/alerts  {id, status}   → SAVED | DISMISSED | SENT
 *   DELETE /api/alerts?id=…            → remove
 */
export async function GET() {
  await ensureSeeded();
  const [saved, contests] = await Promise.all([listSavedAlerts(), listContests()]);
  const pending = planAlerts(contests).map((a) => ({
    kind: a.kind,
    contestId: a.contest.id,
    patentNumber: a.contest.patentNumber,
    daysLeft: a.daysLeft,
    bountyUsd: a.contest.bountyUsd,
    expiresOn: a.contest.expiresOn,
    message: buildContestAlert(a),
  }));

  return NextResponse.json({
    saved,
    pending,
    notifier: {
      provider: process.env.TELEGRAM_BOT_TOKEN ? "telegram" : "none",
      mode: process.env.TELEGRAM_BOT_TOKEN ? "live" : "offline",
    },
    generatedAt: new Date().toISOString(),
  });
}

interface SaveBody {
  contestId?: string;
  patentNumber?: string;
  kind?: string;
  title?: string;
  owner?: string;
  bountyUsd?: number;
  expiresOn?: string;
  daysLeft?: number;
  message?: string;
  status?: string;
}

export async function POST(req: Request) {
  await ensureSeeded();
  let body: SaveBody = {};
  try {
    body = (await req.json()) as SaveBody;
  } catch {
    body = {};
  }

  if (!body.contestId || !body.patentNumber) {
    return NextResponse.json(
      { error: "contestId and patentNumber are required" },
      { status: 400 },
    );
  }

  const saved = await saveAlert({
    contestId: body.contestId,
    patentNumber: body.patentNumber,
    kind: body.kind ?? "CLOSING",
    title: body.title ?? "",
    owner: body.owner ?? "",
    bountyUsd: body.bountyUsd ?? 0,
    expiresOn: body.expiresOn ?? new Date().toISOString().slice(0, 10),
    daysLeft: body.daysLeft ?? 0,
    message: body.message ?? "",
    status: body.status,
  });

  return NextResponse.json({ saved }, { status: 201 });
}

interface PatchBody {
  id?: string;
  status?: string;
}

export async function PATCH(req: Request) {
  await ensureSeeded();
  let body: PatchBody = {};
  try {
    body = (await req.json()) as PatchBody;
  } catch {
    body = {};
  }

  if (!body.id || !body.status) {
    return NextResponse.json({ error: "id and status are required" }, { status: 400 });
  }
  if (!["SAVED", "DISMISSED", "SENT"].includes(body.status)) {
    return NextResponse.json(
      { error: "status must be SAVED, DISMISSED or SENT" },
      { status: 400 },
    );
  }

  const updated = await setAlertStatus(body.id, body.status);
  if (!updated) return NextResponse.json({ error: "alert not found" }, { status: 404 });
  return NextResponse.json({ saved: updated });
}

export async function DELETE(req: Request) {
  await ensureSeeded();
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id query parameter is required" }, { status: 400 });

  const removed = await deleteAlert(id);
  return NextResponse.json({ removed, id });
}
