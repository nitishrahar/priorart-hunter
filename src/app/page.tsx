import { AlertsWorkspace } from "@/components/AlertsWorkspace";
import { BountyRadar } from "@/components/BountyRadar";
import { IntakeTerminal } from "@/components/IntakeTerminal";
import { RankPanel } from "@/components/RankPanel";
import { WatchPanel } from "@/components/WatchPanel";
import { loadConfig } from "@/lib/config";
import { listContests } from "@/lib/store";

export const dynamic = "force-dynamic";

const AX_MIN = Date.UTC(1998, 0, 1);
const AX_MAX = Date.UTC(2020, 0, 1);
const span = AX_MAX - AX_MIN;

const xOf = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return ((Date.UTC(y, m - 1, d) - AX_MIN) / span) * 100;
};

const MARKS: { iso: string; label: string; tone: "crimson" | "cobalt" | "amber" | "slate" }[] = [
  { iso: "2004-03-23", label: "Priority · hard gate", tone: "crimson" },
  { iso: "2016-09-22", label: "§102(b) bar", tone: "amber" },
  { iso: "2017-09-22", label: "US filing", tone: "cobalt" },
  { iso: "2019-08-27", label: "Grant", tone: "slate" },
];

const DOTS: { iso: string; ok: boolean; label: string }[] = [
  { iso: "1999-09-15", ok: true, label: "802.11-1999" },
  { iso: "1999-11-15", ok: true, label: "USB-MSC-1.0" },
  { iso: "2002-05-01", ok: false, label: "PC-World-02" },
  { iso: "2002-12-02", ok: false, label: "DiskOnKey" },
  { iso: "2003-11-28", ok: true, label: "KR-523" },
  { iso: "2004-01-30", ok: true, label: "RFC-3720" },
  { iso: "2004-03-05", ok: true, label: "CN-290" },
  { iso: "2004-02-19", ok: true, label: "JP-427" },
  { iso: "2018-04-12", ok: false, label: "JP-912" },
];

const GATES = [
  {
    n: "Gate 01",
    title: "Statutory date gate",
    body: "Effective filing date sets the regime: Pre-AIA before 2013-03-16, AIA after, EPC Art. 54(2)/(3) for UPC. References on or after the controlling cutoff are hard-rejected; references with no verifiable archival date are quarantined as UNVERIFIED_DATE and can never be ranked as winning art.",
    stat: "2004-03-23",
    statLabel: "controlling cutoff",
    tone: "crimson" as const,
  },
  {
    n: "Gate 02",
    title: "Deduplication & family disqualification",
    body: "Every cited reference on the face of the patent and every INPADOC family member is normalised — kind codes stripped, leading zeros collapsed — then disqualified automatically. The patent's own continuations cannot be used against it, and neither can the art the examiner already saw.",
    stat: "31",
    statLabel: "refs in disqualification set",
    tone: "cobalt" as const,
  },
  {
    n: "Gate 03",
    title: "Zero-tolerance verbatim quote gate",
    body: "No chart entry is marked VERIFIED unless the quotation is found in the stored source text — exact or whitespace-normalised — returning exact character offsets. Below a difflib ratio of 0.96 the entry is refused, shown in crimson, and the limitation stays open.",
    stat: "0.96",
    statLabel: "minimum similarity ratio",
    tone: "amber" as const,
  },
];

