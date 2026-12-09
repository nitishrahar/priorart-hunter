import type { Metadata } from "next";

import { ChartDiff } from "@/components/ChartDiff";
import { CorpusAuditPanel } from "@/components/CorpusAuditPanel";
import { ExportBuilder } from "@/components/ExportBuilder";
import { FilingSection } from "@/components/FilingSection";
import { loadAnalysis } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pearl-Ready Claim Chart Export",
  description:
    "Build the PATROLL/Pearl claim chart: exact citation formats, verified verbatim quotations with character offsets, Wayback proof blocks, copy-paste dossier JSON with SHA-256 audit hash and a real .docx download.",
};

export default async function ExportPage({ params }: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await params;
  const analysis = await loadAnalysis(decodeURIComponent(patentId));
  const eligible = analysis.candidates.filter((c) => c.status === "ELIGIBLE");

  return (
    <div className="min-h-screen">
      <header className="border-b border-hairline bg-white">
        <div className="mono-label flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-2 text-slate md:px-6">
          <span className="text-ink">pearl export · claim chart</span>
          <span className="flex flex-wrap gap-2">
            <span className="chip">pearl.claim-chart/v1</span>
            <span className="chip">30 charts / month</span>
            <span className="chip chip-info">sha-256 audited</span>
          </span>
        </div>

        <div className="grid gap-6 px-4 py-8 md:px-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="mono-label text-cobalt">export · us ptab &amp; upc germany</p>
            <h1 className="display mt-3 text-[clamp(2.2rem,5vw,4rem)]">
              A chart that survives
              <br />
              being checked.
            </h1>
            <p className="mt-4 max-w-xl text-[15.5px] leading-relaxed text-ink-soft">
              Every row carries the PATROLL citation form, the verbatim quotation, the character
              offsets the verifier returned and — for Wayback-hosted literature — the immutable
              permalink, capture timestamp, PDF document dates and SHA-256 checksum. The payload is
              hashed on the way out so a submitted chart can be proven unchanged.
            </p>
          </div>

          <aside className="lg:col-span-4 lg:col-start-9">
            <div className="border-t-2 border-ink pt-3">
              <p className="mono-label text-slate">chart status</p>
              <dl className="mt-3 space-y-2">
                {[
                  ["verified rows", String(analysis.stats.quotesVerified)],
                  ["refused rows", String(analysis.stats.quotesRefused)],
                  ["eligible references", String(analysis.stats.eligible)],
                  ["hard gate", analysis.cutoffs.hardGateCutoff],
                  ["regime", analysis.cutoffs.regime],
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

      <section className="py-6">
        <ExportBuilder initial={analysis} />
      </section>

      <section className="px-4 pb-10 md:px-6">
        <ChartDiff
          patentId={analysis.patent.id}
          defaultLeft={eligible[0]?.id ?? ""}
          defaultRight={eligible[1]?.id ?? ""}
        />
      </section>

      <section className="px-4 pb-10 md:px-6">
        <FilingSection analysis={analysis} />
      </section>

      <section className="px-4 pb-14 md:px-6">
        <CorpusAuditPanel patentId={analysis.patent.id} />
      </section>

      <footer className="border-t border-hairline bg-white px-4 py-8 md:px-6">
        <p className="text-[13px] leading-relaxed text-slate">
          Submission note: Unified Patents requires Pearl-generated charts addressing every
          limitation of the challenged claim; more than one reference may be necessary. This export
          reports unresolved limitations explicitly rather than silently omitting them.
        </p>
      </footer>
    </div>
  );
}
