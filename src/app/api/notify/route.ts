import { NextResponse } from "next/server";

import { authorizeWatch, unauthorized } from "@/lib/auth";
import { buildContestAlert, planAlerts, sendTelegram } from "@/lib/notify";
import { ensureSeeded, listContests } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Preview the next PATROLL alerts without posting anything. */
export async function GET() {
  await ensureSeeded();
  const contests = await listContests();
  const alerts = planAlerts(contests);

  return NextResponse.json({
    alerts: alerts.map((a) => ({
      kind: a.kind,
      patentNumber: a.contest.patentNumber,
      daysLeft: a.daysLeft,
      bountyUsd: a.contest.bountyUsd,
      expiresOn: a.contest.expiresOn,
      text: buildContestAlert(a),
    })),
    notifier: {
      provider: process.env.TELEGRAM_BOT_TOKEN ? "telegram" : "none",
      mode: process.env.TELEGRAM_BOT_TOKEN ? "live" : "offline",
      chatConfigured: Boolean(process.env.TELEGRAM_CHAT_ID),
    },
    generatedAt: new Date().toISOString(),
  });
}

/**
 * Post the pending alerts. With no bot token configured this still returns
 * the exact message bodies, so the systemd timer can log them to the journal.
 */
export async function POST(req: Request) {
  const auth = authorizeWatch(req);
  if (!auth.ok) return unauthorized(auth.error ?? "unauthorized");

  await ensureSeeded();
  let body: { kind?: string; patentNumber?: string } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    body = {};
  }

  const contests = await listContests();
  const alerts = planAlerts(contests);
  const target = body.patentNumber ?? "";
  const kind = body.kind ?? "";
  const selected = target
    ? alerts.filter(
        (a) => a.contest.patentNumber.replace(/\s/g, "") === target.replace(/\s/g, ""),
      )
    : kind
      ? alerts.filter((a) => a.kind === kind)
      : alerts.slice(0, 1);

  if (selected.length === 0) {
    return NextResponse.json(
      { error: "No pending alert matches that selection", available: alerts.map((a) => a.kind) },
      { status: 404 },
    );
  }

  const results = [];
  for (const alert of selected) {
    const text = buildContestAlert(alert);
    // eslint-disable-next-line no-await-in-loop -- sequential delivery keeps order stable
    results.push(await sendTelegram({ text, parseMode: "HTML" }));
  }

  return NextResponse.json({
    requested: selected.length,
    results,
    generatedAt: new Date().toISOString(),
  });
}
