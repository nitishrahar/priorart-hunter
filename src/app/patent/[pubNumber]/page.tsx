import type { Metadata } from "next";

import { Stamp } from "@/components/Stamp";
import { REGIME_LABEL } from "@/lib/law";
import { loadAnalysis } from "@/lib/pipeline";
import { listContests } from "@/lib/store";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ pubNumber: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { pubNumber } = await params;
  const analysis = await loadAnalysis(decodeURIComponent(pubNumber));
  return {
    title: `${analysis.patent.pubNumber} invalidity analysis — prior art & claim chart`,
    description: `Statutory date analysis, verified prior art and an optimal §103 combination for ${analysis.patent.pubNumber} (${analysis.patent.assignee}). Hard date gate ${analysis.cutoffs.hardGateCutoff}, ${analysis.cutoffs.regime} regime, Pearl-ready export.`,
    openGraph: {
      title: `${analysis.patent.pubNumber} — invalidity dossier`,
      description: analysis.patent.title,
      type: "article",
    },
  };
}

const QA = [
  {
    q: "What is the controlling prior-art cutoff for US 10,397,374 B2?",
    a: "The effective filing date is 2004-03-23, which precedes the AIA transition date of 2013-03-16 and therefore places the patent in the pre-AIA regime. The hard date gate is 2004-03-23 under 35 U.S.C. §102(a)/(e); the one-year statutory bar under §102(b) runs from the US actual filing date of 2017-09-22 minus one year, giving 2016-09-22. References published on or after the controlling cutoff are hard-rejected, and references with no verifiable archival date are quarantined as UNVERIFIED_DATE.",
  },
  {
    q: "Can a single reference anticipate claim 1?",
    a: "On the current verified coverage matrix, no single reference closes all seven atomic limitations of claim 1. The strongest single reference reaches the highest weighted coverage but leaves the tunneling-presentation limitation open, so the engine reports an incomplete §102 case and falls through to the §103 optimiser, which selects the smallest combination that closes every limitation with the highest motivation-to-combine score.",
  },
  {
    q: "How does the European / UPC analysis differ?",
    a: "EPC Art. 54(2) applies absolute novelty: everything made available to the public before the filing date is prior art, worldwide, with no US nexus and no one-year grace period. Art. 54(3) additionally counts the content of earlier European applications as prior art for the designated Contracting States. A UPC revocation action is assessed on that standard, typically through the problem-solution approach, while a PTAB inter partes review applies the pre-AIA §102/§103 framework and a reasonable-likelihood-of-success standard.",
  },
];

