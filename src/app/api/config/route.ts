import { NextResponse } from "next/server";

import { redactedConfig } from "@/lib/config";
import { epoQuota } from "@/lib/connectors";

export const dynamic = "force-dynamic";

/**
 * Effective runtime configuration with every secret redacted — used by the UI
 * to show which adapters are live and which are running the offline fallback.
 */
export async function GET() {
  return NextResponse.json({
    config: redactedConfig(),
    quota: epoQuota(),
    endpoints: {
      usptoOdp: "https://api.uspto.gov/api/v1/",
      epoOps: "https://ops.epo.org/3.2/rest-services/",
      waybackCdx: "https://web.archive.org/cdx/search/cdx",
      googlePatents: "https://patents.google.com/patent/{DOC_ID}/en",
      ietfDatatracker: "https://datatracker.ietf.org/doc/",
      openAlex: "https://api.openalex.org/works",
    },
    deprecated: [
      "https://api.patentsview.org — 410 Gone, never used",
      "https://search.patentsview.org — paused legacy endpoint, never used",
    ],
    generatedAt: new Date().toISOString(),
  });
}
