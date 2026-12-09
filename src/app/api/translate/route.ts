import { NextResponse } from "next/server";

import { translateTitles } from "@/lib/llm_adapter";

export const dynamic = "force-dynamic";

interface TranslateBody {
  items?: { docId?: string; lang?: string; text?: string }[];
}

/**
 * Translate cross-lingual reference titles into English.
 *
 *   POST /api/translate {"items":[{"docId":"JP2004-178427A","lang":"ja","text":"携帯型記憶装置"}]}
 *
 * With LLM_PROVIDER=none the native titles are returned unchanged and the
 * response says so — the register never shows a fabricated translation.
 */
export async function POST(req: Request) {
  let body: TranslateBody = {};
  try {
    body = (await req.json()) as TranslateBody;
  } catch {
    body = {};
  }

  const items = (body.items ?? [])
    .filter((i): i is { docId: string; lang: string; text: string } =>
      Boolean(i.docId && i.text && i.lang),
    )
    .slice(0, 12);

  if (items.length === 0) {
    return NextResponse.json(
      { error: "items[] with docId, lang and text is required" },
      { status: 400 },
    );
  }

  const result = await translateTitles(items);

  return NextResponse.json({
    mode: result.mode,
    provider: result.provider,
    model: result.model,
    translations: result.translations,
    error: result.error,
    elapsedMs: result.ms,
    generatedAt: new Date().toISOString(),
  });
}
