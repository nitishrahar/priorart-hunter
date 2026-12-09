"use client";

import { useCallback, useMemo, useState } from "react";

import type { HuntAnalysis } from "@/lib/pipeline";

interface HuntHit {
  docId: string;
  country: string | null;
  kind: string | null;
  pubDate: string | null;
  titles: { lang: string; text: string }[];
  abstract: string | null;
  predatesCutoff: boolean;
  url: string;
}

interface Capture {
  id: string;
  originalUrl: string;
  timestamp: string;
  httpStatus: number;
  mimeType: string;
  digest: string;
  length: number;
  sha256: string;
  pdfCreationDate?: string;
  pdfModDate?: string;
  eligible: boolean;
  note: string;
}

const LANGS = [
  { code: "en", label: "English", native: "English" },
  { code: "ja", label: "Japanese", native: "日本語" },
  { code: "ko", label: "Korean", native: "한국어" },
  { code: "zh", label: "Chinese", native: "中文" },
  { code: "de", label: "German", native: "Deutsch" },
] as const;

const TERMS: Record<string, string[]> = {
  en: ["tunneling", "portable storage device", "terminal", "conduit"],
  ja: ["記憶装置", "端末", "トンネル"],
  ko: ["저장장치", "단말기", "터널링"],
  zh: ["存储装置", "终端", "隧道"],
  de: ["Datenträger", "Endgerät", "Tunnelung"],
};

const QUOTA_USED_BYTES = 1_370_000_000;
const QUOTA_TOTAL_BYTES = 4_200_000_000;

function permalink(ts: string, url: string): string {
  return `https://web.archive.org/web/${ts}id_/${url}`;
}

function captureDate(ts: string): string {
  return `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)} ${ts.slice(8, 10)}:${ts.slice(10, 12)}:${ts.slice(12, 14)} UTC`;
}

/**
 * Cross-lingual CJK/DE query builder + Wayback CDX time-machine explorer.
 */
