import { NextResponse } from "next/server";

import { authorizeWatch, unauthorized } from "@/lib/auth";
import { evaluateWatch } from "@/lib/watch";
import { sendTelegram } from "@/lib/notify";
import { ensureSeeded, listContests, listSearches, recordSearchRun } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RunBody {
  id?: string;
  /** Force a notification even when nothing is new (used by the timer). */
  force?: boolean;
}

/**
 * Evaluate watches against the radar.
 *
 *   POST /api/searches/run          → run every ACTIVE watch
 *   POST /api/searches/run {id}     → run one
 *
 * Each watch reports the delta since its previous run; with no bot token the
 * message body is returned as a preview instead of being sent.
 */
export async function POST(req: Request) {
  const auth = authorizeWatch(req);
  if (!auth.ok) return unauthorized(auth.error ?? "unauthorized");

  await ensureSeeded();
  let body: RunBody = {};
  try {
    body = (await req.json()) as RunBody;
  } catch {
    body = {};
  }

  const [contests, all] = await Promise.all([listContests(), listSearches()]);
  const targets = body.id ? all.filter((s) => s.id === body.id) : all;

  if (targets.length === 0) {
    return NextResponse.json(
      { error: body.id ? "search not found" : "no saved searches", results: [] },
      { status: body.id ? 404 : 200 },
    );
  }

  const results = [];
  for (const search of targets) {
    const evaluation = evaluateWatch(search, contests, search.lastMatchIds);

    let notified = false;
    let notifyError: string | null = null;
    let preview: string | null = null;

    if (evaluation.shouldNotify || body.force) {
      const sent = await sendTelegram({ text: evaluation.message, parseMode: "HTML" });
      notified = sent.sent;
      notifyError = sent.error;
      preview = sent.message;
    }

    await recordSearchRun(search.id, evaluation.matches.length, evaluation.matches.map((m) => m.contestId));

    results.push({
      ...evaluation,
      notified,
      notifyError,
      preview,
    });
  }

  return NextResponse.json({
    ranAt: new Date().toISOString(),
    contestCount: contests.length,
    notifier: {
      provider: process.env.TELEGRAM_BOT_TOKEN ? "telegram" : "none",
      mode: process.env.TELEGRAM_BOT_TOKEN ? "live" : "offline",
    },
    results,
    generatedAt: new Date().toISOString(),
  });
}
