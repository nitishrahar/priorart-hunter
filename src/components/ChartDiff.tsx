"use client";

import { useCallback, useEffect, useState } from "react";

interface Option {
  id: string;
  docId: string;
  shortTitle: string;
  citation: string;
}

interface DiffRow {
  limitationIndex: number;
  label: string;
  text: string;
  weight: number;
  left: { score: number; citation?: string; ratio?: number } | null;
  right: { score: number; citation?: string; ratio?: number } | null;
  leftTaught: boolean;
  rightTaught: boolean;
  verdict: "BOTH" | "LEFT_ONLY" | "RIGHT_ONLY" | "NEITHER";
}

interface Diff {
  tau: number;
  left: { shortTitle: string; taught: number; total: number; weightedCoverage: number; score: number; openLimitations: number[] };
  right: { shortTitle: string; taught: number; total: number; weightedCoverage: number; score: number; openLimitations: number[] };
  rows: DiffRow[];
  shared: number[];
  onlyLeft: number[];
  onlyRight: number[];
  gaps: number[];
  unionCoverage: number;
  unionTaught: number;
  unionCompletes: boolean;
  delta: { weightedCoverage: number; score: number; taught: number };
  verdict: string;
  rationale: string;
  substitutes: boolean;
}

const VERDICT_TONE: Record<string, string> = {
  COMPLEMENTARY: "chip-ok",
  LEFT_SUPERIOR: "chip-info",
  RIGHT_SUPERIOR: "chip-warn",
  EQUIVALENT: "text-slate",
  INSUFFICIENT: "chip-bad",
};

const CELL_TONE: Record<string, string> = {
  BOTH: "text-emerald",
  LEFT_ONLY: "text-cobalt",
  RIGHT_ONLY: "text-amber",
  NEITHER: "text-crimson",
};

const fmt = (n: number | undefined): string => (n === undefined ? "—" : n.toFixed(3));

/**
 * Claim-chart diff: two references, limitation by limitation, with the verdict
 * that matters — substitutes, complements, or one simply better.
 */
