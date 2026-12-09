"use client";

import { useEffect, useState } from "react";

import type { HuntAnalysis } from "@/lib/pipeline";

interface PearlEntry {
  limitationIndex: number;
  limitation: string;
  weight: number;
  reference: string;
  citation: string;
  quote: string;
  verification: { status: string; method: string; ratio: number; reason: string };
  archivalProof: unknown;
}

interface PearlPayload {
  generatedAt: string;
  entries: PearlEntry[];
  unresolved: { limitationIndex: number; limitation: string; reason: string }[];
  solution: { method: string; tau: number; nodesEvaluated: number; objective: string };
  audit: { algorithm: string; sha256: string; payloadBytes: number };
}

const RULES = [
  {
    form: "Issued US patent",
    pattern: "{ShortTitle} at Col. {col}, Ln. {start}-{end}",
    example: "567 Patent at Col. 3, Ln. 7-10",
  },
  {
    form: "Cross-column span",
    pattern: "{ShortTitle} at {col}:{start}-{col}:{end}",
    example: "Smith at 4:65-5:3",
  },
  {
    form: "Publication / foreign patent",
    pattern: "{ShortTitle} at Para. {para} · ¶¶ {start}-{end}",
    example: "KR-950 at Para. 0065",
  },
  {
    form: "Non-patent literature",
    pattern: "{ShortTitle} at pg. {page} · pg. {page}, Fig. {fig} · Sec. {sec}, pg. {page}",
    example: "802.11-1999 at pg. 4, Fig. 5",
  },
];

