import { NextResponse } from "next/server";

import { buildCdxQuery, waybackCdx } from "@/lib/connectors";

export const dynamic = "force-dynamic";

/**
 * Wayback CDX sweep.
 *   GET /api/wayback?url=usb.org/developers/*&from=2002&to=2004&live=1
 *
 * Offline (default) returns the bundled captures; `live=1` attempts the real
 * CDX API with a 6 s timeout and degrades to the bundled captures on failure.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const target = url.searchParams.get("url");

  if (!target) {
    return NextResponse.json(
      { error: "url query parameter is required", example: "/api/wayback?url=usb.org/developers/*" },
      { status: 400 },
    );
  }

  const result = await waybackCdx({
    url: target,
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
    limit: Number(url.searchParams.get("limit") ?? 25),
    live: url.searchParams.get("live") === "1",
  });

  return NextResponse.json({
    ...result,
    note:
      result.mode === "live"
        ? "Live CDX sweep — captures collapse on digest, statuscode filtered to 200."
        : (result.error ??
          "Offline corpus — set WAYBACK_LIVE=1 or pass live=1 to sweep the live CDX API."),
    permalinkTemplate: "https://web.archive.org/web/{timestamp}id_/{original}",
  });
}

export { buildCdxQuery };
