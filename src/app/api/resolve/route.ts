import { NextResponse } from "next/server";

import { quotaUsage, resolveBibliographic } from "@/lib/bibliographic";

export const dynamic = "force-dynamic";

export interface ResolveBody {
  patentNumber: string;
  live?: boolean;
  timeoutMs?: number;
}

/**
 * Resolve a patent number through USPTO ODP → EPO OPS → Google Patents
 * (zero-key fallback), with weekly quota accounting on every live call.
 *
 *   POST /api/resolve  {"patentNumber":"US10397374B2","live":true}
 */
export async function POST(req: Request) {
  let body: ResolveBody;
  try {
    body = (await req.json()) as ResolveBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const patentNumber = (body.patentNumber ?? "").trim();
  if (!patentNumber) {
    return NextResponse.json({ error: "patentNumber is required" }, { status: 400 });
  }

  const result = await resolveBibliographic(patentNumber, {
    live: body.live,
    timeoutMs: body.timeoutMs,
  });

  return NextResponse.json({
    patentNumber,
    mode: result.mode,
    record: result.record,
    attempts: result.attempts,
    error: result.error,
    quota: result.quota,
    elapsedMs: result.elapsedMs,
    generatedAt: new Date().toISOString(),
  });
}

/** Current fair-use accounting without spending any quota. */
export async function GET() {
  return NextResponse.json({
    quota: quotaUsage(),
    note: "Weekly EPO OPS fair-use guard. Session bytes reset on process restart.",
    generatedAt: new Date().toISOString(),
  });
}
