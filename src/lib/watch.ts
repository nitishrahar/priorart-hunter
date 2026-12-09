/**
 * watch.ts — saved-search evaluation against the PATROLL radar.
 *
 * A watch is a standing query (a patent number, a CPC symbol, a domain or a
 * keyword) evaluated on every poll. The result is the *delta* since the last
 * run, not the full match set — a notifier that repeats itself on every poll
 * is a notifier people mute.
 */

import { normalizeDocId } from "./law";
import type { SeedContest } from "./seed";

export type WatchKind = "PATENT" | "CPC" | "DOMAIN" | "KEYWORD";
export type WatchNotifyOn = "MATCH" | "CLOSE";
export type WatchStatus = "ACTIVE" | "PAUSED";

export const WATCH_KINDS: WatchKind[] = ["PATENT", "CPC", "DOMAIN", "KEYWORD"];

export interface SavedSearch {
  id: string;
  kind: WatchKind;
  value: string;
  label: string;
  notifyOn: WatchNotifyOn;
  status: WatchStatus;
  lastRunAt: string | null;
  lastMatchCount: number;
  /** Contest ids matched last run, so the notifier can report only the delta. */
  lastMatchIds: string[];
  createdAt: string;
}

export interface WatchMatch {
  contestId: string;
  patentNumber: string;
  title: string;
  owner: string;
  bountyUsd: number;
  expiresOn: string;
  status: string;
  reason: string;
}

export interface WatchEvaluation {
  searchId: string;
  kind: WatchKind;
  value: string;
  matches: WatchMatch[];
  /** Matches not present the last time this watch ran. */
  newMatches: WatchMatch[];
  newCount: number;
  shouldNotify: boolean;
  message: string;
  notified: boolean;
  notifyError: string | null;
}

export function isWatchKind(value: string): value is WatchKind {
  return (WATCH_KINDS as string[]).includes(value);
}

/**
 * Does a contest satisfy a watch? Returns the human-readable reason, or null.
 * Matching is case-insensitive and normalises patent numbers so
 * "US 10,397,374" matches a watch on "US10397374".
 */
export function matchContest(
  search: { kind: WatchKind; value: string },
  contest: SeedContest,
): string | null {
  const needle = search.value.trim();
  if (!needle) return null;
  const lower = needle.toLowerCase();

  switch (search.kind) {
    case "PATENT": {
      const a = normalizeDocId(contest.patentNumber);
      const b = normalizeDocId(needle);
      if (a && b && a === b) return `number match ${contest.patentNumber}`;
      return null;
    }
    case "CPC": {
      const symbols = contest.cpc.split(/[·,\s]+/).map((s) => s.trim().toUpperCase());
      const target = needle.toUpperCase();
      if (symbols.some((s) => s === target || s.startsWith(target))) {
        return `CPC ${target} in ${contest.cpc}`;
      }
      return null;
    }
    case "DOMAIN": {
      if (contest.domain.toLowerCase().includes(lower)) {
        return `domain “${contest.domain}”`;
      }
      return null;
    }
    case "KEYWORD": {
      const haystack = `${contest.title} ${contest.owner} ${contest.domain} ${contest.cpc}`.toLowerCase();
      if (haystack.includes(lower)) return `keyword “${needle}” in title/owner/domain`;
      return null;
    }
    default:
      return null;
  }
}

/** Evaluate one watch against the ledger. */
export function evaluateWatch(
  search: {
    id: string;
    kind: WatchKind;
    value: string;
    notifyOn: WatchNotifyOn;
    status: WatchStatus;
    lastMatchCount: number;
  },
  contests: SeedContest[],
  knownIds: string[] = [],
): Omit<WatchEvaluation, "notified" | "notifyError"> {
  const known = new Set(knownIds);
  const matches: WatchMatch[] = [];

  for (const contest of contests) {
    const reason = matchContest(search, contest);
    if (!reason) continue;
    matches.push({
      contestId: contest.id,
      patentNumber: contest.patentNumber,
      title: contest.title,
      owner: contest.owner,
      bountyUsd: contest.bountyUsd,
      expiresOn: contest.expiresOn,
      status: contest.status,
      reason,
    });
  }

  const newMatches = matches.filter((m) => !known.has(m.contestId));
  const shouldNotify =
    search.status === "ACTIVE" &&
    matches.length > 0 &&
    (search.notifyOn === "MATCH" ? newMatches.length > 0 : matches.some((m) => m.status !== "AWARDED"));

  return {
    searchId: search.id,
    kind: search.kind,
    value: search.value,
    matches,
    newMatches,
    newCount: newMatches.length,
    shouldNotify,
    message: buildWatchMessage(search, matches, newMatches),
  };
}

export function buildWatchMessage(
  search: { kind: WatchKind; value: string; notifyOn: WatchNotifyOn },
  matches: WatchMatch[],
  newMatches: WatchMatch[],
): string {
  const headline =
    search.notifyOn === "CLOSE" ? "PATROLL WATCH · CLOSING SOON" : "PATROLL WATCH MATCH";
  const body = (newMatches.length > 0 ? newMatches : matches)
    .slice(0, 5)
    .map(
      (m) =>
        `<code>${escapeHtml(m.patentNumber)}</code> — ${escapeHtml(m.title)}\n` +
        `${escapeHtml(m.owner)} · $${m.bountyUsd.toLocaleString("en-US")} · expires ${m.expiresOn}\n` +
        `matched: ${escapeHtml(m.reason)}`,
    )
    .join("\n\n");

  const more =
    (newMatches.length > 0 ? newMatches.length : matches.length) > 5
      ? `\n\n+${(newMatches.length > 0 ? newMatches.length : matches.length) - 5} more`
      : "";

  return [
    `<b>${headline}</b>`,
    `watch: ${escapeHtml(search.kind)} = ${escapeHtml(search.value)}`,
    `${matches.length} match(es)${newMatches.length > 0 ? ` · ${newMatches.length} new` : ""}`,
    "",
    body + more,
  ].join("\n");
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
