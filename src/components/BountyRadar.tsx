"use client";

import { useMemo, useState } from "react";

import type { SeedContest } from "@/lib/seed";

type SortKey = "expiresOn" | "bountyUsd" | "assertedCount";
type FilterKey = "ALL" | "OPEN" | "CLOSING" | "AWARDED";

const SEED_PATENT = "US10397374";

function daysLeft(iso: string): number {
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86_400_000);
}

/**
 * PATROLL bounty radar — a ruled docket ledger, not a card grid.
 * The data table *is* the hero of this page.
 */
export function BountyRadar({ contests }: { contests: SeedContest[] }) {
  const [sort, setSort] = useState<SortKey>("expiresOn");
  const [filter, setFilter] = useState<FilterKey>("ALL");

  const rows = useMemo(() => {
    const filtered = contests.filter((c) => filter === "ALL" || c.status === filter);
    return [...filtered].sort((a, b) => {
      if (sort === "bountyUsd") return b.bountyUsd - a.bountyUsd;
      if (sort === "assertedCount") return b.assertedCount - a.assertedCount;
      return a.expiresOn.localeCompare(b.expiresOn);
    });
  }, [contests, sort, filter]);

  const total = contests.reduce((s, c) => s + c.bountyUsd, 0);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-3">
        <div>
          <span className="mono-label text-slate">01 / Live contest ledger</span>
          <h2 className="display mt-1 text-[clamp(2rem,4vw,3.25rem)]">PATROLL Bounty Radar</h2>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {(["ALL", "OPEN", "CLOSING", "AWARDED"] as FilterKey[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`chip transition-colors duration-150 ${
                filter === f
                  ? "border-ink bg-ink text-white"
                  : "text-slate hover:border-hairline-strong hover:text-ink"
              }`}
            >
              {f}
            </button>
          ))}
          <span className="mx-2 h-4 w-px bg-hairline" />
          {(
            [
              ["expiresOn", "Expiry"],
              ["bountyUsd", "Bounty"],
              ["assertedCount", "Defendants"],
            ] as [SortKey, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setSort(key)}
              className={`chip transition-colors duration-150 ${
                sort === key
                  ? "border-cobalt bg-cobalt-tint text-cobalt"
                  : "text-slate hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mono-label hidden grid-cols-[28px_150px_1fr_170px_96px_120px_92px_44px] gap-3 border-b border-hairline pb-2 text-slate lg:grid">
        <span>#</span>
        <span>Patent</span>
        <span>Claim / Owner</span>
        <span>Domain</span>
        <span className="text-right">Bounty</span>
        <span>Expires</span>
        <span>Status</span>
        <span />
      </div>

      <div className="ledger">
        {rows.map((c, i) => {
          const left = daysLeft(c.expiresOn);
          const urgent = left <= 30 && c.status !== "AWARDED";
          const huntId = `US${c.patentNumber.replace(/[^0-9]/g, "")}B2`;
          void SEED_PATENT;
          return (
            <div
              key={c.id}
              className="ledger-row grid grid-cols-1 gap-2 px-1 py-4 lg:grid-cols-[28px_150px_1fr_170px_96px_120px_92px_44px] lg:items-center lg:gap-3"
            >
              <span className="mono-cell hidden text-slate lg:block">
                {String(i + 1).padStart(2, "0")}
              </span>

              <span className="num-badge justify-self-start lg:justify-self-start">
                {c.patentNumber}
              </span>

              <div className="min-w-0">
                <p className="text-[15px] font-medium leading-snug text-ink">{c.title}</p>
                <p className="mt-0.5 text-[13px] text-slate">
                  {c.owner}
                  {c.assertedAgainst ? (
                    <span className="text-hairline-strong"> · asserted v. {c.assertedAgainst}</span>
                  ) : null}
                </p>
              </div>

              <div className="min-w-0">
                <p className="mono-cell truncate text-ink-soft">{c.domain}</p>
                <p className="mono-cell truncate text-slate">{c.cpc}</p>
              </div>

              <span className="tnum text-right font-mono text-[15px] font-medium text-emerald lg:text-[15px]">
                ${c.bountyUsd.toLocaleString("en-US")}
              </span>

              <div>
                <span
                  className={`mono-cell ${urgent ? "text-amber" : "text-ink-soft"}`}
                  title={c.expiresOn}
                >
                  {c.expiresOn}
                </span>
                <p className={`mono-cell ${urgent ? "text-amber" : "text-slate"}`}>
                  {c.status === "AWARDED" ? "closed" : left >= 0 ? `T−${left}d` : "expired"}
                </p>
              </div>

              <span
                className={`chip justify-self-start ${
                  c.status === "AWARDED"
                    ? "text-slate"
                    : c.status === "CLOSING"
                      ? "chip-warn"
                      : "chip-ok"
                }`}
              >
                {c.status}
              </span>

              <a
                href={`/hunt/${huntId}`}
                className="mono-label justify-self-end border border-hairline px-2 py-2 text-slate transition-colors duration-150 hover:border-cobalt hover:bg-cobalt hover:text-white"
                title={`Open the claim-element workbench for ${c.patentNumber}`}
              >
                HUNT
              </a>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="mono-label text-slate">
          {rows.length} of {contests.length} contests · ${total.toLocaleString("en-US")} aggregate
          bounty · source: Unified Patents PATROLL
        </p>
        <p className="mono-label text-slate">
          Pearl: 30 charts / researcher / month · every limitation must be addressed
        </p>
      </div>
    </div>
  );
}
