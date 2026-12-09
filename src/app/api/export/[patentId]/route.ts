import { createHash } from "node:crypto";

import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { NextResponse } from "next/server";

import { loadAnalysis, type HuntAnalysis } from "@/lib/pipeline";
import { ensureSeeded } from "@/lib/store";

export const dynamic = "force-dynamic";

export interface PearlEntry {
  limitationIndex: number;
  limitation: string;
  weight: number;
  reference: string;
  citation: string;
  quote: string;
  verification: {
    status: string;
    method: string;
    ratio: number;
    startOffset: number | null;
    endOffset: number | null;
    reason: string;
  };
  archivalProof: unknown;
}

export interface PearlChart {
  schema: "pearl.claim-chart/v1";
  generatedAt: string;
  patent: {
    pubNumber: string;
    title: string;
    assignee: string;
    inventor: string;
    earliestPriorityDate: string;
    usActualFilingDate: string | null;
    effectiveFilingDate: string;
    regime: string;
    cpc: string;
  };
  statute: {
    hardGateCutoff: string;
    bars: { id: string; statute: string; cutoff: string; basis: string; statutoryBar: boolean }[];
  };
  claim: { number: number; text: string; limitationCount: number; noveltyIndex: number };
  entries: PearlEntry[];
  unresolved: { limitationIndex: number; limitation: string; reason: string }[];
  solution: {
    method: string;
    tau: number;
    nodesEvaluated: number;
    anticipation: unknown;
    obviousness: unknown;
    objective: string;
  };
  audit: { algorithm: string; sha256: string; payloadBytes: number };
}

function buildPearl(a: HuntAnalysis): PearlChart {
  const entries: PearlEntry[] = [];
  const covered = new Set<number>();

  const winnerIds = new Set([
    ...(a.solver.obviousness?.refIds ?? []),
    ...(a.solver.anticipation ? [a.solver.anticipation.refId] : []),
  ]);

  for (const q of a.quotes) {
    if (q.verification.status !== "VERIFIED") continue;
    const cand = a.candidates.find((c) => c.id === q.candidateId);
    if (!cand || cand.status !== "ELIGIBLE") continue;
    if (!winnerIds.has(cand.id) && a.solver.obviousness) continue;
    covered.add(q.limitationIndex);
    entries.push({
      limitationIndex: q.limitationIndex,
      limitation: a.limitations.find((l) => l.index === q.limitationIndex)?.text ?? "",
      weight: a.limitations.find((l) => l.index === q.limitationIndex)?.weight ?? 0,
      reference: cand.shortTitle,
      citation: q.citation,
      quote: q.text,
      verification: {
        status: q.verification.status,
        method: q.verification.method,
        ratio: q.verification.ratio,
        startOffset: q.verification.startOffset,
        endOffset: q.verification.endOffset,
        reason: q.verification.reason,
      },
      archivalProof: cand.proof,
    });
  }

  const unresolved = a.limitations
    .filter((l) => !covered.has(l.index))
    .map((l) => ({
      limitationIndex: l.index,
      limitation: l.text,
      reason:
        a.quotes.filter((q) => q.limitationIndex === l.index).length === 0
          ? "No verified quotation mapped to this limitation — the chart cannot be marked complete."
          : "Only refused (MISMATCH) quotations map to this limitation — re-verify against the source document.",
    }));

  const core = {
    schema: "pearl.claim-chart/v1" as const,
    generatedAt: a.generatedAt,
    patent: {
      pubNumber: a.patent.pubNumber,
      title: a.patent.title,
      assignee: a.patent.assignee,
      inventor: a.patent.inventor,
      earliestPriorityDate: a.patent.earliestPriorityDate,
      usActualFilingDate: a.patent.usActualFilingDate,
      effectiveFilingDate: a.patent.effectiveFilingDate,
      regime: a.cutoffs.regime,
      cpc: a.patent.cpc,
    },
    statute: {
      hardGateCutoff: a.cutoffs.hardGateCutoff,
      bars: a.cutoffs.bars.map((b) => ({
        id: b.id,
        statute: b.statute,
        cutoff: b.cutoff,
        basis: b.basis,
        statutoryBar: b.statutoryBar,
      })),
    },
    claim: {
      number: a.claim.number,
      text: a.claim.text,
      limitationCount: a.limitations.length,
      noveltyIndex: a.claim.noveltyIndex,
    },
    entries,
    unresolved,
    solution: {
      method: a.solver.method,
      tau: a.solver.tau,
      nodesEvaluated: a.solver.nodesEvaluated,
      anticipation: a.solver.anticipation,
      obviousness: a.solver.obviousness,
      objective: a.solver.objective,
    },
  };

  const payload = JSON.stringify(core);
  return {
    ...core,
    audit: {
      algorithm: "SHA-256",
      sha256: createHash("sha256").update(payload).digest("hex"),
      payloadBytes: Buffer.byteLength(payload, "utf8"),
    },
  };
}

