import { NextResponse } from "next/server";

import { buildFilingDocument, buildFilingPack, type Forum } from "@/lib/filing";
import { loadAnalysis } from "@/lib/pipeline";
import { ensureSeeded } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Filing-ready invalidity pack for either forum.
 *
 *   GET /api/filing/US10397374B2?forum=PTAB&format=json
 *   GET /api/filing/US10397374B2?forum=UPC&format=docx
 *
 * The JSON payload and the .docx both carry the SHA-256 of the pack on the
 * cover, so a filed copy can be proven unchanged.
 */
export async function GET(req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();

  const url = new URL(req.url);
  const forumParam = (url.searchParams.get("forum") ?? "PTAB").toUpperCase();
  const forum: Forum = forumParam === "UPC" ? "UPC" : "PTAB";
  const format = url.searchParams.get("format") ?? "json";

  try {
    const analysis = await loadAnalysis(decodeURIComponent(patentId));
    const pack = buildFilingPack(analysis, forum);

    if (format === "docx") {
      const buffer = await buildFilingDocument(pack);
      const slug = `${forum}-${analysis.patent.pubNumber.replace(/[^A-Za-z0-9]+/g, "-")}`;
      return new Response(new Uint8Array(buffer), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="invalidity-pack-${slug}.docx"`,
          "X-Pack-SHA256": pack.audit.sha256,
          "X-Forum": forum,
        },
      });
    }

    return NextResponse.json(pack);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Filing pack failed" },
      { status: 404 },
    );
  }
}
