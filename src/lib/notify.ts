/**
 * notify.ts — self-hosted Telegram notifier for the PATROLL watcher.
 *
 * No SaaS dependency: the bot token and chat id are your own, read from the
 * environment on the server only. With no token configured the notifier
 * returns the exact message it *would* post, so the UI and the systemd timer
 * still have something truthful to render.
 */

import type { SeedContest } from "./seed";

export interface NotifyInput {
  text: string;
  parseMode?: "HTML" | "MarkdownV2" | "None";
  timeoutMs?: number;
}

export interface NotifyResult {
  provider: "telegram" | "none";
  mode: "live" | "offline";
  sent: boolean;
  message: string;
  error: string | null;
  chatId: string | null;
}

export interface ContestAlert {
  kind: "NEW" | "CLOSING" | "AWARDED" | "UPDATE";
  contest: SeedContest;
  daysLeft: number;
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function daysUntil(iso: string, now = new Date()): number {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86_400_000);
}

/** Deterministic alert text — identical on every run, safe to snapshot-diff. */
export function buildContestAlert(alert: ContestAlert): string {
  const { contest, kind, daysLeft } = alert;
  const headline =
    kind === "AWARDED"
      ? "PATROLL AWARD RECORDED"
      : kind === "NEW"
        ? "NEW PATROLL CONTEST"
        : kind === "CLOSING"
          ? "PATROLL CONTEST CLOSING"
          : "PATROLL CONTEST UPDATE";

  const lines = [
    `<b>${headline}</b>`,
    `<code>${escapeHtml(contest.patentNumber)}</code> — ${escapeHtml(contest.title)}`,
    `Owner: ${escapeHtml(contest.owner)}`,
    `Bounty: $${contest.bountyUsd.toLocaleString("en-US")} · Status: ${contest.status}`,
    kind === "AWARDED"
      ? `Awarded · ${contest.pearlNotes}`
      : daysLeft >= 0
        ? `Expires ${contest.expiresOn} · T−${daysLeft}d`
        : `Expired ${contest.expiresOn} · ${Math.abs(daysLeft)}d ago`,
    `Domain: ${escapeHtml(contest.domain)} · CPC ${escapeHtml(contest.cpc)}`,
    contest.sourceUrl,
  ];
  return lines.join("\n");
}

/** Compose every alert a radar poll would emit, in a stable order. */
export function planAlerts(
  contests: SeedContest[],
  now = new Date(),
): ContestAlert[] {
  const alerts: ContestAlert[] = [];
  for (const contest of [...contests].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))) {
    const daysLeft = daysUntil(contest.expiresOn, now);
    if (contest.status === "AWARDED") {
      alerts.push({ kind: "AWARDED", contest, daysLeft });
      continue;
    }
    // Urgent while it is still open, and kept visible for a 14-day grace window
    // after expiry — a contest that just closed is exactly what a researcher
    // wants to know they missed.
    if (daysLeft <= 30 && daysLeft >= -14) {
      alerts.push({ kind: "CLOSING", contest, daysLeft });
    }
  }
  return alerts;
}

export async function sendTelegram(input: NotifyInput): Promise<NotifyResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim() ?? null;

  if (!token || !chatId) {
    return {
      provider: "none",
      mode: "offline",
      sent: false,
      message: input.text,
      error: "TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not configured — preview only.",
      chatId: null,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 6000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: input.text,
        ...(input.parseMode && input.parseMode !== "None"
          ? { parse_mode: input.parseMode }
          : {}),
        disable_web_page_preview: false,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Telegram responded ${res.status}`);
    return {
      provider: "telegram",
      mode: "live",
      sent: true,
      message: input.text,
      error: null,
      chatId,
    };
  } catch (err) {
    return {
      provider: "telegram",
      mode: "offline",
      sent: false,
      message: input.text,
      error: err instanceof Error ? err.message : "Telegram unreachable",
      chatId,
    };
  } finally {
    clearTimeout(timer);
  }
}