function cell(text: string, opts: { bold?: boolean; width?: number } = {}): TableCell {
  return new TableCell({
    width: { size: opts.width ?? 20, type: WidthType.PERCENTAGE },
    children: [
      new Paragraph({
        children: [new TextRun({ text, bold: opts.bold ?? false, size: 18 })],
      }),
    ],
  });
}

async function buildDocx(a: HuntAnalysis, chart: PearlChart): Promise<Buffer> {
  const rows: TableRow[] = [
    new TableRow({
      children: [
        cell("Limitation", { bold: true }),
        cell("Reference & citation", { bold: true }),
        cell("Verbatim support (verified)", { bold: true }),
      ],
    }),
    ...chart.entries.map(
      (e) =>
        new TableRow({
          children: [
            cell(`L${e.limitationIndex + 1} (w=${e.weight.toFixed(3)})\n${e.limitation.slice(0, 140)}`),
            cell(`${e.reference}\n${e.citation}`),
            cell(`${e.quote}\n[${e.verification.status} ${e.verification.ratio} @ ${e.verification.method}]`),
          ],
        }),
    ),
  ];

  const doc = new Document({
    creator: "PriorArt-Hunter Pro",
    title: `Invalidity claim chart — ${a.patent.pubNumber}`,
    description: "Pearl-ready PATROLL claim chart with verbatim verification and Wayback proof.",
    sections: [
      {
        children: [
          new Paragraph({
            heading: HeadingLevel.TITLE,
            children: [new TextRun({ text: `Invalidity Claim Chart — ${a.patent.pubNumber}` })],
          }),
          new Paragraph({
            children: [new TextRun({ text: a.patent.title, italics: true, size: 22 })],
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `Owner: ${a.patent.assignee}   ·   Inventor: ${a.patent.inventor}   ·   Regime: ${a.cutoffs.regimeLabel}`,
                size: 18,
              }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `Earliest priority ${a.patent.earliestPriorityDate} · US actual filing ${a.patent.usActualFilingDate ?? "n/a"} · Hard date gate ${a.cutoffs.hardGateCutoff}`,
                size: 18,
              }),
            ],
          }),
          new Paragraph({ text: "" }),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [new TextRun({ text: "Statutory cutoffs applied" })],
          }),
          ...a.cutoffs.bars.map(
            (b) =>
              new Paragraph({
                bullet: { level: 0 },
                children: [
                  new TextRun({
                    text: `${b.statute} — ${b.label}: ${b.cutoff} (${b.basis})`,
                    size: 18,
                  }),
                ],
              }),
          ),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [new TextRun({ text: "Claim 1 limitations" })],
          }),
          ...a.limitations.map(
            (l) =>
              new Paragraph({
                bullet: { level: 0 },
                children: [
                  new TextRun({ text: `L${l.index + 1} (w=${l.weight.toFixed(3)}) `, bold: true, size: 18 }),
                  new TextRun({ text: l.text, size: 18 }),
                ],
              }),
          ),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [new TextRun({ text: "Evidence" })],
          }),
          new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }),
          new Paragraph({ text: "" }),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [new TextRun({ text: "Optimisation & audit" })],
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `${a.solver.method} · τ=${a.solver.tau} · ${a.solver.nodesEvaluated} nodes · ${a.solver.objective}`,
                size: 18,
              }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `Unresolved limitations: ${chart.unresolved.length} · SHA-256 ${chart.audit.sha256}`,
                size: 18,
              }),
            ],
          }),
          ...chart.unresolved.map(
            (u) =>
              new Paragraph({
                bullet: { level: 1 },
                children: [
                  new TextRun({ text: `L${u.limitationIndex + 1}: ${u.reason}`, size: 18, color: "B91C1C" }),
                ],
              }),
          ),
        ],
      },
    ],
  });

  return Packer.toBuffer(doc);
}

/** Pearl copy-paste JSON, .docx download, and the SEO dossier payload. */
export async function GET(req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();

  const url = new URL(req.url);
  const format = url.searchParams.get("format") ?? "json";

  try {
    const a = await loadAnalysis(decodeURIComponent(patentId));
    const chart = buildPearl(a);

    if (format === "docx") {
      const buffer = await buildDocx(a, chart);
      const slug = a.patent.pubNumber.replace(/[^A-Za-z0-9]+/g, "-");
      return new Response(new Uint8Array(buffer), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="invalidity-claim-chart-${slug}.docx"`,
          "X-Chart-SHA256": chart.audit.sha256,
        },
      });
    }

    if (format === "dossier") {
      return NextResponse.json({
        pubNumber: a.patent.pubNumber,
        title: a.patent.title,
        assignee: a.patent.assignee,
        regime: a.cutoffs.regime,
        regimeLabel: a.cutoffs.regimeLabel,
        hardGateCutoff: a.cutoffs.hardGateCutoff,
        bars: a.cutoffs.bars,
        stats: a.stats,
        solution: chart.solution,
        entries: chart.entries,
        unresolved: chart.unresolved,
        audit: chart.audit,
        contests: [],
      });
    }

    return NextResponse.json(chart);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Export failed" },
      { status: 404 },
    );
  }
}
