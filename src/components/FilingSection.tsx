import { buildFilingPack, type Forum } from "@/lib/filing";
import type { HuntAnalysis } from "@/lib/pipeline";

/**
 * Filing pack summary — server-rendered, so the exhibit list and the audit
 * hash are in the document before any JavaScript runs.
 */
export function FilingSection({ analysis }: { analysis: HuntAnalysis }) {
  const forums: Forum[] = ["PTAB", "UPC"];
  const pack = buildFilingPack(analysis, "PTAB");
  const id = encodeURIComponent(analysis.patent.id);

  return (
    <div className="border border-hairline bg-white">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink px-4 py-3">
        <div>
          <span className="mono-label text-slate">06c / filing pack</span>
          <h2 className="display mt-1 text-[clamp(1.6rem,3vw,2.2rem)]">
            Two captions, one evidence pack
          </h2>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-ink-soft">
            The same verified exhibits and chart, filed under pre-AIA §102/§103 at the PTAB or under
            EPC Art. 54 at the UPC. Nothing is re-derived for either forum — the pack reads from the
            analysis the workbench already computed.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {forums.map((f) => (
            <a
              key={f}
              href={`/api/filing/${id}?forum=${f}&format=docx`}
              className="mono-label border border-ink px-3 py-2.5 text-ink transition-colors duration-150 hover:bg-ink hover:text-white"
            >
              download {f} .docx ▸
            </a>
          ))}
        </div>
      </div>

      {/* audit cover */}
      <div className="grid gap-px bg-hairline md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="bg-[#0F172A] px-4 py-4">
          <p className="mono-label text-[#93C5FD]">cover · audit digest</p>
          <p className="mt-2 break-all font-mono text-[12.5px] leading-relaxed text-white">
            {pack.audit.algorithm} {pack.audit.sha256}
          </p>
          <div className="mono-label mt-2 flex flex-wrap gap-x-4 text-[#94A3B8]">
            <span>{pack.audit.payloadBytes} payload bytes</span>
            <span>{pack.exhibits.length} exhibit(s)</span>
            <span>{pack.unresolved.length} open limitation(s)</span>
          </div>
          <p className="mt-3 border-l-2 border-[#334155] pl-2.5 text-[12.5px] leading-snug text-[#CBD5E1]">
            {pack.verificationStatement}
          </p>
        </div>

        <div className="bg-white px-4 py-4">
          <div className="mono-label flex flex-wrap items-center justify-between gap-2 text-slate">
            <span>exhibit list · {pack.forum}</span>
            <span className="flex gap-1.5">
              <span className="chip chip-info">PTAB</span>
              <span className="chip">UPC</span>
            </span>
          </div>

          <ul className="ledger mt-3">
            {pack.exhibits.map((e) => (
              <li key={e.refId} className="ledger-row py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="num-badge">{e.label}</span>
                      <span className="mono-cell text-ink">{e.citation}</span>
                      {e.statutoryBar && <span className="chip chip-warn">§102(b) bar</span>}
                      {e.lang !== "en" && <span className="chip">{e.lang}</span>}
                    </div>
                    <p className="mt-1 text-[13.5px] leading-snug text-ink">
                      {e.docId} · published {e.pubDate ?? "unverified"}
                    </p>
                    <p className="mono-label mt-1 break-all text-slate">
                      {e.sha256 ? `sha256 ${e.sha256.slice(0, 40)}…` : "text not ingested"}
                    </p>
                    {e.permalink && (
                      <a
                        href={e.permalink}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="mono-label mt-1 block break-all text-cobalt hover:underline"
                      >
                        {e.permalink}
                      </a>
                    )}
                  </div>
                </div>
              </li>
            ))}
            {pack.exhibits.length === 0 && (
              <li className="py-5 text-center text-[13px] text-slate">
                No winning reference resolved — the optimiser found no combination.
              </li>
            )}
          </ul>
        </div>
      </div>

      {/* statutory basis per forum */}
      <div className="grid gap-px border-t border-hairline bg-hairline md:grid-cols-2">
        {forums.map((f) => {
          const p = f === "PTAB" ? pack : buildFilingPack(analysis, f);
          return (
            <div key={f} className="bg-white px-4 py-4">
              <p className="mono-label text-slate">{p.caption}</p>
              <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">{p.standard}</p>
              <ul className="mt-3 space-y-1.5">
                {p.statutory.map((s) => (
                  <li key={s.statute} className="flex items-baseline justify-between gap-3">
                    <span className="mono-cell text-ink">{s.statute}</span>
                    <span className="tnum font-mono text-[12.5px] text-cobalt">{s.cutoff}</span>
                  </li>
                ))}
              </ul>
              <p className="mono-label mt-3 text-slate">{p.vehicle}</p>
              <a
                href={`/api/filing/${id}?forum=${f}&format=json`}
                className="mono-label mt-3 inline-block text-cobalt hover:underline"
              >
                inspect {f} json ▸
              </a>
            </div>
          );
        })}
      </div>
    </div>
  );
}
