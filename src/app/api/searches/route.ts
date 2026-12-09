import { NextResponse } from "next/server";

import { deleteSearch, ensureSeeded, listSearches, saveSearch, setSearchStatus } from "@/lib/store";
import { WATCH_KINDS, type WatchNotifyOn } from "@/lib/watch";

/**
 * Saved-search watches — standing queries over the PATROLL radar.
 *
 *   GET    /api/searches                 → list
 *   POST   /api/searches                 → {kind, value, label?, notifyOn?}
 *   PATCH  /api/searches  {id, status}   → ACTIVE | PAUSED
 *   DELETE /api/searches?id=…            → remove
 */
export async function GET() {
  await ensureSeeded();
  const searches = await listSearches();
  return NextResponse.json({
    searches,
    kinds: WATCH_KINDS,
    generatedAt: new Date().toISOString(),
  });
}

interface SaveBody {
  kind?: string;
  value?: string;
  label?: string;
  notifyOn?: string;
}

export async function POST(req: Request) {
  await ensureSeeded();
  let body: SaveBody = {};
  try {
    body = (await req.json()) as SaveBody;
  } catch {
    body = {};
  }

  const kind = (body.kind ?? "").toUpperCase();
  const value = (body.value ?? "").trim();
  if (!WATCH_KINDS.includes(kind as (typeof WATCH_KINDS)[number])) {
    return NextResponse.json(
      { error: `kind must be one of ${WATCH_KINDS.join(", ")}` },
      { status: 400 },
    );
  }
  if (!value) {
    return NextResponse.json({ error: "value is required" }, { status: 400 });
  }

  const notifyOn: WatchNotifyOn =
    (body.notifyOn as WatchNotifyOn) === "CLOSE" ? "CLOSE" : "MATCH";

  const search = await saveSearch({ kind, value, label: body.label, notifyOn });
  return NextResponse.json({ search }, { status: 201 });
}

interface PatchBody {
  id?: string;
  status?: string;
}

export async function PATCH(req: Request) {
  await ensureSeeded();
  let body: PatchBody = {};
  try {
    body = (await req.json()) as PatchBody;
  } catch {
    body = {};
  }
  if (!body.id || !body.status) {
    return NextResponse.json({ error: "id and status are required" }, { status: 400 });
  }
  const updated = await setSearchStatus(body.id, body.status);
  if (!updated) {
    return NextResponse.json(
      { error: "search not found, or status must be ACTIVE or PAUSED" },
      { status: 404 },
    );
  }
  return NextResponse.json({ search: updated });
}

export async function DELETE(req: Request) {
  await ensureSeeded();
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id query parameter is required" }, { status: 400 });
  const removed = await deleteSearch(id);
  return NextResponse.json({ removed, id });
}
