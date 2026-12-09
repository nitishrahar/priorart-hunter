import type { Metadata } from "next";

import { MatrixWorkbench } from "@/components/MatrixWorkbench";
import { loadAnalysis } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Claim-Element Matrix Workbench",
    description:
      "Claim-1 decomposition, split verbatim viewer with character-offset quote verification, coverage heatmap and the exact §102/§103 integer programme.",
  };
}

export default async function HuntPage({
  params,
}: {
  params: Promise<{ patentId: string }>;
}) {
  const { patentId } = await params;
  const analysis = await loadAnalysis(decodeURIComponent(patentId));
  return <MatrixWorkbench initial={analysis} />;
}