export function ChartDiff({ patentId, defaultLeft, defaultRight }: {
  patentId: string;
  defaultLeft: string;
  defaultRight: string;
}) {
  const [options, setOptions] = useState<Option[]>([]);
  const [left, setLeft] = useState(defaultLeft);
  const [right, setRight] = useState(defaultRight);
  const [diff, setDiff] = useState<Diff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (l: string, r: string) => {
      if (!l || !r || l === r) {
        setDiff(null);
        setError(l === r ? "Pick two different references to compare." : "Select both references.");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/diff/${encodeURIComponent(patentId)}?left=${encodeURIComponent(l)}&right=${encodeURIComponent(r)}`,
        );
        const data = (await res.json()) as { diff?: Diff; eligible?: Option[]; error?: string };
        if (!res.ok) throw new Error(data.error ?? "diff failed");
        if (data.eligible?.length) setOptions(data.eligible);
        setDiff(data.diff ?? null);
      } catch (err) {
        setDiff(null);
        setError(err instanceof Error ? err.message : "comparison unavailable");
      } finally {
        setBusy(false);
      }
    },
    [patentId],
  );

  useEffect(() => {
    void run(defaultLeft, defaultRight);
    // Seed the selectors from the same payload.
    fetch(`/api/diff/${encodeURIComponent(patentId)}?left=${encodeURIComponent(defaultLeft)}&right=${encodeURIComponent(defaultRight)}`)
      .then((r) => r.json())
      .then((d: { eligible?: Option[] }) => {
        if (d.eligible?.length) setOptions(d.eligible);
      })
      .catch(() => undefined);
  }, [defaultLeft, defaultRight, patentId, run]);

  return (
    <div className="border border-hairline bg-white">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink px-4 py-3">
        <div>
          <span className="mono-label text-slate">06b / theory comparison</span>
          <p className="mt-1 text-[13.5px] text-ink-soft">
            Substitutes, or complements? Chart the wrong one alone and claim 1 stays open.
          </p>
        </div>
        <button
          onClick={() => void run(left, right)}
          disabled={busy}
          className="mono-label bg-cobalt px-3 py-2.5 text-white transition-colors duration-150 hover:bg-ink disabled:opacity-50"
        >
          {busy ? "comparing…" : "compare ▸"}
        </button>
      </div>

      <div className="grid gap-3 border-b border-hairline bg-canvas px-4 py-3 sm:grid-cols-2">
        <label className="block">
          <span className="mono-label text-slate">Reference A</span>
          <select
            value={left}
            onChange={(e) => {
              setLeft(e.target.value);
              void run(e.target.value, right);
            }}
            className="mt-1 w-full border border-hairline bg-white px-2.5 py-2 font-mono text-[12.5px] text-ink outline-none focus:border-cobalt"
          >
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.shortTitle} — {o.citation}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mono-label text-slate">Reference B</span>
          <select
            value={right}
            onChange={(e) => {
              setRight(e.target.value);
              void run(left, e.target.value);
            }}
            className="mt-1 w-full border border-hairline bg-white px-2.5 py-2 font-mono text-[12.5px] text-ink outline-none focus:border-cobalt"
          >
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.shortTitle} — {o.citation}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <p className="border-b border-hairline bg-crimson-tint px-4 py-2.5 text-[13px] text-crimson">
          {error}
        </p>
      )}

      {diff && (
        <>
          {/* verdict + deltas */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline px-4 py-4">
            <div className="min-w-0 max-w-2xl">
              <span className={`chip ${VERDICT_TONE[diff.verdict] ?? "text-slate"}`}>
                {diff.verdict.replace(/_/g, " ")}
              </span>
              <p className="mt-2.5 text-[14.5px] leading-relaxed text-ink">{diff.rationale}</p>
            </div>

            <dl className="grid shrink-0 grid-cols-2 gap-x-5 gap-y-1.5 sm:grid-cols-4 lg:grid-cols-2">
              {[
                [diff.left.shortTitle, `${diff.left.taught}/${diff.left.total}`],
                [diff.right.shortTitle, `${diff.right.taught}/${diff.right.total}`],
                ["union coverage", fmt(diff.unionCoverage)],
                ["Δ weighted", `${diff.delta.weightedCoverage >= 0 ? "+" : ""}${fmt(diff.delta.weightedCoverage)}`],
              ].map(([k, v]) => (
                <div key={k} className="border-b border-hairline pb-1">
                  <dt className="mono-label max-w-[130px] truncate text-slate">{k}</dt>
                  <dd className="tnum font-mono text-[16px] text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* limitation matrix */}
          <div className="overflow-x-auto px-4 py-3">
            <table className="w-full min-w-[640px] border-collapse">
              <thead>
                <tr className="mono-label text-slate">
                  <th className="w-12 border-b border-hairline py-2 text-left">Lim.</th>
                  <th className="border-b border-hairline py-2 text-left">Limitation</th>
                  <th className="w-16 border-b border-hairline py-2 text-right">w</th>
                  <th className="w-24 border-b border-hairline py-2 text-right">A</th>
                  <th className="w-24 border-b border-hairline py-2 text-right">B</th>
                  <th className="w-28 border-b border-hairline py-2 text-right">Verdict</th>
                </tr>
              </thead>
              <tbody>
                {diff.rows.map((row) => (
                  <tr key={row.limitationIndex} className="align-top">
                    <td className="border-b border-hairline py-2.5">
                      <span className="num-badge">{row.label}</span>
                    </td>
                    <td className="border-b border-hairline py-2.5 pr-3 text-[13px] leading-snug text-ink">
                      {row.text.slice(0, 150)}
                      {row.text.length > 150 ? "…" : ""}
                    </td>
                    <td className="tnum border-b border-hairline py-2.5 text-right font-mono text-[12px] text-slate">
                      {row.weight.toFixed(3)}
                    </td>
                    <td className="border-b border-hairline py-2.5 text-right">
                      <span
                        className={`tnum font-mono text-[12.5px] ${
                          row.leftTaught ? "text-emerald" : "text-hairline-strong"
                        }`}
                      >
                        {row.left ? row.left.score.toFixed(2) : "—"}
                      </span>
                      {row.left?.citation && (
                        <span className="mono-label mt-0.5 block truncate text-slate">
                          {row.left.citation}
                        </span>
                      )}
                    </td>
                    <td className="border-b border-hairline py-2.5 text-right">
                      <span
                        className={`tnum font-mono text-[12.5px] ${
                          row.rightTaught ? "text-emerald" : "text-hairline-strong"
                        }`}
                      >
                        {row.right ? row.right.score.toFixed(2) : "—"}
                      </span>
                      {row.right?.citation && (
                        <span className="mono-label mt-0.5 block truncate text-slate">
                          {row.right.citation}
                        </span>
                      )}
                    </td>
                    <td className="border-b border-hairline py-2.5 text-right">
                      <span className={`mono-label ${CELL_TONE[row.verdict]}`}>
                        {row.verdict.replace(/_/g, " ")}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* set algebra */}
          <div className="grid gap-px border-t border-hairline bg-hairline sm:grid-cols-3">
            {[
              {
                label: "shared",
                tone: "text-emerald",
                indices: diff.shared,
                note: "both references teach",
              },
              {
                label: diff.onlyLeft.length >= diff.onlyRight.length ? "only A" : "only B",
                tone: "text-cobalt",
                indices: diff.onlyLeft.length >= diff.onlyRight.length ? diff.onlyLeft : diff.onlyRight,
                note: "exclusive to one side",
              },
              {
                label: "gaps",
                tone: "text-crimson",
                indices: diff.gaps,
                note: diff.gaps.length === 0 ? "claim 1 fully closed" : "still open after both",
              },
            ].map((block) => (
              <div key={block.label} className="bg-white px-4 py-3">
                <p className={`mono-label ${block.tone}`}>
                  {block.label} · {block.indices.length}
                </p>
                <p className="mt-1.5 font-mono text-[12.5px] text-ink">
                  {block.indices.length === 0
                    ? "—"
                    : block.indices.map((i) => `L${i + 1}`).join(", ")}
                </p>
                <p className="mono-label mt-1 text-slate">{block.note}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
