import { NextResponse } from "next/server";

import { computeCutoffs, determineRegime, REGIME_LABEL, type Regime } from "@/lib/law";
import { ensureSeeded, getPatent, listContests, saveCustomPatent } from "@/lib/store";

export const dynamic = "force-dynamic";

/** PATROLL bounty radar — the live contest ledger. */
export async function GET() {
  await ensureSeeded();
  const contests = await listContests();
  const open = contests.filter((c) => c.status !== "AWARDED");
  const totalBounty = contests.reduce((s, c) => s + c.bountyUsd, 0);
  return NextResponse.json({
    contests,
    generatedAt: new Date().toISOString(),
    summary: {
      total: contests.length,
      open: open.length,
      closing: contests.filter((c) => c.status === "CLOSING").length,
      awarded: contests.filter((c) => c.status === "AWARDED").length,
      totalBountyUsd: totalBounty,
      maxBountyUsd: contests.reduce((m, c) => Math.max(m, c.bountyUsd), 0),
    },
  });
}

export interface IntakeRequestBody {
  patentNumber: string;
  title?: string;
  assignee?: string;
  inventor?: string;
  earliestPriorityDate?: string;
  usActualFilingDate?: string;
  effectiveFilingDate?: string;
  claim1Text?: string;
}

/**
 * Instant patent intake: resolve a patent number and run the statutory date
 * engine. Unknown numbers fall through to a manual date entry state rather
 * than a dead end.
 */
export async function POST(req: Request) {
  let body: IntakeRequestBody;
  try {
    body = (await req.json()) as IntakeRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const patentNumber = (body.patentNumber ?? "").trim();
  if (!patentNumber) {
    return NextResponse.json({ error: "patentNumber is required" }, { status: 400 });
  }

  const patent = await getPatent(patentNumber);
  if (patent) {
    const cutoffs = computeCutoffs({
      earliestPriorityDate: patent.earliestPriorityDate,
      usActualFilingDate: patent.usActualFilingDate,
      effectiveFilingDate: patent.effectiveFilingDate,
      publicationDate: patent.publicationDate,
    });
    return NextResponse.json({
      found: true,
      patent,
      cutoffs,
      claimCount: patent.claims.length,
      citedRefCount: patent.citedRefs.length,
      familyCount: patent.family.length,
    });
  }

  const efd = body.effectiveFilingDate ?? body.earliestPriorityDate;
  if (efd && body.claim1Text?.trim()) {
    const saved = await saveCustomPatent({
      pubNumber: patentNumber,
      title: body.title ?? `Patent ${patentNumber}`,
      assignee: body.assignee,
      inventor: body.inventor,
      earliestPriorityDate: body.earliestPriorityDate ?? efd,
      usActualFilingDate: body.usActualFilingDate ?? null,
      effectiveFilingDate: efd,
      claim1Text: body.claim1Text,
    });
    const cutoffs = computeCutoffs({
      earliestPriorityDate: saved.earliestPriorityDate,
      usActualFilingDate: saved.usActualFilingDate,
      effectiveFilingDate: saved.effectiveFilingDate,
      publicationDate: saved.publicationDate,
    });
    return NextResponse.json({
      found: true,
      persisted: true,
      patent: saved,
      cutoffs,
      claimCount: saved.claims.length,
      citedRefCount: saved.citedRefs.length,
      familyCount: saved.family.length,
    });
  }

  if (efd) {
    const regime: Regime = determineRegime(efd);
    const cutoffs = computeCutoffs({
      earliestPriorityDate: body.earliestPriorityDate ?? efd,
      usActualFilingDate: body.usActualFilingDate ?? null,
      effectiveFilingDate: efd,
      publicationDate: null,
    });
    return NextResponse.json({
      found: false,
      manual: true,
      patentNumber,
      regime,
      regimeLabel: REGIME_LABEL[regime],
      cutoffs,
      note: "No cached bibliographic record for this number — cutoffs computed from the dates you supplied.",
    });
  }

  return NextResponse.json({
    found: false,
    manual: false,
    patentNumber,
    message:
      "No cached record for this number. Connect a source (USPTO ODP, EPO OPS, Google Patents fallback) or enter the earliest priority and US actual filing dates to run the date engine.",
  });
}
