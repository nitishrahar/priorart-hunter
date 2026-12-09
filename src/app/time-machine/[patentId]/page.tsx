import type { Metadata } from "next";

import { TimeMachine } from "@/components/TimeMachine";
import { loadAnalysis } from "@/lib/pipeline";
import { SEED_WAYBACK_CAPTURES } from "@/lib/seed";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Time-Machine Explorer — Cross-Lingual CJK/DE & Wayback NPL",
  description:
    "EPO OPS CQL query builder across EN/JP/KR/CN/DE under a 4 GB weekly quota, plus a Wayback CDX sweep with id_ permalinks, HTTP 200 capture timestamps, PDF metadata and SHA-256 proof.",
};

export default async function TimeMachinePage({
  params,
}: {
  params: Promise<{ patentId: string }>;
}) {
  const { patentId } = await params;
  const analysis = await loadAnalysis(decodeURIComponent(patentId));
  return <TimeMachine analysis={analysis} captures={SEED_WAYBACK_CAPTURES} />;
}
