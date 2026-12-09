"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { HuntAnalysis } from "@/lib/pipeline";
import { Stamp } from "./Stamp";

type Report = HuntAnalysis["solver"];
type Quote = HuntAnalysis["quotes"][number];
type Cand = HuntAnalysis["candidates"][number];

interface Override {
  refId: string;
  limitationIndex: number;
  score: number;
}

const TAU = 0.72;

const kindTone: Record<string, string> = {
  WHEREIN: "chip-info",
  CONCLUSION: "chip-info",
  PREAMBLE: "text-slate",
  ELEMENT: "text-ink-soft",
  TRANSITION: "text-slate",
};

function cellStyle(score: number): React.CSSProperties {
  if (score >= TAU) {
    const alpha = 0.14 + Math.min(1, (score - TAU) / (1 - TAU)) * 0.72;
    return { backgroundColor: `rgba(4, 120, 87, ${alpha.toFixed(3)})` };
  }
  return { backgroundColor: "rgba(148, 163, 184, 0.14)" };
}

/**
 * Claim-Element Matrix Workbench — limitations | split verbatim viewer |
 * coverage heatmap + exact §102/§103 solver.
 */
export function MatrixWorkbench({ initial }: { initial: HuntAnalysis }) {
  const [analysis, setAnalysis] = useState<HuntAnalysis>(initial);
  const [report, setReport] = useState<Report>(initial.solver);
  const [overrides, setOverrides] = useState<Override[]>([]);
  const [coverageMode, setCoverageMode] = useState<"hybrid" | "ir">(
    initial.coverageMode ?? "hybrid",
  );
  const [inspectedCell, setInspectedCell] = useState<{
    refId: string;
    limitationIndex: number;
  } | null>(null);
  const [activeLimitation, setActiveLimitation] = useState<number | null>(null);
  const [activeQuote, setActiveQuote] = useState<string>(
    initial.quotes.find((q) => q.verification.status === "VERIFIED")?.id ?? initial.quotes[0]?.id ?? "",
  );
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [solving, setSolving] = useState(false);
  const [log, setLog] = useState<{ t: string; m: string; level: string }[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [stampKey, setStampKey] = useState(0);
  const [jobs, setJobs] = useState<
    { id: string; status: string; progress: number; phase: string; updatedAt: string }[]
  >([]);
  const [opinion, setOpinion] = useState<{ source: string; provider: string; note: string } | null>(
    null,
  );
  const [opinionBusy, setOpinionBusy] = useState(false);
  const [ingestBusy, setIngestBusy] = useState(false);
  const [ingest, setIngest] = useState<{
    docId: string;
    mode: string;
    sha256: string;
    charCount: number;
    flippedCount: number;
    note: string;
    error: string | null;
  } | null>(null);
  const esRef = useRef<EventSource | null>(null);

  /* persisted hunt runs — job state survives a restart */
  useEffect(() => {
    let alive = true;
    fetch(`/api/hunt/${encodeURIComponent(analysis.patent.id)}/jobs`)
      .then((r) => (r.ok ? r.json() : { jobs: [] }))
      .then((d: { jobs?: { id: string; status: string; progress: number; phase: string; updatedAt: string }[] }) => {
        if (alive && Array.isArray(d.jobs)) setJobs(d.jobs);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [analysis.patent.id]);

  /* LLM second opinion on the decomposition — deterministic when offline */
  const askSecondOpinion = useCallback(async () => {
    setOpinionBusy(true);
    try {
      const res = await fetch(`/api/claims/${encodeURIComponent(analysis.patent.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as {
        source?: string;
        provider?: string;
        note?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "request failed");
      setOpinion({
        source: data.source ?? "deterministic",
        provider: data.provider ?? "none",
        note: data.note ?? "",
      });
    } catch (err) {
      setOpinion({
        source: "deterministic",
        provider: "none",
        note: err instanceof Error ? err.message : "second opinion unavailable",
      });
    } finally {
      setOpinionBusy(false);
    }
  }, [analysis.patent.id]);

  const eligible = useMemo(
    () => analysis.candidates.filter((c) => c.status === "ELIGIBLE"),
    [analysis.candidates],
  );
  const quoteFor = useCallback(
    (id: string) => analysis.quotes.find((q) => q.id === id),
    [analysis.quotes],
  );
  const activeCand: Cand | undefined = useMemo(
    () => analysis.candidates.find((c) => c.id === quoteFor(activeQuote)?.candidateId) ?? eligible[0],
    [analysis.candidates, activeQuote, eligible, quoteFor],
  );
  const activeQuoteObj = analysis.quotes.find((q) => q.id === activeQuote);

  /* ---------- zero-tolerance quote gate, revealed row by row ---------- */
  useEffect(() => {
    setRevealed(new Set());
    const ids = analysis.quotes.map((q) => q.id);
    let i = 0;
    const timer = window.setInterval(() => {
      if (i >= ids.length) {
        window.clearInterval(timer);
        return;
      }
      const id = ids[i];
      i += 1;
      setRevealed((prev) => new Set(prev).add(id));
    }, 260);
    return () => window.clearInterval(timer);
  }, [analysis.quotes]);

  const runGate = useCallback(() => {
    setRevealed(new Set());
    const ids = analysis.quotes.map((q) => q.id);
    let i = 0;
    const timer = window.setInterval(() => {
      if (i >= ids.length) {
        window.clearInterval(timer);
        return;
      }
      const id = ids[i];
      i += 1;
      setRevealed((prev) => new Set(prev).add(id));
    }, 200);
  }, [analysis.quotes]);

  /* ------------------------- SSE hunt stream ------------------------- */
  const runHunt = useCallback(() => {
    if (streaming) return;
    setStreaming(true);
    setLog([]);
    const source = new EventSource(`/api/hunt/${encodeURIComponent(analysis.patent.id)}/events`);
    esRef.current = source;
    source.addEventListener("open", () => {
      setLog((l) => [...l, { t: now(), m: "▸ stream open", level: "info" }]);
    });
    source.addEventListener("step", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as {
        m: string;
        level: string;
        progress: number;
      };
      setLog((l) => [...l, { t: now(), m: `${String(data.progress).padStart(3, " ")}% ${data.m}`, level: data.level }]);
    });
    source.addEventListener("done", () => {
      setLog((l) => [...l, { t: now(), m: "✓ hunt complete — matrix, gates and solver refreshed", level: "ok" }]);
      setStreaming(false);
      source.close();
      esRef.current = null;
    });
    source.addEventListener("error", () => {
      setLog((l) => [...l, { t: now(), m: "! stream closed", level: "err" }]);
      setStreaming(false);
      source.close();
      esRef.current = null;
    });
  }, [analysis.patent.id, streaming]);

  useEffect(() => () => esRef.current?.close(), []);

  /* ------------- ingest the source as text and re-run the gate ------------- */
  const runIngest = useCallback(async () => {
    if (!activeCand) return;
    setIngestBusy(true);
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patentId: analysis.patent.id, docId: activeCand.docId, live: false }),
      });
      const data = (await res.json()) as {
        ingest?: {
          mode: string;
          sha256: string;
          charCount: number;
          error: string | null;
        };
        flippedCount?: number;
        note?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "ingest failed");
      setIngest({
        docId: activeCand.docId,
        mode: data.ingest?.mode ?? "offline",
        sha256: data.ingest?.sha256 ?? "",
        charCount: data.ingest?.charCount ?? 0,
        flippedCount: data.flippedCount ?? 0,
        note: data.note ?? "",
        error: data.ingest?.error ?? null,
      });
    } catch (err) {
      setIngest({
        docId: activeCand.docId,
        mode: "offline",
        sha256: "",
        charCount: 0,
        flippedCount: 0,
        note: err instanceof Error ? err.message : "ingest unavailable",
        error: "failed",
      });
    } finally {
      setIngestBusy(false);
    }
  }, [activeCand, analysis.patent.id]);

  /* ------------------------ exact solver (server) ------------------------ */
  const solveNow = useCallback(
    async (next: Override[], mode: "hybrid" | "ir" = coverageMode) => {
      setSolving(true);
      try {
        const res = await fetch(`/api/matrix/${encodeURIComponent(analysis.patent.id)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ overrides: next, coverageMode: mode }),
        });
        const data = (await res.json()) as {
          report: Report;
          coverage: HuntAnalysis["cells"];
          computedCells?: HuntAnalysis["computedCells"];
        };
        if (res.ok) {
          setReport(data.report);
          setAnalysis((a) => ({
            ...a,
            cells: data.coverage,
            computedCells: data.computedCells ?? a.computedCells,
          }));
          setStampKey((k) => k + 1);
        }
      } finally {
        setSolving(false);
      }
    },
    [analysis.patent.id, coverageMode],
  );

  const toggleCoverageMode = useCallback(() => {
    const nextMode: "hybrid" | "ir" = coverageMode === "ir" ? "hybrid" : "ir";
    setCoverageMode(nextMode);
    void solveNow(overrides, nextMode);
  }, [coverageMode, overrides, solveNow]);

  const toggleCell = useCallback(
    (refId: string, limitationIndex: number, current: number) => {
      const score = current >= TAU ? 0 : 1;
      setOverrides((prev) => {
        const rest = prev.filter(
          (o) => !(o.refId === refId && o.limitationIndex === limitationIndex),
        );
        const next = [...rest, { refId, limitationIndex, score }];
        void solveNow(next);
        return next;
      });
    },
    [solveNow],
  );

  const resetOverrides = useCallback(() => {
    setOverrides([]);
    void solveNow([]);
  }, [solveNow]);

  const cellValue = useCallback(
    (refId: string, limitationIndex: number): number => {
      const o = overrides.find((x) => x.refId === refId && x.limitationIndex === limitationIndex);
      if (o) return o.score;
      return analysis.cells.find((c) => c.refId === refId && c.limitationIndex === limitationIndex)
        ?.score ?? 0;
    },
    [analysis.cells, overrides],
  );

  const anticipation = report.anticipation;
  const combo = report.obviousness;
  const verifiedCount = analysis.quotes.filter(
    (q) => revealed.has(q.id) && q.verification.status === "VERIFIED",
  ).length;
  const refusedCount = analysis.quotes.filter(
    (q) => revealed.has(q.id) && q.verification.status === "MISMATCH",
  ).length;

  return (
    <div className="min-h-screen">
      {/* ------------------------- docket header ------------------------- */}
      <header className="border-b border-hairline bg-white">
        <div className="mono-label flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-2 text-slate md:px-6">
          <span className="text-ink">claim-element matrix · workbench</span>
          <span className="flex flex-wrap items-center gap-3">
            <span className="chip chip-info">{analysis.cutoffs.regime}</span>
            <span className="chip">hard gate {analysis.cutoffs.hardGateCutoff}</span>
            <span className="chip">τ = {TAU}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4 px-4 py-4 md:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="num-badge">{analysis.patent.pubNumber}</span>
              <span className="mono-label text-slate">{analysis.patent.assignee}</span>
              <span className="mono-label text-slate">inventor {analysis.patent.inventor}</span>
            </div>
            <h1 className="display mt-2 text-[clamp(1.6rem,3vw,2.6rem)] leading-tight">
              {analysis.patent.title}
            </h1>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={runHunt}
              disabled={streaming}
              className="mono-label bg-ink px-4 py-3 text-white transition-colors duration-150 hover:bg-cobalt disabled:opacity-50"
            >
              {streaming ? "hunting…" : "run multi-source hunt ▸"}
            </button>
            <button
              onClick={runGate}
              className="mono-label border border-ink px-4 py-3 text-ink transition-colors duration-150 hover:bg-ink hover:text-white"
            >
              re-run quote gate
            </button>
            <button
              onClick={() => void solveNow(overrides)}
              disabled={solving}
              className="mono-label bg-cobalt px-4 py-3 text-white transition-colors duration-150 hover:bg-ink disabled:opacity-50"
            >
              {solving ? "solving…" : "run §102/§103 solver ▸"}
            </button>
          </div>
        </div>
      </header>

      {/* --------------------------- workbench --------------------------- */}
      <div className="grid gap-px bg-hairline xl:grid-cols-[290px_minmax(0,1fr)_440px]">
        {/* LEFT — limitations */}
        <section className="bg-white">
          <div className="mono-label sticky top-12 z-10 border-b border-hairline bg-white px-4 py-3 text-slate">
            claim {analysis.claim.number} · {analysis.limitations.length} atomic limitations
          </div>
          <ul className="max-h-[64vh] overflow-y-auto">
            {analysis.limitations.map((l) => {
              const active = activeLimitation === l.index;
              return (
                <li key={l.index}>
                  <button
                    onClick={() => setActiveLimitation(active ? null : l.index)}
                    className={`w-full border-b border-hairline px-4 py-3 text-left transition-colors duration-150 ${
                      active ? "bg-cobalt-tint shadow-[inset_3px_0_0_0_#1D4ED8]" : "hover:bg-slate/5"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="num-badge">L{l.index + 1}</span>
                      <span className={`mono-label ${kindTone[l.kind] ?? "text-slate"}`}>
                        {l.kind}
                        {l.isPointOfNovelty ? " · novelty" : ""}
                      </span>
                    </div>
                    <p className="mt-2 text-[13px] leading-snug text-ink">{l.text}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1.5 flex-1 bg-slate/15">
                        <div
                          className={l.isPointOfNovelty ? "h-full bg-cobalt" : "h-full bg-slate"}
                          style={{ width: `${Math.round(l.weight * 100)}%` }}
                        />
                      </div>
                      <span className="tnum font-mono text-[11px] text-slate">
                        {l.weight.toFixed(3)}
                      </span>
                    </div>
                    {l.cues.length > 0 && (
                      <p className="mono-label mt-1.5 text-hairline-strong">{l.cues.join(" · ")}</p>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="border-b border-hairline px-4 py-3">
            <p className="mono-label text-slate">novelty index</p>
            <p className="tnum font-mono text-[22px] text-cobalt">{analysis.claim.noveltyIndex}</p>
          </div>

          <div className="border-b border-hairline px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <p className="mono-label text-slate">decomposition source</p>
              <button
                onClick={() => void askSecondOpinion()}
                disabled={opinionBusy}
                className="mono-label border border-hairline px-2 py-1 text-slate transition-colors duration-150 hover:border-cobalt hover:text-cobalt disabled:opacity-50"
              >
                {opinionBusy ? "asking…" : "second opinion"}
              </button>
            </div>
            {opinion ? (
              <div className="mt-2">
                <span className={`chip ${opinion.source === "llm" ? "chip-info" : "text-slate"}`}>
                  {opinion.source === "llm" ? `llm · ${opinion.provider}` : "deterministic"}
                </span>
                <p className="mt-1.5 break-words text-[12px] leading-snug text-slate">
                  {opinion.note}
                </p>
              </div>
            ) : (
              <p className="mt-1.5 text-[12px] leading-snug text-slate">
                Deterministic parser engaged · set LLM_PROVIDER for a model pass.
              </p>
            )}
          </div>
        </section>

        {/* CENTER — split verbatim viewer */}
        <section className="bg-white">
          <div className="mono-label flex items-center justify-between border-b border-hairline px-4 py-3 text-slate">
            <span>split verbatim viewer · source ⇄ quotation</span>
            <span className="flex items-center gap-2">
              <span className="chip chip-ok">{verifiedCount} verified</span>
              <span className="chip chip-bad">{refusedCount} refused</span>
            </span>
          </div>

          <div className="max-h-[64vh] overflow-y-auto">
            {/* quote ledger */}
            <ul className="ledger">
              {analysis.quotes.map((q) => {
                const shown = revealed.has(q.id);
                const ok = q.verification.status === "VERIFIED";
                const active = q.id === activeQuote;
                const lim = analysis.limitations.find((l) => l.index === q.limitationIndex);
                return (
                  <li key={q.id}>
                    <button
                      onClick={() => {
                        setActiveQuote(q.id);
                        setActiveLimitation(q.limitationIndex);
                      }}
                      className={`ledger-row w-full px-4 py-3 text-left ${
                        active ? "bg-cobalt-tint shadow-[inset_3px_0_0_0_#1D4ED8]" : ""
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <span className="num-badge">L{q.limitationIndex + 1}</span>
                          <span className="mono-cell text-ink">{q.citation}</span>
                        </span>
                        <span
                          className={`chip ${
                            !shown
                              ? "text-slate"
                              : ok
                                ? "chip-ok"
                                : "chip-bad"
                          }`}
                        >
                          {!shown
                            ? "checking…"
                            : `${q.verification.status} ${q.verification.ratio.toFixed(3)}`}
                        </span>
                      </div>
                      <p className="mt-1.5 truncate font-mono text-[12px] text-slate">
                        {q.text.slice(0, 120)}
                        {q.text.length > 120 ? "…" : ""}
                      </p>
                      {shown && !ok && (
                        <p className="mt-1.5 border-l-2 border-crimson pl-2 text-[12px] leading-snug text-crimson">
                          {q.verification.reason}
                        </p>
                      )}
                      {lim && active && (
                        <p className="mt-1.5 text-[12px] leading-snug text-ink-soft">
                          <span className="mono-label text-slate">reads on </span>
                          {lim.text.slice(0, 140)}
                          {lim.text.length > 140 ? "…" : ""}
                        </p>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* source pane */}
            <div className="border-t border-hairline">
              <div className="mono-label flex flex-wrap items-center justify-between gap-2 bg-slate/5 px-4 py-2 text-slate">
                <span>
                  {activeCand ? `${activeCand.shortTitle} · ${activeCand.docId}` : "no source"}
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <span className="chip">{activeCand?.source}</span>
                  <span className="chip">{activeCand?.lang}</span>
                  <span className="chip">{activeCand?.pubDate ?? "UNVERIFIED"}</span>
                  <span
                    className={`chip ${
                      activeCand?.status === "ELIGIBLE"
                        ? "chip-ok"
                        : activeCand?.status === "QUARANTINED"
                          ? "chip-warn"
                          : "chip-bad"
                    }`}
                  >
                    {activeCand?.status}
                  </span>
                </span>
                <button
                  onClick={() => void runIngest()}
                  disabled={ingestBusy || !activeCand}
                  className="mono-label border border-hairline px-2 py-1 text-slate transition-colors duration-150 hover:border-cobalt hover:text-cobalt disabled:opacity-50"
                >
                  {ingestBusy ? "hashing…" : "ingest + re-verify"}
                </button>
              </div>

              {ingest && ingest.docId === activeCand?.docId && (
                <div
                  className={`border-b border-hairline px-4 py-2.5 ${
                    ingest.flippedCount > 0 ? "bg-crimson-tint" : "bg-emerald-tint"
                  }`}
                >
                  <div className="mono-label flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={ingest.flippedCount > 0 ? "text-crimson" : "text-emerald"}
                    >
                      {ingest.mode} · {ingest.charCount.toLocaleString("en-US")} chars
                    </span>
                    <span className="text-slate">{ingest.flippedCount} verdict(s) flipped</span>
                  </div>
                  <p className="mt-1 break-all font-mono text-[11.5px] text-ink">
                    sha256 {ingest.sha256 || "—"}
                  </p>
                  <p
                    className={`mt-1 text-[12.5px] leading-snug ${
                      ingest.flippedCount > 0 ? "text-crimson" : "text-ink-soft"
                    }`}
                  >
                    {ingest.note}
                  </p>
                </div>
              )}

              <div className="px-4 py-4">
                <p className="mono-label mb-2 text-slate">
                  {activeQuoteObj ? activeQuoteObj.citation : "select a quotation"}
                </p>
                <div className="ruled max-h-[220px] overflow-y-auto border border-hairline bg-white p-3">
                  {activeQuoteObj && activeCand ? (
                    activeQuoteObj.verification.status === "VERIFIED" &&
                    activeQuoteObj.span.match ? (
                      <p className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[28px] text-ink">
                        {activeQuoteObj.span.before}
                        <mark className="bg-[#FDE68A] px-0.5 text-ink">
                          {activeQuoteObj.span.match}
                        </mark>
                        {activeQuoteObj.span.after}
                      </p>
                    ) : (
                      <div>
                        <p className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[28px] text-slate">
                          {activeCand.rawText}
                        </p>
                        <p className="mt-3 border-l-2 border-crimson bg-crimson-tint p-2 font-mono text-[12px] leading-relaxed text-crimson">
                          refused: “{activeQuoteObj.text}”
                          <br />
                          {activeQuoteObj.verification.reason}
                        </p>
                      </div>
                    )
                  ) : (
                    <p className="font-mono text-[12.5px] text-slate">—</p>
                  )}
                </div>

                {activeCand?.proof && (
                  <div className="mt-3 border border-hairline bg-[#0F172A] p-3">
                    <p className="mono-label text-[#93C5FD]">archival proof · immutable</p>
                    <p className="mt-1.5 break-all font-mono text-[11.5px] leading-relaxed text-white">
                      {activeCand.proof.permalink}
                    </p>
                    <div className="mono-label mt-2 grid gap-1 text-[#94A3B8] sm:grid-cols-2">
                      <span>capture {activeCand.proof.captureTimestamp}</span>
                      <span>http {activeCand.proof.httpStatus}</span>
                      <span>pdf created {activeCand.proof.pdfCreationDate ?? "n/a (html)"}</span>
                      <span>pdf mod {activeCand.proof.pdfModDate ?? "n/a (html)"}</span>
                      {activeCand.proof.digest && (
                        <span className="sm:col-span-2 break-all">
                          cdx digest {activeCand.proof.digest}
                        </span>
                      )}
                      <span className="sm:col-span-2 break-all">
                        sha256 {activeCand.proof.sha256}
                      </span>
                    </div>
                  </div>
                )}

                {!activeCand?.proof && activeCand?.rawText && (
                  <div className="mt-3">
                    <p className="mono-label text-slate">raw source text · stored for verification</p>
                    <p className="mt-1 max-h-[120px] overflow-y-auto whitespace-pre-wrap break-words border-l-2 border-hairline pl-3 font-mono text-[12px] leading-relaxed text-slate">
                      {activeCand.rawText}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* SSE log */}
          <div className="border-t border-hairline bg-[#0F172A] px-4 py-3">
            <div className="mono-label mb-2 flex items-center justify-between text-[#94A3B8]">
              <span>
                pipeline stream · sse
                {jobs.length > 0
                  ? ` · ${jobs.length} run${jobs.length === 1 ? "" : "s"} · last ${jobs[0].status} ${jobs[0].progress}%`
                  : " · no persisted runs yet"}
              </span>
              <button
                onClick={runHunt}
                disabled={streaming}
                className="mono-label border border-[#334155] px-2 py-1 text-[#CBD5E1] transition-colors duration-150 hover:border-cobalt hover:text-white disabled:opacity-50"
              >
                {streaming ? "streaming…" : "start"}
              </button>
            </div>
            <div className="h-[132px] overflow-y-auto font-mono text-[11.5px] leading-relaxed">
              {log.length === 0 ? (
                <p className="text-[#475569]">
                  ▸ idle — press start to stream intake, law, claims, dedup, retrieval, ranking,
                  gates, verification and solve
                </p>
              ) : (
                log.map((l, i) => (
                  <p
                    key={i}
                    className={
                      l.level === "ok"
                        ? "text-[#6EE7B7]"
                        : l.level === "warn"
                          ? "text-[#FCD34D]"
                          : l.level === "err"
                            ? "text-[#FCA5A5]"
                            : "text-[#93C5FD]"
                    }
                  >
                    <span className="text-[#475569]">{l.t} </span>
                    {l.m}
                  </p>
                ))
              )}
              {streaming && <p className="text-[#93C5FD]"><span className="caret">▌</span></p>}
            </div>
          </div>
        </section>

        {/* RIGHT — matrix + solver */}
        <section className="bg-white">
          <div className="mono-label flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3 text-slate">
            <span>coverage matrix · click a cell to override</span>
            <span className="flex items-center gap-2">
              <button
                onClick={toggleCoverageMode}
                disabled={solving}
                className={`mono-label border px-2 py-1 transition-colors duration-150 ${
                  coverageMode === "ir"
                    ? "border-cobalt bg-cobalt text-white"
                    : "border-hairline text-slate hover:border-cobalt hover:text-cobalt"
                }`}
                title="Switch between baseline and deterministic IR-derived C_{i,j}"
              >
                {coverageMode === "ir" ? "ir auto-derived ✓" : "auto-derive ir"}
              </button>
              <button
                onClick={resetOverrides}
                className="mono-label text-cobalt hover:underline"
                disabled={overrides.length === 0}
              >
                reset {overrides.length || ""}
              </button>
            </span>
          </div>

          <div className="max-h-[42vh] overflow-auto px-3 py-3">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="mono-label sticky left-0 z-10 bg-white px-1 pb-2 text-left text-slate">
                    ref
                  </th>
                  {analysis.limitations.map((l) => (
                    <th key={l.index} className="px-0.5 pb-2 align-bottom">
                      <span className="mono-label text-slate">L{l.index + 1}</span>
                      <span className="tnum mt-0.5 block font-mono text-[9px] text-hairline-strong">
                        {l.weight.toFixed(2)}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {eligible.map((c) => {
                  const win = combo?.refIds.includes(c.id);
                  return (
                    <tr key={c.id} className={win ? "bg-cobalt-tint" : undefined}>
                      <th
                        className={`mono-cell sticky left-0 z-10 max-w-[104px] truncate bg-white pr-2 text-left font-normal ${
                          win ? "bg-[#EFF4FF] text-cobalt" : "text-ink"
                        }`}
                        title={`${c.shortTitle} — ${c.citation}`}
                      >
                        {c.shortTitle}
                      </th>
                      {analysis.limitations.map((l) => {
                        const v = cellValue(c.id, l.index);
                        const manual = overrides.some(
                          (o) => o.refId === c.id && o.limitationIndex === l.index,
                        );
                        return (
                          <td key={l.index} className="p-0.5 text-center">
                            <button
                              onMouseEnter={() =>
                                setInspectedCell({ refId: c.id, limitationIndex: l.index })
                              }
                              onFocus={() =>
                                setInspectedCell({ refId: c.id, limitationIndex: l.index })
                              }
                              onClick={() => {
                                setInspectedCell({ refId: c.id, limitationIndex: l.index });
                                toggleCell(c.id, l.index, v);
                              }}
                              title={`${c.shortTitle} → L${l.index + 1} = ${v.toFixed(2)}${
                                manual ? " (manual)" : ""
                              }`}
                              className={`tnum flex h-8 w-full items-center justify-center border font-mono text-[10px] transition-transform duration-150 hover:scale-[1.08] ${
                                manual ? "border-cobalt" : "border-transparent"
                              }`}
                              style={cellStyle(v)}
                            >
                              {v >= TAU ? v.toFixed(2) : v > 0 ? v.toFixed(2) : "·"}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                {eligible.length === 0 && (
                  <tr>
                    <td colSpan={analysis.limitations.length + 1} className="py-6 text-center">
                      <p className="mono-label text-crimson">no eligible references</p>
                      <p className="mt-1 text-[12.5px] text-slate">
                        Every candidate was disqualified by the dedup or date gate.
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            <div className="mono-label mt-3 flex flex-wrap items-center gap-3 text-slate">
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3" style={{ backgroundColor: "rgba(4,120,87,0.85)" }} />
                ≥ τ taught
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3" style={{ backgroundColor: "rgba(148,163,184,0.25)" }} />
                below τ
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 border border-cobalt" />
                manual override
              </span>
            </div>

            {(() => {
              const target =
                inspectedCell ??
                (eligible[0] ? { refId: eligible[0].id, limitationIndex: 0 } : null);
              const cc = target
                ? analysis.computedCells?.find(
                    (x) =>
                      x.refId === target.refId && x.limitationIndex === target.limitationIndex,
                  )
                : undefined;
              const cand = target ? eligible.find((x) => x.id === target.refId) : undefined;
              if (!cc || !cand) return null;
              return (
                <div className="mt-3 border border-hairline bg-canvas p-2.5">
                  <div className="mono-label flex flex-wrap items-center justify-between gap-2 text-slate">
                    <span>
                      ir provenance · {cand.shortTitle} → L{cc.limitationIndex + 1}
                    </span>
                    <span className="tnum text-ink">
                      ir {cc.irScore.toFixed(2)} · lex {cc.lexicalRecall.toFixed(2)} · dense{" "}
                      {cc.denseCosine.toFixed(2)}
                      {cc.quoteVerified ? " · quote ✓" : cc.quoteRefused ? " · quote refused" : ""}
                    </span>
                  </div>
                  {cc.matchedTerms.length > 0 && (
                    <p className="mono-label mt-1.5 text-cobalt">
                      matched: {cc.matchedTerms.join(" · ")}
                    </p>
                  )}
                  <p className="mt-1 line-clamp-2 font-mono text-[11px] leading-snug text-ink-soft">
                    {cc.bestSnippet}
                  </p>
                </div>
              );
            })()}
          </div>

          {/* solver panel */}
          <div className="border-t border-hairline px-4 py-4">
            <div className="mono-label flex items-center justify-between text-slate">
              <span>exact integer programme</span>
              <span>{report.method} · {report.nodesEvaluated} nodes</span>
            </div>

            <div className="mt-3 border border-hairline p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="mono-label text-slate">§102 · best single reference</p>
                  <p className="mt-1 font-mono text-[15px] text-ink">
                    {anticipation ? anticipation.shortTitle : "—"}
                  </p>
                  <p className="tnum mt-1 font-mono text-[12px] text-slate">
                    weighted {anticipation?.weightedCoverage.toFixed(3)} + bonus{" "}
                    {anticipation?.bonus.toFixed(3)} = {anticipation?.score.toFixed(3)}
                  </p>
                  <p className="mt-1.5 text-[12.5px] leading-snug text-ink-soft">
                    {anticipation?.anticipates
                      ? `Anticipates every one of the ${anticipation.binaryTotal} limitations.`
                      : anticipation
                        ? `Does not anticipate — ${anticipation.gaps.length} gap(s): ${anticipation.gaps
                            .map((g) => `L${g + 1}`)
                            .join(", ")}`
                        : "no reference available"}
                  </p>
                </div>
                {anticipation?.anticipates && (
                  <Stamp
                    key={`s102-${stampKey}`}
                    line1="§102 anticipation"
                    line2="100% weighted"
                    tone="crimson"
                    className="h-[86px] w-[210px] shrink-0"
                  />
                )}
              </div>
            </div>

            <div className="mt-3 border border-hairline p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="mono-label text-slate">§103 · optimal combination</p>
                  <p className="mt-1 font-mono text-[15px] text-ink">
                    {combo ? combo.shortTitles.join(" + ") : "—"}
                  </p>
                  <p className="tnum mt-1 font-mono text-[12px] text-slate">
                    weighted {combo?.weightedCoverage.toFixed(3)} · motivation{" "}
                    {combo?.motivation.toFixed(3)} · k={combo?.size}
                  </p>
                  <p className="mt-1.5 text-[12.5px] leading-snug text-ink-soft">
                    {combo?.fullCoverage
                      ? "Closes every binary limitation of claim 1."
                      : combo
                        ? `Still open: ${combo.gaps.map((g) => `L${g + 1}`).join(", ")}`
                        : "no combination available"}
                  </p>
                </div>
                {combo?.fullCoverage && (
                  <Stamp
                    key={`s103-${stampKey}`}
                    line1="§103 obviousness"
                    line2="100% weighted"
                    tone="cobalt"
                    className="h-[86px] w-[210px] shrink-0"
                  />
                )}
              </div>
            </div>

            <div className="mono-label mt-3 space-y-1 text-slate">
              <p className="break-words">obj: {report.objective}</p>
              <p>
                τ={report.tau} · gap weight {report.gapWeight.toFixed(3)} ·{" "}
                {analysis.stats.coverageCells} cells
              </p>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-px bg-hairline sm:grid-cols-4 xl:grid-cols-2">
              {[
                [String(analysis.stats.eligible), "eligible"],
                [String(analysis.stats.disqualified), "disqualified"],
                [String(analysis.stats.quarantined), "quarantined"],
                [String(analysis.stats.rejected), "after cutoff"],
              ].map(([v, k]) => (
                <div key={k} className="bg-white px-2 py-2">
                  <p className="tnum font-mono text-[17px] text-ink">{v}</p>
                  <p className="mono-label text-slate">{k}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* disqualified ledger */}
      <section className="border-t border-hairline bg-white px-4 py-8 md:px-6">
        <div className="mono-label mb-3 text-slate">disqualification register · dedup gate</div>
        <ul className="ledger">
          {analysis.candidates
            .filter((c) => c.status !== "ELIGIBLE")
            .map((c) => (
              <li key={c.id} className="ledger-row flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <span className="num-badge">{c.docId}</span>
                  <span className="mono-cell ml-2 text-ink">{c.title}</span>
                  <p className="mt-1 text-[12.5px] text-slate">
                    {c.disqual.disqualified ? c.disqual.reason : c.gate.reason}
                    {c.disqual.matchedRef ? ` → ${c.disqual.matchedRef}` : ""}
                  </p>
                </div>
                <span
                  className={`chip ${
                    c.status === "DISQUALIFIED"
                      ? "chip-bad"
                      : c.status === "QUARANTINED"
                        ? "chip-warn"
                        : "chip-bad"
                  }`}
                >
                  {c.status}
                </span>
              </li>
            ))}
        </ul>
      </section>
    </div>
  );
}

function now(): string {
  return new Date().toISOString().slice(11, 19);
}