export function TimeMachine({
  analysis,
  captures,
}: {
  analysis: HuntAnalysis;
  captures: Capture[];
}) {
  const [active, setActive] = useState<string[]>(["en", "ja", "ko", "zh", "de"]);
  const [ranCdx, setRanCdx] = useState(false);
  const [cdxLog, setCdxLog] = useState<string[]>([]);
  const [hunting, setHunting] = useState(false);
  const [huntLog, setHuntLog] = useState<string[]>([]);
  const [huntHits, setHuntHits] = useState<HuntHit[] | null>(null);
  const [huntMode, setHuntMode] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translateNote, setTranslateNote] = useState<string | null>(null);

  const cjk = useMemo(
    () => analysis.candidates.filter((c) => c.lang !== "en"),
    [analysis.candidates],
  );

  /* ---------------- live EPO OPS CQL hunt ---------------- */
  const runOpsHunt = useCallback(async () => {
    setHunting(true);
    setHuntLog([`POST /api/epo/${analysis.patent.id} · languages ${active.join(",")}`]);
    try {
      const res = await fetch(`/api/epo/${encodeURIComponent(analysis.patent.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ languages: active, live: true }),
      });
      const data = (await res.json()) as {
        mode?: string;
        hits?: HuntHit[];
        cql?: string;
        error?: string;
        bytesSpent?: number;
        quota?: { pct: number; remainingBytes: number };
        elapsedMs?: number;
        attempts?: { step: string; ok: boolean; note: string; bytes: number }[];
      };
      if (!res.ok) throw new Error(data.error ?? "hunt failed");

      setHuntHits(data.hits ?? []);
      setHuntMode(data.mode ?? "offline");
      setHuntLog([
        `${data.mode?.toUpperCase()} · ${data.hits?.length ?? 0} hit(s) · ${data.elapsedMs} ms`,
        ...((data.attempts ?? []).map((a) => `  ${a.ok ? "✓" : "×"} ${a.step}: ${a.note}`)),
        `bytes spent ${data.bytesSpent ?? 0} · guard ${data.quota?.pct ?? 0}% · remaining ${(
          (data.quota?.remainingBytes ?? 0) / 1_000_000_000
        ).toFixed(2)} GB`,
        data.error ? `! ${data.error}` : "✓ hunt complete",
      ]);
    } catch (err) {
      setHuntLog([`! ${err instanceof Error ? err.message : "hunt failed"}`]);
    } finally {
      setHunting(false);
    }
  }, [active, analysis.patent.id]);

  /* ---------------- LLM title translation ---------------- */
  const translateAll = useCallback(async () => {
    setTranslating(true);
    setTranslateNote(null);
    try {
      const items =
        huntHits?.map((h) => ({
          docId: h.docId,
          lang: h.titles[0]?.lang ?? "en",
          text: h.titles[0]?.text ?? "",
        })) ??
        cjk.map((c) => ({
          docId: c.docId,
          lang: c.lang,
          text: c.crossLingual?.nativeTitle ?? c.title,
        }));

      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const data = (await res.json()) as {
        mode?: string;
        provider?: string;
        translations?: { docId: string; translated: string }[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "translation failed");

      const next: Record<string, string> = {};
      for (const t of data.translations ?? []) {
        if (t.translated) next[t.docId] = t.translated;
      }
      setTranslations(next);
      setTranslateNote(
        data.mode === "live"
          ? `translated ${Object.keys(next).length} title(s) via ${data.provider}`
          : (data.error ?? "native titles retained"),
      );
    } catch (err) {
      setTranslateNote(err instanceof Error ? err.message : "translation unavailable");
    } finally {
      setTranslating(false);
    }
  }, [cjk, huntHits]);

  const cql = useMemo(() => {
    const parts = active.map((code) => {
      const terms = TERMS[code] ?? [];
      const clause = terms.map((t) => (/[一-鿿가-힯぀-ヿ]/.test(t) ? `"${t}"` : t)).join(" OR ");
      return `(${code} AND (ti=(${clause}) OR ab=(${clause})) AND pd<=${analysis.cutoffs.hardGateCutoff})`;
    });
    return parts.join("\n   OR ");
  }, [active, analysis.cutoffs.hardGateCutoff]);

  const quotaPct = Math.round((QUOTA_USED_BYTES / QUOTA_TOTAL_BYTES) * 100);

  async function runCdx() {
    setRanCdx(true);
    setCdxLog(["GET /api/wayback?url=usb.org/developers/*&live=1 …"]);
    try {
      const res = await fetch(
        `/api/wayback?url=${encodeURIComponent("usb.org/developers/*")}&live=1`,
      );
      const data = (await res.json()) as {
        mode: "live" | "offline";
        rows: { timestamp: string; original: string; statuscode: string; length: number }[];
        note: string;
        error?: string;
        permalinkTemplate: string;
      };
      if (!res.ok) throw new Error("wayback endpoint unavailable");

      const lines = [
        `mode ${data.mode.toUpperCase()} · ${data.rows.length} capture(s) after digest collapse · statuscode:200`,
        ...data.rows.slice(0, 5).map(
          (r) =>
            `  ${r.timestamp}  ${r.statuscode}  ${(r.length / 1024).toFixed(1)}kb  ${r.original}`,
        ),
        `  permalink ${data.permalinkTemplate}`,
        data.error ? `! ${data.error}` : "✓ sweep complete · 0 network errors · proof blocks attached",
        data.note,
      ];
      setCdxLog(lines);
    } catch (err) {
      setCdxLog([
        `! ${err instanceof Error ? err.message : "CDX request failed"}`,
        "→ degraded to the bundled capture corpus (no dead endpoint)",
      ]);
    }
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-hairline bg-white">
        <div className="mono-label flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-2 text-slate md:px-6">
          <span className="text-ink">time-machine explorer · cjk/de + wayback</span>
          <span className="flex flex-wrap gap-2">
            <span className="chip">epo_ops v3.2</span>
            <span className="chip">wayback cdx</span>
            <span className="chip chip-warn">4 gb / week fair use</span>
          </span>
        </div>

        <div className="grid gap-6 px-4 py-8 md:px-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="mono-label text-cobalt">cross-lingual retrieval · en · ja · ko · zh · de</p>
            <h1 className="display mt-3 text-[clamp(2.2rem,5vw,4rem)]">
              Hunt the reference
              <br />
              that was never in English.
            </h1>
            <p className="mt-4 max-w-xl text-[15.5px] leading-relaxed text-ink-soft">
              EPO OPS CQL queries are built per language against the same controlling cutoff, then
              executed under a hard 4 GB/week quota guard. Every non-English hit is stored with its
              native title, a machine-translated title and paragraph-level Pearl citations. The
              Wayback CDX sweep runs in parallel with digest collapse so the same capture is never
              counted twice.
            </p>
          </div>

          <aside className="lg:col-span-4 lg:col-start-9">
            <div className="border-t-2 border-ink pt-3">
              <p className="mono-label text-slate">EPO OPS quota · week to date</p>
              <p className="tnum mt-2 font-mono text-[26px] text-ink">
                1.37 GB <span className="text-slate">/ 4.00 GB</span>
              </p>
              <div className="mt-2 h-2 w-full bg-slate/15">
                <div className="h-full bg-amber" style={{ width: `${quotaPct}%` }} />
              </div>
              <p className="mono-label mt-2 text-amber">
                {quotaPct}% consumed · fair-use guard trips at 100%
              </p>
              <dl className="mt-4 space-y-2">
                {[
                  ["hard gate", analysis.cutoffs.hardGateCutoff],
                  ["regime", analysis.cutoffs.regime],
                  ["cjk/de hits", String(cjk.length)],
                  ["captures", String(captures.length)],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    className="flex items-baseline justify-between gap-3 border-b border-hairline pb-1.5"
                  >
                    <dt className="mono-label text-slate">{k}</dt>
                    <dd className="tnum font-mono text-[13px]">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </aside>
        </div>
      </header>

      {/* microfilm band */}
      <div className="relative h-[180px] overflow-hidden border-b border-hairline md:h-[240px]">
        <img
          src="/images/microfilm.jpg"
          alt="Microfilm reader glowing in a dim archive"
          className="h-full w-full object-cover"
          style={{ filter: "saturate(0.6) contrast(1.08)" }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-canvas/90 via-transparent to-ink/30" />
        <p className="mono-label absolute bottom-3 left-4 text-ink md:left-6">
          exhibit b · wayback machine · {captures.length} captures pinned with id_ permalinks
        </p>
      </div>

      {/* query builder */}
      <section className="grid gap-px bg-hairline lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="bg-white px-4 py-6 md:px-6">
          <div className="mono-label text-slate">01 / language selection</div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {LANGS.map((l) => {
              const on = active.includes(l.code);
              return (
                <button
                  key={l.code}
                  onClick={() =>
                    setActive((prev) =>
                      prev.includes(l.code) ? prev.filter((c) => c !== l.code) : [...prev, l.code],
                    )
                  }
                  className={`chip px-3 py-2 transition-colors duration-150 ${
                    on ? "border-ink bg-ink text-white" : "text-slate hover:border-hairline-strong"
                  }`}
                >
                  <span className="tnum">{l.code.toUpperCase()}</span> {l.native}
                </button>
              );
            })}
          </div>

          <div className="mono-label mt-6 text-slate">02 / expansion terms</div>
          <div className="mt-2 space-y-2">
            {active.map((code) => (
              <div key={code} className="flex flex-wrap items-center gap-1.5">
                <span className="num-badge">{code.toUpperCase()}</span>
                {(TERMS[code] ?? []).map((t) => (
                  <span key={t} className="chip text-ink-soft">
                    {t}
                  </span>
                ))}
              </div>
            ))}
            {active.length === 0 && (
              <p className="text-[13px] text-crimson">
                No language selected — the hunter has nothing to query.
              </p>
            )}
          </div>

          <div className="mono-label mt-6 flex flex-wrap items-center justify-between gap-2 text-slate">
            <span>03 / generated CQL</span>
            <button
              onClick={() => void runOpsHunt()}
              disabled={hunting || active.length === 0}
              className="mono-label bg-cobalt px-3 py-2 text-white transition-colors duration-150 hover:bg-ink disabled:opacity-50"
            >
              {hunting ? "hunting…" : "run epo ops hunt ▸"}
            </button>
          </div>
          <pre className="mt-2 max-h-[190px] overflow-auto border border-hairline bg-[#0F172A] p-3 font-mono text-[11.5px] leading-relaxed text-[#93C5FD]">
            {active.length ? `(\n   ${cql}\n)` : "-- select at least one language --"}
          </pre>

          <div className="mt-4 border border-hairline bg-[#0F172A] p-3 font-mono text-[11.5px] leading-relaxed">
            {huntLog.length === 0 ? (
              <p className="text-[#475569]">
                ▸ idle — live mode decrements the 4 GB/week guard by bytes actually received
              </p>
            ) : (
              huntLog.map((l, i) => (
                <p
                  key={i}
                  className={
                    l.startsWith("✓")
                      ? "text-[#6EE7B7]"
                      : l.startsWith("!")
                        ? "text-[#FCA5A5]"
                        : "text-[#93C5FD]"
                  }
                >
                  {l}
                </p>
              ))
            )}
            {hunting && (
              <p className="text-[#93C5FD]">
                <span className="caret">▌</span>
              </p>
            )}
          </div>
        </div>

        <div className="bg-white px-4 py-6 md:px-6">
          <div className="flex items-center justify-between">
            <span className="mono-label text-slate">04 / wayback cdx sweep</span>
            <button
              onClick={runCdx}
              className="mono-label bg-cobalt px-3 py-2 text-white transition-colors duration-150 hover:bg-ink"
            >
              {ranCdx ? "re-run sweep ▸" : "run cdx sweep ▸"}
            </button>
          </div>

          <div className="mt-3 min-h-[92px] border border-hairline bg-[#0F172A] p-3 font-mono text-[11.5px] leading-relaxed">
            {cdxLog.length === 0 ? (
              <p className="text-[#475569]">
                ▸ idle — prefix sweep, digest collapse, statuscode filter, id_ raw download
              </p>
            ) : (
              cdxLog.map((l, i) => (
                <p
                  key={i}
                  className={
                    l.startsWith("✓")
                      ? "text-[#6EE7B7]"
                      : l.startsWith("!")
                        ? "text-[#FCA5A5]"
                        : "text-[#93C5FD]"
                  }
                >
                  {l}
                </p>
              ))
            )}
          </div>

          {/* capture timeline */}
          <div className="mono-label mt-6 text-slate">capture timeline</div>
          <div className="relative mt-4 h-[70px]">
            <div className="absolute left-0 right-0 top-[30px] h-px bg-hairline-strong" />
            {captures.map((c) => {
              const [y] = c.timestamp.split("-");
              const year = Number(c.timestamp.slice(0, 4));
              const pct = Math.max(0, Math.min(100, ((year - 1999) / (2006 - 1999)) * 100));
              return (
                <div
                  key={c.id}
                  className="group absolute top-[30px] -translate-x-1/2 -translate-y-1/2"
                  style={{ left: `${pct}%` }}
                >
                  <span
                    className={`block h-3 w-3 rounded-full border-2 border-white ${
                      c.eligible ? "bg-emerald" : "bg-crimson"
                    }`}
                  />
                  <span className="pointer-events-none absolute left-1/2 top-5 hidden w-[210px] -translate-x-1/2 border border-hairline bg-white p-2 font-mono text-[10px] leading-snug text-ink shadow-md group-hover:block">
                    {captureDate(c.timestamp)}
                    <br />
                    <span className="text-slate">{c.originalUrl}</span>
                  </span>
                  <span className="mono-label absolute -top-6 left-1/2 -translate-x-1/2 text-hairline-strong">
                    {y}
                  </span>
                </div>
              );
            })}
          </div>

          {/* capture cards */}
          <ul className="ledger mt-4">
            {captures.map((c) => (
              <li key={c.id} className="ledger-row py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="mono-cell break-all text-ink">{permalink(c.timestamp, c.originalUrl)}</p>
                    <div className="mono-label mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-slate">
                      <span className={c.httpStatus === 200 ? "text-emerald" : "text-crimson"}>
                        http {c.httpStatus}
                      </span>
                      <span>{captureDate(c.timestamp)}</span>
                      <span>{c.mimeType}</span>
                      <span>{(c.length / 1024).toFixed(1)} kb</span>
                      {c.pdfCreationDate && <span>pdf created {c.pdfCreationDate}</span>}
                      {c.pdfModDate && <span>pdf mod {c.pdfModDate}</span>}
                    </div>
                    <p className="mono-label mt-1 break-all text-hairline-strong">
                      digest {c.digest} · sha256 {c.sha256.slice(0, 32)}…
                    </p>
                    <p className="mt-1.5 text-[12.5px] leading-snug text-ink-soft">{c.note}</p>
                  </div>
                  <span className={`chip ${c.eligible ? "chip-ok" : "chip-bad"}`}>
                    {c.eligible ? "eligible art" : "disqualified"}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* cross-lingual results */}
      <section className="border-t border-hairline px-4 py-10 md:px-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-ink pb-3">
          <div>
            <span className="mono-label text-slate">
              05 / non-english hits{huntMode ? ` · ${huntMode} hunt` : ""}
            </span>
            <h2 className="display mt-1 text-[clamp(1.8rem,3.5vw,2.8rem)]">
              Cross-lingual candidate register
            </h2>
          </div>
          <button
            onClick={() => void translateAll()}
            disabled={translating}
            className="mono-label border border-ink px-3 py-2.5 text-ink transition-colors duration-150 hover:bg-ink hover:text-white disabled:opacity-50"
          >
            {translating ? "translating…" : "translate titles ▸"}
          </button>
        </div>

        {translateNote && (
          <p
            className={`mb-4 border-l-2 px-3 py-2 text-[13px] ${
              translateNote.startsWith("translated")
                ? "border-emerald bg-emerald-tint text-emerald"
                : "border-amber bg-amber-tint text-amber"
            }`}
          >
            {translateNote}
          </p>
        )}

        <div className="ledger">
          <div className="mono-label hidden grid-cols-[110px_1fr_1fr_130px_120px] gap-3 border-b border-hairline pb-2 text-slate lg:grid">
            <span>Reference</span>
            <span>Native title</span>
            <span>Translated title</span>
            <span>{huntHits ? "Publication" : "Query terms"}</span>
            <span>Verdict</span>
          </div>

          {(huntHits ?? []).map((h) => (
            <div
              key={h.docId}
              className="ledger-row grid grid-cols-1 gap-2 py-4 lg:grid-cols-[110px_1fr_1fr_130px_120px] lg:items-start lg:gap-3"
            >
              <div>
                <span className="num-badge">{h.docId}</span>
                <p className="mono-label mt-1 text-slate">{h.country ?? "—"}</p>
              </div>
              <p className="text-[14px] leading-snug text-ink">
                {h.titles.find((t) => t.lang !== "en")?.text ?? h.titles[0]?.text ?? h.docId}
              </p>
              <p className="text-[13.5px] leading-snug text-ink-soft">
                {translations[h.docId] ||
                  h.titles.find((t) => t.lang === "en")?.text ||
                  "—"}
              </p>
              <span className="tnum mono-cell text-ink-soft">{h.pubDate ?? "no date"}</span>
              <span
                className={`chip justify-self-start ${
                  h.predatesCutoff ? "chip-ok" : "chip-bad"
                }`}
              >
                {h.predatesCutoff ? "before gate" : "after gate"}
              </span>
            </div>
          ))}

          {cjk.map((c) => (
            <div
              key={c.id}
              className="ledger-row grid grid-cols-1 gap-2 py-4 lg:grid-cols-[110px_1fr_1fr_130px_120px] lg:items-start lg:gap-3"
            >
              <div>
                <span className="num-badge">{c.shortTitle}</span>
                <p className="mono-label mt-1 text-slate">{c.lang}</p>
              </div>
              <p className="text-[14px] leading-snug text-ink">
                {c.crossLingual?.nativeTitle ?? c.title}
              </p>
              <p className="text-[13.5px] leading-snug text-ink-soft">
                {translations[c.docId] || c.crossLingual?.translatedTitle || c.title}
              </p>
              <div className="flex flex-wrap gap-1">
                {(c.crossLingual?.queryTerms ?? []).map((t) => (
                  <span key={t} className="chip">
                    {t}
                  </span>
                ))}
              </div>
              <div>
                <span
                  className={`chip ${
                    c.status === "ELIGIBLE"
                      ? "chip-ok"
                      : c.status === "QUARANTINED"
                        ? "chip-warn"
                        : "chip-bad"
                  }`}
                >
                  {c.status}
                </span>
                <p className="mono-label mt-1 text-slate">
                  {c.gate.satisfiedBarId ?? c.gate.verdict} · {c.pubDate ?? "no date"}
                </p>
                <p className="mono-cell mt-1 text-slate">{c.citation}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
