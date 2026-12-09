import { NextResponse } from "next/server";

import { huntCrossLingual, type HuntQuery } from "@/lib/epo_hunter";
import { loadAnalysis } from "@/lib/pipeline";
import { ensureSeeded } from "@/lib/store";

export const dynamic = "force-dynamic";

interface HuntBody {
  languages?: string[];
  terms?: Record<string, string[]>;
  limit?: number;
  live?: boolean;
}

const DEFAULT_TERMS: Record<string, string[]> = {
  en: ["tunneling", "portable storage device", "terminal", "conduit"],
  ja: ["記憶装置", "端末", "トンネル"],
  ko: ["저장장치", "단말기", "터널링"],
  zh: ["存储装置", "终端", "隧道"],
  de: ["Datenträger", "Endgerät", "Tunnelung"],
};

/**
 * Cross-lingual CJK/DE prior-art hunt through EPO OPS.
 *
 *   POST /api/epo  {"languages":["ja","ko","zh","de"],"live":true}
 *
 * Every successful live call decrements the weekly 4 GB fair-use guard by its
 * exact byte length; the guard refuses to spend once tripped.
 */
export async function POST(req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();

  let body: HuntBody = {};
  try {
    body = (await req.json()) as HuntBody;
  } catch {
    body = {};
  }

  try {
    const analysis = await loadAnalysis(decodeURIComponent(patentId));
    const languages =
      Array.isArray(body.languages) && body.languages.length > 0
        ? body.languages.filter((l) => ["en", "ja", "ko", "zh", "de"].includes(l))
        : ["en", "ja", "ko", "zh", "de"];

    const query: HuntQuery = {
      languages,
      terms: { ...DEFAULT_TERMS, ...(body.terms ?? {}) },
      cutoff: analysis.cutoffs.hardGateCutoff,
      classifications: analysis.patent.cpc
        .split(/[·,\s]+/)
        .map((c) => c.trim())
        .filter((c) => /^[A-HY]\d{2}[A-Z]/.test(c))
        .slice(0, 3),
      limit: body.limit ?? 25,
      live: body.live,
    };

    const result = await huntCrossLingual(query);

    return NextResponse.json({
      patentId: analysis.patent.id,
      cutoff: analysis.cutoffs.hardGateCutoff,
      languages,
      mode: result.mode,
      cql: result.cql,
      endpoint: result.endpoint,
      hits: result.hits,
      attempts: result.attempts,
      bytesSpent: result.bytesSpent,
      quota: {
        pct: result.quotaPct,
        remainingBytes: result.quotaRemainingBytes,
      },
      error: result.error,
      elapsedMs: result.elapsedMs,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Hunt failed" },
      { status: 404 },
    );
  }
}
