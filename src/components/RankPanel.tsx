"use client";

import { useCallback, useEffect, useState } from "react";

interface Component {
  key: string;
  label: string;
  value: number;
  weight: number;
  contribution: number;
  note: string;
}

interface Ranked {
  contest: {
    patentNumber: string;
    title: string;
    owner: string;
    bountyUsd: number;
    expiresOn: string;
    status: string;
    assertedCount: number;
  };
  rank: number;
  score: number;
  components: Component[];
  verdict: "PRIORITY" | "VIABLE" | "WATCH" | "DEFER";
  reason: string;
}

const VERDICT_TONE: Record<string, string> = {
  PRIORITY: "chip-ok",
  VIABLE: "chip-info",
  WATCH: "chip-warn",
  DEFER: "text-slate",
};

const WEIGHT_KEYS = [
  { key: "bounty", label: "Bounty" },
  { key: "urgency", label: "Window" },
  { key: "headroom", label: "Headroom" },
  { key: "competition", label: "Field" },
  { key: "fit", label: "Fit" },
] as const;

/**
 * ROI ranker. The score is never shown without its components — the whole
 * point is to see which signal drove the placement and which one is dragging.
 */
export function RankPanel() {
  const [ranked, setRanked] = useState<Ranked[]>([]);
  const [weights, setWeights] = useState<Record<string, number> | null>(null);
  const [assumption, setAssumption] = useState<string>("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (w?: Record<string, number>) => {
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (w) {
        for (const [k, v] of Object.entries(w)) params.set(`weights.${k}`, String(v));
      }
      const res = await fetch(`/api/rank${params.toString() ? `?${params}` : ""}`);
      const data = (await res.json()) as {
        ranked?: Ranked[];
        weights?: Record<string, number>;
        assumption?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "ranking failed");
      setRanked(data.ranked ?? []);
      setWeights(data.weights ?? null);
      setAssumption(data.assumption ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "ranking unavailable");
    } finally {
      setBusy(false);
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function nudge(key: string, delta: number) {
    const next = { ...(weights ?? { bounty: 0.3, urgency: 0.2, headroom: 0.25, competition: 0.15, fit: 0.1 }) };
    next[key] = Math.max(0, Math.round((next[key] + delta) * 100) / 100);
    void load(next);
  }

  return (
    <div className="border border-hairline bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink px-4 py-3">
        <div>
          <span className="mono-label text-slate">01b / return on effort</span>
          <p className="mt-1 text-[13.5px] text-ink-soft">
            Which contest is worth a researcher&apos;s next hour?
          </p>
        </div>
        <button
          onClick={() => void load()}
          disabled={busy}
          className="mono-label border border-ink px-3 py-2 text-ink transition-colors duration-150 hover:bg-ink hover:text-white disabled:opacity-50"
        >
          {busy ? "ranking…" : "re-rank ▸"}
        </button>
      </div>

      {/* weight controls */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-hairline bg-canvas px-4 py-2.5">
        <span className="mono-label text-slate">weights</span>
        {WEIGHT_KEYS.map((w) => (
          <span key={w.key} className="flex items-center gap-1.5">
            <span className="mono-label text-slate">{w.label}</span>
            <span className="tnum font-mono text-[12px] text-ink">
              {(weights?.[w.key] ?? 0).toFixed(2)}
            </span>
            <button
              onClick={() => nudge(w.key, 0.05)}
              aria-label={`increase ${w.label} weight`}
              className="mono-label border border-hairline px-1.5 py-0.5 text-slate transition-colors duration-150 hover:border-cobalt hover:text-cobalt"
            >
              +
            </button>
            <button
              onClick={() => nudge(w.key, -0.05)}
              aria-label={`decrease ${w.label} weight`}
              className="mono-label border border-hairline px-1.5 py-0.5 text-slate transition-colors duration-150 hover:border-cobalt hover:text-cobalt"
            >
              −
            </button>
          </span>
        ))}
        <span className="mono-label ml-auto text-hairline-strong">
          normalised to 1.00
        </span>
      </div>

      {error && (
        <p className="border-b border-hairline bg-crimson-tint px-4 py-2.5 text-[13px] text-crimson">
          {error}
        </p>
      )}

      <ol className="ledger">
        {ranked.map((r) => {
          const open = expanded === r.contest.patentNumber;
          return (
            <li key={r.contest.patentNumber} className="ledger-row px-4 py-3.5">
              <div className="flex flex-wrap items-start gap-3">
                <span className="tnum w-7 shrink-0 font-mono text-[19px] leading-none text-slate">
                  {String(r.rank).padStart(2, "0")}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="num-badge">{r.contest.patentNumber}</span>
                    <span className={`chip ${VERDICT_TONE[r.verdict]}`}>{r.verdict}</span>
                    <span className="tnum font-mono text-[15px] text-emerald">
                      ${r.contest.bountyUsd.toLocaleString("en-US")}
                    </span>
                    <span className="mono-label text-slate">
                      {r.contest.status} · {r.contest.assertedCount} defendant
                      {r.contest.assertedCount === 1 ? "" : "s"}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[14px] leading-snug text-ink">{r.contest.title}</p>
                  <p className="mono-label mt-1 text-slate">{r.contest.owner}</p>

                  {/* score bar with component segments */}
                  <div className="mt-2.5 flex h-2.5 w-full overflow-hidden bg-slate/10">
                    {r.components.map((c) => (
                      <span
                        key={c.key}
                        title={`${c.label}: ${c.contribution.toFixed(3)} (${c.note})`}
                        style={{ width: `${c.contribution * 100}%` }}
                        className={
                          c.key === "bounty"
                            ? "bg-emerald"
                            : c.key === "urgency"
                              ? "bg-amber"
                              : c.key === "headroom"
                                ? "bg-cobalt"
                                : c.key === "competition"
                                  ? "bg-slate"
                                  : "bg-ink"
                        }
                      />
                    ))}
                  </div>

                  <p className="mt-2 text-[13px] leading-snug text-ink-soft">{r.reason}</p>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="tnum font-mono text-[21px] leading-none text-ink">
                    {r.score.toFixed(3)}
                  </span>
                  <button
                    onClick={() => setExpanded(open ? null : r.contest.patentNumber)}
                    className="mono-label border border-hairline px-2 py-1.5 text-slate transition-colors duration-150 hover:border-cobalt hover:text-cobalt"
                  >
                    {open ? "hide" : "breakdown"}
                  </button>
                </div>
              </div>

              {open && (
                <table className="mt-3 w-full border-collapse">
                  <thead>
                    <tr className="mono-label text-slate">
                      <th className="border-b border-hairline py-1.5 text-left">Signal</th>
                      <th className="border-b border-hairline py-1.5 text-right">Value</th>
                      <th className="border-b border-hairline py-1.5 text-right">Weight</th>
                      <th className="border-b border-hairline py-1.5 text-right">Contrib.</th>
                      <th className="hidden border-b border-hairline py-1.5 text-left sm:table-cell">
                        Basis
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.components.map((c) => (
                      <tr key={c.key} className="align-top">
                        <td className="border-b border-hairline py-2 text-[13px] text-ink">
                          {c.label}
                        </td>
                        <td className="tnum border-b border-hairline py-2 text-right font-mono text-[12.5px] text-ink">
                          {c.value.toFixed(3)}
                        </td>
                        <td className="tnum border-b border-hairline py-2 text-right font-mono text-[12.5px] text-slate">
                          {c.weight.toFixed(2)}
                        </td>
                        <td className="tnum border-b border-hairline py-2 text-right font-mono text-[12.5px] text-cobalt">
                          {c.contribution.toFixed(3)}
                        </td>
                        <td className="hidden border-b border-hairline py-2 text-[12.5px] leading-snug text-slate sm:table-cell">
                          {c.note}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </li>
          );
        })}

        {loaded && ranked.length === 0 && !error && (
          <li className="py-8 text-center">
            <p className="display text-xl text-hairline-strong">No contests to rank</p>
            <p className="mt-1.5 text-[13px] text-slate">The radar returned an empty ledger.</p>
          </li>
        )}
      </ol>

      {assumption && (
        <p className="border-t border-hairline px-4 py-3 text-[12.5px] leading-relaxed text-slate">
          <span className="mono-label text-slate">assumption · </span>
          {assumption}
        </p>
      )}
    </div>
  );
}
