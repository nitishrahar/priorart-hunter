"use client";

import { useEffect, useRef, useState } from "react";

interface CutoffBar {
  id: string;
  statute: string;
  label: string;
  cutoff: string;
  basis: string;
  note: string;
  statutoryBar: boolean;
}

interface IntakeResult {
  found: boolean;
  manual?: boolean;
  patent?: {
    id?: string;
    pubNumber: string;
    title: string;
    assignee: string;
    inventor: string;
    earliestPriorityDate: string;
    usActualFilingDate: string | null;
    effectiveFilingDate: string;
    publicationDate: string | null;
    cpc: string;
    status: string;
    claims: { number: number; independent: boolean; text: string }[];
    citedRefs: string[];
    family: string[];
  };
  cutoffs?: { regime: string; regimeLabel: string; bars: CutoffBar[]; hardGateCutoff: string };
  claimCount?: number;
  citedRefCount?: number;
  familyCount?: number;
  message?: string;
  note?: string;
}

/**
 * Instant patent intake terminal — the statutory date engine as an instrument
 * dropped into the paper: dark ink panel, mono readout, live regime detection.
 */
export function IntakeTerminal() {
  const [number, setNumber] = useState("US 10,397,374 B2");
  const [priority, setPriority] = useState("");
  const [filing, setFiling] = useState("");
  const [result, setResult] = useState<IntakeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([
    "priorart-hunter ▸ date-engine ready · connectors: uspto_odp, epo_ops, google_patents(fallback)",
  ]);
  const outRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("p");
    if (p) setNumber(p);
  }, []);

  useEffect(() => {
    outRef.current?.scrollTo({ top: outRef.current.scrollHeight, behavior: "smooth" });
  }, [log]);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const stamp = new Date().toISOString().slice(11, 19);
    setLog((l) => [...l, `${stamp} POST /api/contests { patentNumber: "${number}" }`]);
    try {
      const res = await fetch("/api/contests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patentNumber: number,
          earliestPriorityDate: priority || undefined,
          usActualFilingDate: filing || undefined,
          effectiveFilingDate: priority || undefined,
        }),
      });
      const data = (await res.json()) as IntakeResult;
      if (!res.ok) throw new Error(data.message ?? "Request failed");
      setResult(data);
      const t = new Date().toISOString().slice(11, 19);
      const cutoffs = data.cutoffs;
      if (data.found && cutoffs) {
        const head = `${t} 200 OK · regime=${cutoffs.regime} · claims=${data.claimCount} · cited=${data.citedRefCount} · family=${data.familyCount}`;
        const bars = cutoffs.bars.map(
          (b) => `${t}   ${b.statute.padEnd(22)} ${b.cutoff}  ← ${b.basis}`,
        );
        const gate = `${t}   HARD GATE ${cutoffs.hardGateCutoff}`;
        setLog((l) => [...l, head, ...bars, gate]);
      } else {
        setLog((l) => [...l, `${t} ${data.message ?? data.note ?? "no cached record"}`]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unexpected error";
      setError(msg);
      setLog((l) => [...l, `!ERR ${msg}`]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id="intake" className="scroll-mt-8">
      <div className="mb-4 border-b border-ink pb-3">
        <span className="mono-label text-slate">02 / Statutory date engine</span>
        <h2 className="display mt-1 text-[clamp(2rem,4vw,3.25rem)]">Instant Patent Intake</h2>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="bg-ink p-5 text-white">
          <div className="mono-label mb-3 flex items-center justify-between text-hairline-strong">
            <span>date-engine · stdin</span>
            <span className="flex items-center gap-1.5">
              <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-emerald" />
              live
            </span>
          </div>

          <form onSubmit={run} className="space-y-3">
            <label className="block">
              <span className="mono-label text-hairline-strong">Patent number</span>
              <input
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className="mt-1 w-full border border-slate/60 bg-[#0B1220] px-3 py-2 font-mono text-[15px] text-white outline-none transition-colors duration-150 focus:border-cobalt"
                placeholder="US 10,397,374 B2"
                spellCheck={false}
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mono-label text-hairline-strong">Earliest priority</span>
                <input
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  type="date"
                  className="mt-1 w-full border border-slate/60 bg-[#0B1220] px-3 py-2 font-mono text-[13px] text-white outline-none transition-colors duration-150 focus:border-cobalt"
                />
              </label>
              <label className="block">
                <span className="mono-label text-hairline-strong">US actual filing</span>
                <input
                  value={filing}
                  onChange={(e) => setFiling(e.target.value)}
                  type="date"
                  className="mt-1 w-full border border-slate/60 bg-[#0B1220] px-3 py-2 font-mono text-[13px] text-white outline-none transition-colors duration-150 focus:border-cobalt"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="mono-label w-full bg-cobalt px-4 py-3 text-white transition-colors duration-150 hover:bg-white hover:text-ink disabled:opacity-50"
            >
              {busy ? "computing cutoffs…" : "run date engine ▸"}
            </button>
          </form>

          <div
            ref={outRef}
            className="mt-4 h-40 overflow-y-auto border-t border-slate/40 pt-3 font-mono text-[11.5px] leading-relaxed text-[#93C5FD]"
          >
            {log.map((line, i) => (
              <p key={i} className={line.startsWith("!") ? "text-[#FCA5A5]" : undefined}>
                {line}
              </p>
            ))}
            <p className="text-hairline-strong">
              <span className="caret">▌</span>
            </p>
          </div>
        </div>

        <div className="panel flex flex-col">
          <div className="mono-label flex items-center justify-between border-b border-hairline px-4 py-3 text-slate">
            <span>computed cutoffs</span>
            <span>{result?.cutoffs?.regime ?? "—"}</span>
          </div>

          {!result && !error && (
            <div className="flex flex-1 items-center justify-center px-6 py-10 text-center">
              <div>
                <p className="display text-2xl text-hairline-strong">No run yet</p>
                <p className="mt-2 max-w-xs text-[13px] leading-relaxed text-slate">
                  Submit a number to resolve the bibliographic record, detect the statutory regime
                  and print every applicable cutoff.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="border-b border-hairline bg-crimson-tint px-4 py-3">
              <p className="mono-label text-crimson">error</p>
              <p className="mt-1 text-[13px] text-ink">{error}</p>
            </div>
          )}

          {result?.found && result.cutoffs && result.patent && (
            <div className="flex-1">
              <div className="border-b border-hairline px-4 py-4">
                <p className="num-badge">{result.patent.pubNumber}</p>
                <p className="mt-2 text-[15px] font-medium leading-snug">{result.patent.title}</p>
                <p className="mt-1 text-[13px] text-slate">
                  {result.patent.assignee} · inventor {result.patent.inventor}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="chip chip-info">{result.cutoffs.regime}</span>
                  <span className="chip">
                    EFD {result.patent.effectiveFilingDate}
                  </span>
                  <span className="chip">priority {result.patent.earliestPriorityDate}</span>
                  <span className="chip">
                    US filing {result.patent.usActualFilingDate ?? "n/a"}
                  </span>
                </div>
              </div>

              <ul className="ledger">
                {result.cutoffs.bars.map((b) => (
                  <li key={b.id} className="ledger-row px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="mono-cell font-medium text-ink">{b.statute}</span>
                      <span
                        className={`tnum font-mono text-[15px] ${
                          b.statutoryBar ? "text-amber" : "text-cobalt"
                        }`}
                      >
                        {b.cutoff}
                      </span>
                    </div>
                    <p className="mono-label mt-1 text-slate">{b.basis}</p>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">{b.note}</p>
                  </li>
                ))}
                <li className="bg-crimson-tint px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="mono-label text-crimson">Hard date gate</span>
                    <span className="tnum font-mono text-[15px] font-medium text-crimson">
                      {result.cutoffs.hardGateCutoff}
                    </span>
                  </div>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
                    References published on or after this date are hard-rejected; references with no
                    verifiable archival date are quarantined as UNVERIFIED_DATE and never ranked.
                  </p>
                </li>
              </ul>

              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <p className="mono-label text-slate">
                  {result.claimCount} claims · {result.citedRefCount} cited ·{" "}
                  {result.familyCount} family
                </p>
                <a
                  href={`/hunt/${encodeURIComponent(
                    result.patent.id ?? result.patent.pubNumber.replace(/[^A-Za-z0-9]/g, ""),
                  )}`}
                  className="mono-label border border-ink px-3 py-2 text-ink transition-colors duration-150 hover:bg-ink hover:text-white"
                >
                  open workbench ▸
                </a>
              </div>
            </div>
          )}

          {result && !result.found && (
            <div className="flex-1 px-4 py-6">
              <p className="chip chip-warn">no cached record</p>
              <p className="mt-3 text-[14px] leading-relaxed text-ink-soft">{result.message}</p>
              <p className="mt-3 text-[13px] leading-relaxed text-slate">
                Supply the earliest priority date and the US actual filing date above and the engine
                will still determine the regime and every cutoff — bibliographic resolution runs
                through USPTO ODP, EPO OPS v3.2 or the Google Patents fallback parser.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