export default async function HomePage() {
  const config = loadConfig();
  const contests = await listContests();
  const openTotal = contests
    .filter((c) => c.status !== "AWARDED")
    .reduce((s, c) => s + c.bountyUsd, 0);

  return (
    <main className="min-h-screen">
      {/* ---------------- masthead ---------------- */}
      <header className="border-b border-hairline bg-white">
        <div className="mono-label flex flex-wrap items-center justify-between gap-4 border-b border-hairline px-4 py-2 text-slate md:px-8">
          <span className="flex items-center gap-2">
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-emerald" />
            engine online · connectors: uspto_odp · epo_ops v3.2 · wayback_cdx · google_patents
          </span>
          <span className="hidden sm:inline">
            llm_provider={config.llmProvider} · embedding_provider={config.embeddingProvider} ·{" "}
            {config.llmMode === "live" ? "llm live" : "$0 api cost"}
          </span>
        </div>

        <div className="grid gap-8 px-4 pb-10 pt-10 md:px-8 lg:grid-cols-12 lg:gap-6 lg:pb-14 lg:pt-16">
          <div className="lg:col-span-7">
            <p className="mono-label text-cobalt">
              Cross-lingual prior-art &amp; Wayback NPL invalidity engine
            </p>
            <h1 className="display mt-4 text-[clamp(3rem,8.5vw,7rem)]">
              Every claim has a date
              <br />
              it cannot cross.
            </h1>
            <p className="mt-6 max-w-xl text-[16.5px] leading-relaxed text-ink-soft">
              PriorArt-Hunter Pro runs the statutory date engine first, disqualifies the patent&apos;s
              own family and cited art, hunts EN/JP/KR/CN/DE references through EPO OPS and the
              Wayback CDX time-machine, refuses any quotation it cannot verify character-for-character,
              then solves the optimal §102 single reference and §103 combination by exact integer
              programming.
            </p>
            <div className="mt-7 flex flex-wrap gap-2">
              <a
                href="/hunt/US10397374B2"
                className="mono-label bg-ink px-4 py-3 text-white transition-colors duration-150 hover:bg-cobalt"
              >
                open claim-element workbench ▸
              </a>
              <a
                href="/patent/US10397374B2"
                className="mono-label border border-ink px-4 py-3 text-ink transition-colors duration-150 hover:bg-ink hover:text-white"
              >
                read the invalidity dossier
              </a>
            </div>
          </div>

          <aside className="lg:col-span-4 lg:col-start-9">
            <div className="border-t-2 border-ink pt-3">
              <p className="mono-label text-slate">Statutory basis in force</p>
              <dl className="mt-3 space-y-3">
                {[
                  ["Regime", "Pre-AIA · 35 U.S.C. §102"],
                  ["Effective filing date", "2004-03-23"],
                  ["Hard date gate", "2004-03-23"],
                  ["§102(b) one-year bar", "2016-09-22"],
                  ["EPC Art. 54(2)", "absolute novelty"],
                  ["Optimiser", "exact MILP · binary x,y"],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    className="flex items-baseline justify-between gap-3 border-b border-hairline pb-2"
                  >
                    <dt className="mono-label text-slate">{k}</dt>
                    <dd className="tnum font-mono text-[13px] text-ink">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-[13px] leading-relaxed text-slate">
                Featured matter: <span className="num-badge">US 10,397,374 B2</span> — IOENGINE, LLC,
                named in the PATROLL contest expiring 2026-11-21.
              </p>
            </div>
          </aside>
        </div>

        {/* hero band */}
        <div className="relative h-[240px] overflow-hidden border-t border-hairline md:h-[340px]">
          <img
            src="/images/archive-desk.jpg"
            alt="Archival reading-room desk with bound technical volumes and drafting sheets"
            className="h-full w-full object-cover object-center"
            style={{ filter: "saturate(0.72) contrast(1.04)" }}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-canvas/95 via-canvas/35 to-transparent" />
          <div className="grid-hairlines absolute inset-0 opacity-70" />
          <div className="absolute bottom-4 left-4 max-w-md md:left-8">
            <p className="mono-label text-ink">
              exhibit a · source corpus · reading room, docket binder open at claim 1
            </p>
          </div>
          <div className="absolute right-4 top-4 border border-ink/30 bg-white/85 px-3 py-2 backdrop-blur-sm md:right-8">
            <p className="mono-label text-slate">aggregate bounty open</p>
            <p className="tnum font-mono text-[19px] font-medium text-emerald">
              ${openTotal.toLocaleString("en-US")}
            </p>
          </div>
        </div>
      </header>

      {/* ---------------- radar ---------------- */}
      <section id="radar" className="scroll-mt-16 px-4 py-14 md:px-8">
        <BountyRadar contests={contests} />
      </section>

      {/* ---------------- roi ranker ---------------- */}
      <section className="border-t border-hairline bg-white px-4 py-14 md:px-8">
        <RankPanel />
      </section>

      {/* ---------------- intake ---------------- */}
      <section className="border-t border-hairline bg-white px-4 py-14 md:px-8">
        <IntakeTerminal />
      </section>

      {/* ---------------- alerts workspace ---------------- */}
      <section id="alerts" className="scroll-mt-16 border-t border-hairline px-4 py-14 md:px-8">
        <div className="mb-6 border-b border-ink pb-3">
          <span className="mono-label text-slate">03a / Durable watcher state</span>
          <h2 className="display mt-1 text-[clamp(2rem,4vw,3.25rem)]">
            Alerts &amp; standing watches
          </h2>
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-soft">
            The radar is recomputed on every 15-minute poll and PATROLL contests roll over as they are
            awarded. Pin the ones you are working so they survive the rollover — status, bounty and
            the exact message body are persisted in Postgres, not in this tab.
          </p>
        </div>
        <AlertsWorkspace />

        <div className="mt-8">
          <WatchPanel />
        </div>
      </section>

      {/* ---------------- gates ---------------- */}
      <section id="gates" className="scroll-mt-16 border-t border-hairline px-4 py-14 md:px-8">
        <div className="mb-8 border-b border-ink pb-3">
          <span className="mono-label text-slate">03 / Non-negotiable invariants</span>
          <h2 className="display mt-1 text-[clamp(2rem,4vw,3.25rem)]">Three gates, no exceptions</h2>
        </div>

        {/* statutory timeline */}
        <div className="panel mb-10 p-4 md:p-6">
          <div className="mono-label mb-6 flex flex-wrap items-center justify-between gap-3 text-slate">
            <span>statutory timeline · US 10,397,374 B2</span>
            <span className="flex flex-wrap gap-3">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 bg-emerald" /> eligible
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 bg-crimson" /> disqualified / rejected
              </span>
            </span>
          </div>

          <div className="overflow-x-auto pb-1">
          <div className="relative h-[132px] min-w-[560px]">
            <div className="absolute left-0 right-0 top-[64px] h-px bg-hairline-strong" />
            {MARKS.map((m) => (
              <div
                key={m.iso}
                className="absolute top-0 -translate-x-1/2"
                style={{ left: `${xOf(m.iso)}%` }}
              >
                <div
                  className={`mx-auto h-[64px] w-px ${
                    m.tone === "crimson"
                      ? "bg-crimson"
                      : m.tone === "amber"
                        ? "bg-amber"
                        : m.tone === "cobalt"
                          ? "bg-cobalt"
                          : "bg-slate"
                  }`}
                />
                <div
                  className={`mx-auto -mt-[3px] h-1.5 w-1.5 ${
                    m.tone === "crimson"
                      ? "bg-crimson"
                      : m.tone === "amber"
                        ? "bg-amber"
                        : m.tone === "cobalt"
                          ? "bg-cobalt"
                          : "bg-slate"
                  }`}
                />
                <p
                  className={`mono-label mt-1 w-[92px] -translate-x-[42px] leading-tight ${
                    m.tone === "crimson" ? "text-crimson" : "text-slate"
                  }`}
                >
                  {m.label}
                  <br />
                  <span className="tnum">{m.iso}</span>
                </p>
              </div>
            ))}

            {DOTS.map((d) => (
              <div
                key={d.label}
                className="group absolute top-[64px] -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${xOf(d.iso)}%` }}
                title={`${d.label} · ${d.iso}`}
              >
                <span
                  className={`block h-2.5 w-2.5 rounded-full border border-white ${
                    d.ok ? "bg-emerald" : "bg-crimson"
                  }`}
                />
                <span className="pointer-events-none absolute left-1/2 top-4 hidden -translate-x-1/2 whitespace-nowrap border border-hairline bg-white px-1.5 py-1 font-mono text-[10px] text-ink shadow-sm group-hover:block">
                  {d.label}
                </span>
              </div>
            ))}
          </div>

          <div className="mono-label mt-2 flex min-w-[560px] justify-between text-hairline-strong">
            <span>1998</span>
            <span>2004</span>
            <span>2010</span>
            <span>2016</span>
            <span>2020</span>
          </div>
          </div>
        </div>

        <div className="ledger">
          {GATES.map((g) => (
            <div
              key={g.n}
              className="ledger-row grid gap-4 py-7 md:grid-cols-[130px_1fr_190px] md:gap-8"
            >
              <div>
                <span className="mono-label text-slate">{g.n}</span>
              </div>
              <div>
                <h3 className="display text-[26px] leading-tight">{g.title}</h3>
                <p className="mt-2 max-w-2xl text-[14.5px] leading-relaxed text-ink-soft">{g.body}</p>
              </div>
              <div className="md:text-right">
                <p
                  className={`tnum font-mono text-[30px] font-medium ${
                    g.tone === "crimson"
                      ? "text-crimson"
                      : g.tone === "cobalt"
                        ? "text-cobalt"
                        : "text-amber"
                  }`}
                >
                  {g.stat}
                </p>
                <p className="mono-label mt-1 text-slate">{g.statLabel}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- solver teaser ---------------- */}
      <section className="border-t border-hairline bg-ink px-4 py-14 text-white md:px-8">
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <span className="mono-label text-hairline-strong">04 / Optimisation</span>
            <h2 className="display mt-2 text-[clamp(2rem,4vw,3.25rem)]">
              One reference if it can be found. Two if it cannot.
            </h2>
            <p className="mt-4 max-w-lg text-[15.5px] leading-relaxed text-[#CBD5E1]">
              Claim 1 is decomposed into weighted atomic limitations. A coverage matrix is built from
              verified quotations only, then an exact binary integer programme selects the best §102
              anticipation candidate and the smallest §103 combination that closes every limitation —
              with motivation-to-combine scored from CPC and domain overlap.
            </p>
            <a
              href="/hunt/US10397374B2"
              className="mono-label mt-6 inline-block bg-white px-4 py-3 text-ink transition-colors duration-150 hover:bg-cobalt hover:text-white"
            >
              run the solver ▸
            </a>
          </div>

          <div className="grid grid-cols-2 gap-px bg-slate/40 lg:col-span-5 lg:col-start-8">
            {[
              ["7", "atomic limitations"],
              ["0.72", "confidence threshold τ"],
              ["364", "exact nodes evaluated"],
              ["≤3", "references per combination"],
              ["0.96", "quote verification floor"],
              ["4", "languages hunted"],
            ].map(([v, k]) => (
              <div key={k} className="bg-ink px-4 py-6">
                <p className="tnum font-mono text-[30px] font-medium text-white">{v}</p>
                <p className="mono-label mt-1 text-hairline-strong">{k}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-hairline bg-white px-4 py-10 md:px-8">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-xl">
            <p className="display text-2xl">PriorArt-Hunter Pro</p>
            <p className="mt-2 text-[13px] leading-relaxed text-slate">
              Self-hostable, zero-cost infrastructure: PostgreSQL + Drizzle operational state, exact
              offline/BM25 reranking, pluggable LLM and embedding adapters selected by environment
              variable with a deterministic fallback. PATROLL contest rows reflect the published
              Unified Patents ledger; bundled reference excerpts are demonstration samples — set
              CONNECTOR_MODE=live to ingest from USPTO ODP, EPO OPS v3.2, IETF Datatracker and the
              Wayback CDX API.
            </p>
          </div>
          <div className="mono-label space-y-2 text-slate">
            <p>
              <a className="hover:text-cobalt" href="/hunt/US10397374B2">
                claim-element matrix
              </a>
            </p>
            <p>
              <a className="hover:text-cobalt" href="/time-machine/US10397374B2">
                time-machine explorer
              </a>
            </p>
            <p>
              <a className="hover:text-cobalt" href="/export/US10397374B2">
                pearl export
              </a>
            </p>
            <p>
              <a className="hover:text-cobalt" href="/patent/US10397374B2">
                invalidity dossier
              </a>
            </p>
          </div>
        </div>
      </footer>
    </main>
  );
}
