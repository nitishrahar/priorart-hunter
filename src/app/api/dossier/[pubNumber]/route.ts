import { NextResponse } from "next/server";

import { computeCutoffs } from "@/lib/law";
import { loadAnalysis } from "@/lib/pipeline";
import { ensureSeeded, listContests } from "@/lib/store";

export const dynamic = "force-dynamic";

export interface DossierPayload {
  pubNumber: string;
  slug: string;
  title: string;
  assignee: string;
  inventor: string;
  earliestPriorityDate: string;
  regime: string;
  regimeLabel: string;
  hardGateCutoff: string;
  meta: { title: string; description: string; keywords: string[] };
  findings: { statute: string; heading: string; body: string }[];
  priorArt: { citation: string; date: string; status: string; note: string }[];
  jurisdictions: {
    us: { forum: string; vehicle: string; standard: string; body: string };
    de: { forum: string; vehicle: string; standard: string; body: string };
  };
  stats: unknown;
  contest: unknown;
  generatedAt: string;
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Programmatic SEO invalidity dossier — US PTAB and Germany UPC funnel. */
export async function GET(_req: Request, ctx: { params: Promise<{ pubNumber: string }> }) {
  const { pubNumber } = await ctx.params;
  await ensureSeeded();

  try {
    const a = await loadAnalysis(decodeURIComponent(pubNumber));
    const contests = await listContests();
    const contest = contests.find((c) =>
      c.patentNumber.replace(/[^A-Za-z0-9]/g, "").includes(
        a.patent.pubNumber.replace(/[^A-Za-z0-9]/g, "").slice(0, 9),
      ),
    );

    const cutoffs = computeCutoffs({
      earliestPriorityDate: a.patent.earliestPriorityDate,
      usActualFilingDate: a.patent.usActualFilingDate,
      effectiveFilingDate: a.patent.effectiveFilingDate,
      publicationDate: a.patent.publicationDate,
    });

    const payload: DossierPayload = {
      pubNumber: a.patent.pubNumber,
      slug: slugify(`${a.patent.pubNumber}-${a.patent.title}`),
      title: a.patent.title,
      assignee: a.patent.assignee,
      inventor: a.patent.inventor,
      earliestPriorityDate: a.patent.earliestPriorityDate,
      regime: cutoffs.regime,
      regimeLabel: cutoffs.regimeLabel,
      hardGateCutoff: cutoffs.hardGateCutoff,
      meta: {
        title: `${a.patent.pubNumber} invalidity analysis — prior art, §102/§103 findings and UPC strategy`,
        description: `Statutory date analysis, verified prior art and an optimal §103 combination for ${a.patent.pubNumber} (${a.patent.assignee}). Pre-AIA hard gate ${cutoffs.hardGateCutoff}. Pearl-ready claim chart export.`,
        keywords: [
          `${a.patent.pubNumber} invalidity`,
          `${a.patent.pubNumber} prior art`,
          `${a.patent.assignee} patent`,
          "PATROLL prior art",
          "UPC Article 54 novelty",
          "PTAB inter partes review",
        ],
      },
      findings: [
        {
          statute: cutoffs.bars[0]?.statute ?? "35 U.S.C. §102",
          heading: `Hard date gate — ${cutoffs.hardGateCutoff}`,
          body: `The effective filing date of ${a.patent.pubNumber} is ${a.patent.effectiveFilingDate}, which places the patent in the ${cutoffs.regime} regime. Any reference published on or after ${cutoffs.hardGateCutoff} is hard-rejected, and any reference without a verifiable archival date is quarantined as UNVERIFIED_DATE and never ranked as winning prior art.`,
        },
        ...cutoffs.bars.map((b) => ({
          statute: b.statute,
          heading: `${b.label} — ${b.cutoff}`,
          body: b.note,
        })),
      ],
      priorArt: a.candidates
        .filter((c) => c.status === "ELIGIBLE")
        .slice(0, 8)
        .map((c) => ({
          citation: c.citation,
          date: c.pubDate ?? "UNVERIFIED",
          status: c.gate.satisfiedBarId ?? "PASS",
          note: c.gate.reason,
        })),
      jurisdictions: {
        us: {
          forum: "USPTO PTAB — inter partes review, 35 U.S.C. §311 et seq.",
          vehicle: "IPR petition with a claim chart addressing every limitation of claim 1",
          standard:
            "Pre-AIA §102/§103: a single anticipating reference under §102, or a combination under §103 supported by a reasoned motivation to combine.",
          body: `The patent expires on its anticipated expiration date of 2024-03-23 while district court dockets remain active in the Western District of Texas, the Eastern District of Texas and the Southern District of Florida. A PTAB petition must still establish a reasonable likelihood of success on at least one challenged claim, which means every limitation of claim 1 must be mapped to verified prior art with an exact citation.`,
        },
        de: {
          forum: "Unified Patent Court — Local Division Munich or Düsseldorf",
          vehicle: "Action for revocation, UPC Rules of Procedure Art. 32–36, or a counterclaim for revocation",
          standard:
            "EPC Art. 54(2): absolute novelty — everything made available to the public before the filing date. Art. 54(3) adds earlier European applications as internal prior art for the designated states.",
          body: `German UPC practice applies the EPC problem-solution approach in many panels: the closest prior art, the objective technical problem actually solved, and the obviousness of the claimed solution assessed from the perspective of the skilled person. Cross-lingual Japanese, Korean and Chinese references retrieved here are translated and charted with paragraph citations under Pearl rules.`,
        },
      },
      stats: a.stats,
      contest: contest ?? null,
      generatedAt: a.generatedAt,
    };

    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Dossier failed" },
      { status: 404 },
    );
  }
}
