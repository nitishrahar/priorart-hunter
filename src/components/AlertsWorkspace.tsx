"use client";

import { useCallback, useEffect, useState } from "react";

interface PendingAlert {
  kind: string;
  contestId: string;
  patentNumber: string;
  daysLeft: number;
  bountyUsd: number;
  expiresOn: string;
  message: string;
}

interface SavedAlert {
  id: string;
  contestId: string;
  patentNumber: string;
  kind: string;
  title: string;
  owner: string;
  bountyUsd: number;
  expiresOn: string;
  daysLeft: number;
  message: string;
  status: string;
  createdAt: string;
}

const STATUS_TONE: Record<string, string> = {
  SAVED: "chip-info",
  DISMISSED: "text-slate",
  SENT: "chip-ok",
};

/**
 * Saved-alert workspace. The PATROLL radar is recomputed on every poll by the
 * systemd timer; this is where a researcher pins the contests they are working,
 * so nothing is lost when the radar rolls over.
 */
export function AlertsWorkspace() {
  const [pending, setPending] = useState<PendingAlert[]>([]);
  const [saved, setSaved] = useState<SavedAlert[]>([]);
  const [notifier, setNotifier] = useState<{ provider: string; mode: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/alerts");
      const data = (await res.json()) as {
        saved?: SavedAlert[];
        pending?: PendingAlert[];
        notifier?: { provider: string; mode: string };
      };
      setSaved(data.saved ?? []);
      setPending(data.pending ?? []);
      setNotifier(data.notifier ?? null);
    } catch {
      /* the ledger above still renders */
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function save(alert: PendingAlert) {
    setBusy(alert.contestId);
    try {
      await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(alert),
      });
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  async function patch(id: string, status: string) {
    setBusy(id);
    try {
      await fetch("/api/alerts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    setBusy(id);
    try {
      await fetch(`/api/alerts?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  const alreadySaved = new Set(saved.filter((s) => s.status !== "DISMISSED").map((s) => s.contestId));
  const open = pending.filter((p) => !alreadySaved.has(p.contestId));

  return (
    <div className="grid gap-px bg-hairline lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* pending plan */}
      <div className="bg-white px-4 py-5 md:px-6">
        <div className="mono-label flex flex-wrap items-center justify-between gap-2 border-b border-ink pb-2 text-slate">
          <span>pending plan · fixed clock</span>
          <span className={notifier?.mode === "live" ? "text-emerald" : "text-amber"}>
            notifier {notifier?.mode ?? "offline"}
          </span>
        </div>

        <ul className="ledger">
          {open.map((p) => (
            <li key={p.contestId} className="ledger-row py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="num-badge">{p.patentNumber}</span>
                  <span
                    className={`chip ml-2 ${
                      p.daysLeft < 0 ? "text-slate" : p.kind === "CLOSING" ? "chip-warn" : "text-slate"
                    }`}
                  >
                    {p.kind} ·{" "}
                    {p.daysLeft >= 0 ? `T−${p.daysLeft}d` : `closed ${Math.abs(p.daysLeft)}d ago`}
                  </span>
                  <p className="tnum mt-1 font-mono text-[14px] text-emerald">
                    ${p.bountyUsd.toLocaleString("en-US")}
                  </p>
                </div>
                <button
                  onClick={() => void save(p)}
                  disabled={busy === p.contestId}
                  className="mono-label bg-ink px-3 py-2 text-white transition-colors duration-150 hover:bg-cobalt disabled:opacity-50"
                >
                  {busy === p.contestId ? "saving…" : "pin to workspace ▸"}
                </button>
              </div>
            </li>
          ))}
          {loaded && open.length === 0 && (
            <li className="py-6 text-center">
              <p className="display text-xl text-hairline-strong">Nothing pending</p>
              <p className="mt-1.5 text-[13px] text-slate">
                Every urgent contest is already pinned below.
              </p>
            </li>
          )}
        </ul>

        <p className="mono-label mt-3 text-slate">
          POST /api/alerts · PATCH status · DELETE by id · persisted in Postgres
        </p>
      </div>

      {/* saved workspace */}
      <div className="bg-white px-4 py-5 md:px-6">
        <div className="mono-label flex flex-wrap items-center justify-between gap-2 border-b border-ink pb-2 text-slate">
          <span>workspace · {saved.length} pinned</span>
          <button
            onClick={() => void refresh()}
            className="mono-label text-cobalt hover:underline"
          >
            refresh
          </button>
        </div>

        <ul className="ledger max-h-[420px] overflow-y-auto">
          {saved.map((s) => (
            <li key={s.id} className="ledger-row py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="num-badge">{s.patentNumber}</span>
                    <span className={`chip ${STATUS_TONE[s.status] ?? "text-slate"}`}>
                      {s.status}
                    </span>
                    <span className="chip">{s.kind}</span>
                  </div>
                  <p className="mt-1.5 text-[13.5px] leading-snug text-ink">{s.title}</p>
                  <p className="mono-label mt-1 text-slate">
                    {s.owner} · expires {s.expiresOn} ·{" "}
                    {s.daysLeft >= 0 ? `T−${s.daysLeft}d` : `closed ${Math.abs(s.daysLeft)}d ago`} ·{" "}
                    <span className="tnum text-emerald">
                      ${s.bountyUsd.toLocaleString("en-US")}
                    </span>
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-1.5">
                  {s.status !== "SENT" && (
                    <button
                      onClick={() => void patch(s.id, "SENT")}
                      disabled={busy === s.id}
                      className="mono-label border border-hairline px-2 py-1.5 text-slate transition-colors duration-150 hover:border-emerald hover:text-emerald disabled:opacity-50"
                    >
                      mark sent
                    </button>
                  )}
                  {s.status !== "DISMISSED" && (
                    <button
                      onClick={() => void patch(s.id, "DISMISSED")}
                      disabled={busy === s.id}
                      className="mono-label border border-hairline px-2 py-1.5 text-slate transition-colors duration-150 hover:border-amber hover:text-amber disabled:opacity-50"
                    >
                      dismiss
                    </button>
                  )}
                  <button
                    onClick={() => void remove(s.id)}
                    disabled={busy === s.id}
                    className="mono-label border border-hairline px-2 py-1.5 text-slate transition-colors duration-150 hover:border-crimson hover:text-crimson disabled:opacity-50"
                  >
                    delete
                  </button>
                </div>
              </div>
            </li>
          ))}
          {loaded && saved.length === 0 && (
            <li className="py-6 text-center">
              <p className="display text-xl text-hairline-strong">Workspace empty</p>
              <p className="mt-1.5 text-[13px] text-slate">
                Pin a pending contest to keep it across radar polls and restarts.
              </p>
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