export default async function DossierPage({ params }: Props) {
  const { pubNumber } = await params;
  const analysis = await loadAnalysis(decodeURIComponent(pubNumber));
  const contests = await listContests();
  const contest =
    contests.find((c) => c.patentNumber.replace(/[^0-9]/g, "") === "10397374") ?? contests[0];

  const eligible = analysis.candidates.filter((c) => c.status === "ELIGIBLE");
  const combo = analysis.solver.obviousness;
  const single = analysis.solver.anticipation;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: QA.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <header className="border-b border-hairline bg-white">
        <div className="mono-label flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-2 text-slate md:px-8">
          <span className="text-ink">invalidity dossier · seo</span>
          <span className="flex flex-wrap gap-2">
            <span className="chip">{analysis.cutoffs.regime}</span>
            <span className="chip">hard gate {analysis.cutoffs.hardGateCutoff}</span>
            <span className="chip chip-info">seo dossier</span>
          </span>
        </div>

        <div className="grid gap-8 px-4 pb-10 pt-10 md:px-8 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <p className="mono-label text-cobalt">invalidity dossier · us ptab &amp; germany upc</p>
            <p className="num-badge mt-4 inline-block">{analysis.patent.pubNumber}</p>
            <h1 className="display mt-3 text-[clamp(2.4rem,6vw,4.6rem)]">
              {analysis.patent.title}
            </h1>
            <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-ink-soft">
              {analysis.patent.assignee} · inventor {analysis.patent.inventor} · priority{" "}
              {analysis.patent.earliestPriorityDate}. A seven-limitation independent claim, a hard
              date gate at {analysis.cutoffs.hardGateCutoff}, {analysis.stats.disqualified}{" "}
              references disqualified by the dedup gate and{" "}
              {analysis.stats.quotesVerified} quotations verified character-for-character.
            </p>
          </div>

          <aside className="lg:col-span-3 lg:col-start-10">
            <div className="border-t-2 border-ink pt-3">
              <p className="mono-label text-slate">status of record</p>
              <p className="mt-2 text-[13.5px] leading-snug text-ink-soft">{analysis.patent.status}</p>
              <ul className="mt-3 space-y-1.5">
                {analysis.patent.litigation.map((l) => (
                  <li key={l.caseNumber} className="mono-cell flex justify-between text-slate">
                    <span>{l.court}</span>
                    <span className="text-ink">{l.caseNumber}</span>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>

        <div className="relative h-[220px] overflow-hidden border-t border-hairline md:h-[300px]">
          <img
            src="/images/courthouse.jpg"
            alt="Plaza of a modern German courthouse in cool northern daylight"
            className="h-full w-full object-cover object-center"
            style={{ filter: "saturate(0.7) contrast(1.05)" }}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-ink/80 via-ink/25 to-transparent" />
          <div className="absolute inset-0 flex items-end p-4 md:p-8">
            <p className="mono-label max-w-md text-white">
              forum selection · USPTO PTAB inter partes review against UPC Local Division Munich or
              Düsseldorf revocation
            </p>
          </div>
        </div>
      </header>

      {/* ---------------- article + rail ---------------- */}
      <div className="grid gap-px bg-hairline lg:grid-cols-[minmax(0,1fr)_340px]">
        <article className="bg-white px-4 py-10 md:px-8">
          {/* summary */}
          <section>
            <span className="mono-label text-slate">01 / summary of findings</span>
            <h2 className="display mt-2 text-[clamp(1.8rem,3.4vw,2.6rem)]">
              The date decides the case before the art does.
            </h2>
            <p className="mt-4 max-w-[68ch] text-[16px] leading-[1.75] text-ink-soft">
              {analysis.patent.abstract} Because the effective filing date of{" "}
              {analysis.patent.effectiveFilingDate} precedes the AIA transition, every candidate is
              tested against the pre-AIA framework first: a reference must fall before{" "}
              {analysis.cutoffs.hardGateCutoff} to be considered, and any document without a
              verifiable date is quarantined rather than ranked. Of {analysis.stats.total} retrieved
              candidates, {analysis.stats.eligible} survive both gates, {analysis.stats.disqualified}{" "}
              are disqualified as cited art or family members, {analysis.stats.quarantined} is held
              as UNVERIFIED_DATE and {analysis.stats.rejected} falls after the cutoff.
            </p>
          </section>

          {/* statutory */}
          <section className="mt-10 border-t border-hairline pt-6">
            <span className="mono-label text-slate">02 / statutory analysis</span>
            <ul className="ledger mt-4">
              {analysis.cutoffs.bars.map((b) => (
                <li key={b.id} className="ledger-row grid gap-2 py-4 md:grid-cols-[190px_1fr]">
                  <div>
                    <p className="mono-cell font-medium text-ink">{b.statute}</p>
                    <p className="tnum mt-1 font-mono text-[15px] text-cobalt">{b.cutoff}</p>
                    <p className="mono-label mt-1 text-slate">{b.basis}</p>
                  </div>
                  <div>
                    <p className="text-[14.5px] font-medium text-ink">{b.label}</p>
                    <p className="mt-1.5 max-w-[62ch] text-[14px] leading-relaxed text-ink-soft">
                      {b.note}
                    </p>
                    {b.statutoryBar && (
                      <p className="mono-label mt-2 text-amber">
                        statutory bar · patent owner cannot swear behind it
                      </p>
                    )}
                  </div>
                </li>
              ))}
              <li className="bg-crimson-tint px-0 py-4">
                <div className="grid gap-2 md:grid-cols-[190px_1fr]">
                  <div>
                    <p className="mono-label text-crimson">hard date gate</p>
                    <p className="tnum mt-1 font-mono text-[15px] text-crimson">
                      {analysis.cutoffs.hardGateCutoff}
                    </p>
                  </div>
                  <p className="max-w-[62ch] text-[14px] leading-relaxed text-ink-soft">
                    References published on or after this date are hard-rejected; references without a
                    verifiable archival date are quarantined as UNVERIFIED_DATE and are never ranked
                    as winning prior art.
                  </p>
                </div>
              </li>
            </ul>
          </section>

          {/* prior art */}
          <section className="mt-10 border-t border-hairline pt-6">
            <span className="mono-label text-slate">03 / prior art of record</span>
            <div className="ledger mt-4">
              <div className="mono-label hidden grid-cols-[150px_90px_1fr_130px] gap-3 border-b border-hairline pb-2 text-slate md:grid">
                <span>Citation</span>
                <span>Date</span>
                <span>Reference</span>
                <span>Bar satisfied</span>
              </div>
              {eligible.map((c) => (
                <div
                  key={c.id}
                  className="ledger-row grid grid-cols-1 gap-1.5 py-3 md:grid-cols-[150px_90px_1fr_130px] md:gap-3"
                >
                  <span className="mono-cell text-cobalt">{c.citation}</span>
                  <span className="tnum mono-cell text-ink">{c.pubDate ?? "UNVERIFIED"}</span>
                  <span className="text-[13.5px] leading-snug text-ink">
                    {c.title}
                    <span className="mono-label ml-2 text-slate">{c.docId}</span>
                  </span>
                  <span className="mono-label text-slate">
                    {c.gate.satisfiedBarId ?? c.gate.verdict}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* solution */}
          <section className="mt-10 border-t border-hairline pt-6">
            <span className="mono-label text-slate">04 / optimisation result</span>
            <div className="mt-4 flex flex-wrap items-start justify-between gap-6">
              <div className="max-w-[60ch]">
                <p className="text-[15.5px] leading-relaxed text-ink-soft">
                  <strong className="text-ink">§102 single reference:</strong>{" "}
                  {single
                    ? `${single.shortTitle} reaches weighted coverage ${single.weightedCoverage.toFixed(3)} with bonus ${single.bonus.toFixed(3)} and therefore ${single.anticipates ? "anticipates" : "does not anticipate claim 1"}.`
                    : "no eligible reference"}{" "}
                  <strong className="text-ink">§103 combination:</strong>{" "}
                  {combo
                    ? `${combo.shortTitles.join(" + ")} closes every limitation with weighted coverage ${combo.weightedCoverage.toFixed(3)}, motivation-to-combine ${combo.motivation.toFixed(3)} across ${combo.size} references.`
                    : "no combination available"}
                </p>
                <p className="mono-label mt-3 text-slate">
                  {analysis.solver.method} · τ {analysis.solver.tau} ·{" "}
                  {analysis.solver.nodesEvaluated} nodes evaluated
                </p>
                {combo && !combo.fullCoverage && (
                  <p className="mt-3 border-l-2 border-amber bg-amber-tint px-3 py-2 text-[13.5px] text-amber">
                    Still open: {combo.gaps.map((g) => `L${g + 1}`).join(", ")} — a further reference
                    or a corrected quotation is required before submission.
                  </p>
                )}
              </div>
              {(combo?.fullCoverage || single?.anticipates) && (
                <Stamp
                  line1={single?.anticipates ? "§102 anticipation" : "§103 obviousness"}
                  line2="100% weighted"
                  tone={single?.anticipates ? "crimson" : "cobalt"}
                  className="h-[92px] w-[224px] shrink-0"
                />
              )}
            </div>
          </section>

          {/* Q&A */}
          <section className="mt-10 border-t border-hairline pt-6">
            <span className="mono-label text-slate">05 / questions &amp; answers</span>
            <dl className="mt-4 space-y-7">
              {QA.map((item) => (
                <div key={item.q}>
                  <dt className="display text-[22px] leading-snug">{item.q}</dt>
                  <dd className="mt-2 max-w-[68ch] text-[15px] leading-[1.75] text-ink-soft">
                    {item.a}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </article>

        {/* rail */}
        <aside className="bg-white px-4 py-8 md:px-6">
          <div className="sticky top-6 space-y-6">
            <div className="border-t-2 border-ink pt-3">
              <p className="mono-label text-slate">bibliographic</p>
              <dl className="mt-3 space-y-2">
                {[
                  ["owner", analysis.patent.assignee],
                  ["inventor", analysis.patent.inventor],
                  ["priority", analysis.patent.earliestPriorityDate],
                  ["US filing", analysis.patent.usActualFilingDate ?? "n/a"],
                  ["grant", analysis.patent.publicationDate ?? "n/a"],
                  ["regime", REGIME_LABEL[analysis.cutoffs.regime].split(" ·")[0]],
                  ["CPC", analysis.patent.cpc],
                ].map(([k, v]) => (
                  <div key={k} className="border-b border-hairline pb-1.5">
                    <dt className="mono-label text-slate">{k}</dt>
                    <dd className="tnum mt-0.5 break-words font-mono text-[12.5px] text-ink">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {contest && (
              <div className="border border-ink p-4">
                <div className="mono-label flex items-center justify-between text-slate">
                  <span>patroll contest</span>
                  <span className={contest.status === "CLOSING" ? "text-amber" : "text-emerald"}>
                    {contest.status}
                  </span>
                </div>
                <p className="tnum mt-2 font-mono text-[30px] text-emerald">
                  ${contest.bountyUsd.toLocaleString("en-US")}
                </p>
                <p className="mono-label mt-1 text-slate">
                  expires {contest.expiresOn} · {contest.assertedCount} defendants
                </p>
                <p className="mt-3 text-[13px] leading-relaxed text-ink-soft">{contest.pearlNotes}</p>
                <a
                  href={contest.sourceUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="mono-label mt-3 block bg-ink px-3 py-2.5 text-center text-white transition-colors duration-150 hover:bg-cobalt"
                >
                  open on unified patents ▸
                </a>
              </div>
            )}

            <div className="border border-hairline p-4">
              <p className="mono-label text-slate">instruct counsel</p>
              <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">
                Two routes, one evidence pack: a PTAB inter partes review petition or a UPC
                revocation action, both built from the same verified claim chart.
              </p>
              <div className="mt-3 space-y-2">
                <a
                  href="mailto:counsel@priorart-hunter.example?subject=PTAB%20IPR%20%E2%80%94%20US%2010%2C397%2C374%20B2"
                  className="mono-label block bg-cobalt px-3 py-2.5 text-center text-white transition-colors duration-150 hover:bg-ink"
                >
                  us · ptab ipr instruction ▸
                </a>
                <a
                  href="mailto:counsel@priorart-hunter.example?subject=UPC%20Revocation%20%E2%80%94%20Germany"
                  className="mono-label block border border-ink px-3 py-2.5 text-center text-ink transition-colors duration-150 hover:bg-ink hover:text-white"
                >
                  de · upc revocation instruction ▸
                </a>
              </div>
            </div>

            <div className="border border-hairline p-4">
              <p className="mono-label text-slate">workbench</p>
              <div className="mt-2 space-y-1.5">
                {[
                  ["/hunt/US10397374B2", "claim-element matrix"],
                  ["/time-machine/US10397374B2", "time-machine explorer"],
                  ["/export/US10397374B2", "pearl export"],
                ].map(([href, label]) => (
                  <a
                    key={href}
                    href={href}
                    className="mono-label block text-cobalt hover:underline"
                  >
                    {label} ▸
                  </a>
                ))}
              </div>
            </div>
          </div>
        </aside>
      </div>

      <footer className="border-t border-hairline bg-white px-4 py-8 md:px-8">
        <p className="max-w-3xl text-[13px] leading-relaxed text-slate">
          This dossier is generated from the platform&apos;s own computed analysis: statutory cutoffs
          from the date engine, eligibility from the dedup gate, quotations from the verbatim
          verifier and conclusions from the exact optimiser. It is informational and does not
          constitute legal advice.
        </p>
      </footer>
    </div>
  );
}