/** Pearl-ready claim chart builder: copy-paste JSON, .docx export, audit hash. */
export function ExportBuilder({ initial }: { initial: HuntAnalysis }) {
  const [payload, setPayload] = useState<PearlPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<"json" | "rules">("json");

  useEffect(() => {
    let alive = true;
    fetch(`/api/export/${encodeURIComponent(initial.patent.id)}?format=json`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`export failed (${r.status})`);
        return (await r.json()) as PearlPayload;
      })
      .then((d) => {
        if (alive) setPayload(d);
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : "export failed");
      });
    return () => {
      alive = false;
    };
  }, [initial.patent.id]);

  async function copy() {
    if (!payload) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Clipboard unavailable — use the .docx download instead.");
    }
  }

  return (
    <div className="grid gap-px bg-hairline xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      {/* ---- chart ---- */}
      <section className="bg-white px-4 py-6 md:px-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-ink pb-3">
          <div>
            <span className="mono-label text-slate">Pearl claim chart · claim 1</span>
            <h2 className="display mt-1 text-[clamp(1.7rem,3vw,2.4rem)]">
              Evidence rows, citation-exact
            </h2>
          </div>
          <span className="chip chip-ok">
            {payload?.entries.length ?? 0} verified rows
          </span>
        </div>

        <div className="ledger">
          <div className="mono-label hidden grid-cols-[64px_1fr_190px] gap-3 border-b border-hairline pb-2 text-slate lg:grid">
            <span>Limit.</span>
            <span>Verbatim support</span>
            <span>Citation</span>
          </div>

          {(payload?.entries ?? []).map((e) => (
            <div
              key={`${e.limitationIndex}-${e.reference}`}
              className="ledger-row grid grid-cols-1 gap-2 py-4 lg:grid-cols-[64px_1fr_190px] lg:gap-3"
            >
              <div>
                <span className="num-badge">L{e.limitationIndex + 1}</span>
                <p className="tnum mono-label mt-1 text-slate">w {e.weight.toFixed(3)}</p>
              </div>
              <div className="min-w-0">
                <p className="whitespace-pre-wrap break-words border-l-2 border-emerald bg-emerald-tint px-3 py-2 font-mono text-[12.5px] leading-relaxed text-ink">
                  {e.quote}
                </p>
                <p className="mt-1.5 text-[12.5px] leading-snug text-ink-soft">
                  {e.limitation.slice(0, 160)}
                  {e.limitation.length > 160 ? "…" : ""}
                </p>
                <p className="mono-label mt-1 text-slate">
                  {e.reference} · {e.verification.status} {e.verification.ratio} ·{" "}
                  {e.verification.method}
                </p>
              </div>
              <div>
                <p className="mono-cell text-cobalt">{e.citation}</p>
                {e.archivalProof ? (
                  <p className="mono-label mt-1 break-all text-emerald">wayback proof attached</p>
                ) : null}
              </div>
            </div>
          ))}

          {payload && payload.entries.length === 0 && (
            <div className="py-8 text-center">
              <p className="display text-2xl text-hairline-strong">Nothing verified yet</p>
              <p className="mt-2 text-[13.5px] text-slate">
                No quotation passed the 0.96 gate against the stored source documents.
              </p>
            </div>
          )}
        </div>

        {payload && payload.unresolved.length > 0 && (
          <div className="mt-6 border border-crimson/30 bg-crimson-tint p-4">
            <p className="mono-label text-crimson">
              unresolved limitations · {payload.unresolved.length}
            </p>
            <ul className="mt-2 space-y-2">
              {payload.unresolved.map((u) => (
                <li key={u.limitationIndex} className="text-[13px] leading-snug text-ink">
                  <span className="num-badge mr-2">L{u.limitationIndex + 1}</span>
                  {u.reason}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[12.5px] leading-relaxed text-ink-soft">
              PATROLL requires every limitation of the challenged claim to be addressed. Unresolved
              rows must be closed — by another reference or a corrected quotation — before the chart
              can be submitted.
            </p>
          </div>
        )}
      </section>

      {/* ---- payload ---- */}
      <section className="bg-white px-4 py-6 md:px-6">
        <div className="flex items-center gap-1 border-b border-ink pb-2">
          {(
            [
              ["json", "Pearl JSON"],
              ["rules", "Citation rules"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`mono-label px-3 py-2 transition-colors duration-150 ${
                tab === k ? "bg-ink text-white" : "text-slate hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "json" && (
          <div className="mt-4">
            <div className="flex flex-wrap gap-2">
              <button
                onClick={copy}
                disabled={!payload}
                className="mono-label bg-cobalt px-3 py-2 text-white transition-colors duration-150 hover:bg-ink disabled:opacity-50"
              >
                {copied ? "copied ✓" : "copy dossier json"}
              </button>
              <a
                href={`/api/export/${encodeURIComponent(initial.patent.id)}?format=docx`}
                className="mono-label border border-ink px-3 py-2 text-ink transition-colors duration-150 hover:bg-ink hover:text-white"
              >
                download .docx ▸
              </a>
              <a
                href={`/patent/${encodeURIComponent(initial.patent.pubNumber.replace(/\s+/g, ""))}`}
                className="mono-label border border-hairline px-3 py-2 text-slate transition-colors duration-150 hover:border-cobalt hover:text-cobalt"
              >
                seo dossier ▸
              </a>
            </div>

            {error && (
              <p className="mt-3 border-l-2 border-crimson bg-crimson-tint px-3 py-2 text-[13px] text-crimson">
                {error}
              </p>
            )}

            <pre className="mt-4 max-h-[440px] overflow-auto border border-hairline bg-[#0F172A] p-3 font-mono text-[11.5px] leading-relaxed text-[#93C5FD]">
              {payload ? JSON.stringify(payload, null, 2) : "loading payload…"}
            </pre>

            {payload && (
              <div className="mt-4 border border-hairline p-3">
                <p className="mono-label text-slate">audit · {payload.audit.algorithm}</p>
                <p className="mt-1 break-all font-mono text-[12px] text-cobalt">
                  {payload.audit.sha256}
                </p>
                <div className="mono-label mt-2 flex flex-wrap gap-x-4 gap-y-1 text-slate">
                  <span>{payload.audit.payloadBytes} bytes</span>
                  <span>{payload.solution.method}</span>
                  <span>τ {payload.solution.tau}</span>
                  <span>{payload.solution.nodesEvaluated} nodes</span>
                </div>
                <p className="mono-label mt-2 text-hairline-strong">generated {payload.generatedAt}</p>
              </div>
            )}
          </div>
        )}

        {tab === "rules" && (
          <ul className="ledger mt-4">
            {RULES.map((r) => (
              <li key={r.form} className="ledger-row py-4">
                <p className="mono-label text-slate">{r.form}</p>
                <p className="mt-1.5 font-mono text-[12.5px] text-ink-soft">{r.pattern}</p>
                <p className="mt-1.5 border-l-2 border-cobalt bg-cobalt-tint px-3 py-1.5 font-mono text-[12.5px] text-cobalt">
                  {r.example}
                </p>
              </li>
            ))}
            <li className="py-4">
              <p className="mono-label text-slate">Wayback NPL proof block</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
                Every Wayback citation must carry the immutable permalink
                <span className="mx-1 break-all font-mono text-[12px] text-ink">
                  web.archive.org/web/{"{YYYYMMDDHHMMSS}"}id_/{`{original_url}`}
                </span>
                , the HTTP 200 capture timestamp, PDF CreationDate/ModDate where applicable, and the
                local SHA-256 checksum of the retrieved bytes.
              </p>
            </li>
          </ul>
        )}
      </section>
    </div>
  );
}
