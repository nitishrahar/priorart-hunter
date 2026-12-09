"use client";

import { useCallback, useEffect, useState } from "react";

interface Search {
  id: string;
  kind: string;
  value: string;
  label: string;
  notifyOn: string;
  status: string;
  lastRunAt: string | null;
  lastMatchCount: number;
}

interface Match {
  contestId: string;
  patentNumber: string;
  title: string;
  owner: string;
  bountyUsd: number;
  expiresOn: string;
  reason: string;
}

interface RunResult {
  searchId: string;
  matches: Match[];
  newMatches: Match[];
  newCount: number;
  shouldNotify: boolean;
  notified: boolean;
  notifyError: string | null;
  preview: string | null;
}

const KINDS = ["PATENT", "CPC", "DOMAIN", "KEYWORD"] as const;

const PLACEHOLDER: Record<string, string> = {
  PATENT: "US 10,397,374",
  CPC: "H04L67",
  DOMAIN: "optical",
  KEYWORD: "tunneling",
};

const HINT: Record<string, string> = {
  PATENT: "matches on the normalised number, kind code ignored",
  CPC: "prefix match on any symbol in the contest's CPC set",
  DOMAIN: "substring of the contest domain",
  KEYWORD: "substring of title, owner, domain or CPC",
};

/**
 * Standing watches over the radar. Each run reports the delta since the last
 * one, so a notifier that fires only on genuinely new matches stays enabled.
 */
export function WatchPanel() {
  const [searches, setSearches] = useState<Search[]>([]);
  const [kind, setKind] = useState<(typeof KINDS)[number]>("PATENT");
  const [value, setValue] = useState("");
  const [notifyOn, setNotifyOn] = useState<"MATCH" | "CLOSE">("MATCH");
  const [results, setResults] = useState<Record<string, RunResult>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/searches");
      const data = (await res.json()) as { searches?: Search[] };
      setSearches(data.searches ?? []);
    } catch {
      /* the form still works */
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (!value.trim()) return;
    setBusy("add");
    setError(null);
    try {
      const res = await fetch("/api/searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, value: value.trim(), notifyOn }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "could not save watch");
      setValue("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "could not save watch");
    } finally {
      setBusy(null);
    }
  }

  async function run(id?: string) {
    setBusy(id ?? "all");
    setError(null);
    try {
      const res = await fetch("/api/searches/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : {}),
      });
      const data = (await res.json()) as { results?: RunResult[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "run failed");
      const next: Record<string, RunResult> = { ...results };
      for (const r of data.results ?? []) next[r.searchId] = r;
      setResults(next);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "run failed");
    } finally {
      setBusy(null);
    }
  }

  async function patch(id: string, status: string) {
    setBusy(id);
    try {
      await fetch("/api/searches", {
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
      await fetch(`/api/searches?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      setResults((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="border border-hairline bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink px-4 py-3">
        <div>
          <span className="mono-label text-slate">03b / standing watches</span>
          <p className="mt-1 text-[13.5px] text-ink-soft">
            A query that keeps watching after you close the tab.
          </p>
        </div>
        <button
          onClick={() => void run()}
          disabled={busy === "all" || searches.length === 0}
          className="mono-label bg-ink px-3 py-2.5 text-white transition-colors duration-150 hover:bg-cobalt disabled:opacity-50"
        >
          {busy === "all" ? "running…" : "run all ▸"}
        </button>
      </div>

      <form onSubmit={add} className="flex flex-wrap items-end gap-2 border-b border-hairline bg-canvas px-4 py-3">
        <label className="block">
          <span className="mono-label text-slate">kind</span>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as (typeof KINDS)[number])}
            className="mt-1 border border-hairline bg-white px-2.5 py-2 font-mono text-[12.5px] text-ink outline-none focus:border-cobalt"
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>

        <label className="min-w-[180px] flex-1 block">
          <span className="mono-label text-slate">value</span>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={PLACEHOLDER[kind]}
            spellCheck={false}
            className="mt-1 w-full border border-hairline bg-white px-2.5 py-2 font-mono text-[12.5px] text-ink outline-none placeholder:text-hairline-strong focus:border-cobalt"
          />
        </label>

        <label className="block">
          <span className="mono-label text-slate">notify on</span>
          <select
            value={notifyOn}
            onChange={(e) => setNotifyOn(e.target.value as "MATCH" | "CLOSE")}
            className="mt-1 border border-hairline bg-white px-2.5 py-2 font-mono text-[12.5px] text-ink outline-none focus:border-cobalt"
          >
            <option value="MATCH">new match</option>
            <option value="CLOSE">closing soon</option>
          </select>
        </label>

        <button
          type="submit"
          disabled={busy === "add" || !value.trim()}
          className="mono-label bg-cobalt px-3 py-2.5 text-white transition-colors duration-150 hover:bg-ink disabled:opacity-50"
        >
          {busy === "add" ? "saving…" : "add watch"}
        </button>

        <p className="mono-label w-full text-slate">{HINT[kind]}</p>
      </form>

      {error && (
        <p className="border-b border-hairline bg-crimson-tint px-4 py-2.5 text-[13px] text-crimson">
          {error}
        </p>
      )}

      <ul className="ledger">
        {searches.map((s) => {
          const result = results[s.id];
          return (
            <li key={s.id} className="ledger-row px-4 py-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="chip">{s.kind}</span>
                    <span className="num-badge">{s.value}</span>
                    <span className={`chip ${s.status === "ACTIVE" ? "chip-ok" : "text-slate"}`}>
                      {s.status}
                    </span>
                    <span className="chip">{s.notifyOn === "CLOSE" ? "on close" : "on match"}</span>
                  </div>
                  <p className="mt-1.5 text-[13.5px] text-ink">{s.label}</p>
                  <p className="mono-label mt-1 text-slate">
                    {s.lastRunAt
                      ? `last run ${new Date(s.lastRunAt).toLocaleTimeString("en-GB")} · ${s.lastMatchCount} match(es)`
                      : "never run"}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap gap-1.5">
                  <button
                    onClick={() => void run(s.id)}
                    disabled={busy === s.id}
                    className="mono-label border border-hairline px-2.5 py-1.5 text-slate transition-colors duration-150 hover:border-cobalt hover:text-cobalt disabled:opacity-50"
                  >
                    {busy === s.id ? "…" : "run"}
                  </button>
                  <button
                    onClick={() => void patch(s.id, s.status === "ACTIVE" ? "PAUSED" : "ACTIVE")}
                    disabled={busy === s.id}
                    className="mono-label border border-hairline px-2.5 py-1.5 text-slate transition-colors duration-150 hover:border-amber hover:text-amber disabled:opacity-50"
                  >
                    {s.status === "ACTIVE" ? "pause" : "resume"}
                  </button>
                  <button
                    onClick={() => void remove(s.id)}
                    disabled={busy === s.id}
                    className="mono-label border border-hairline px-2.5 py-1.5 text-slate transition-colors duration-150 hover:border-crimson hover:text-crimson disabled:opacity-50"
                  >
                    delete
                  </button>
                </div>
              </div>

              {result && (
                <div
                  className={`mt-3 border-l-2 px-3 py-2.5 ${
                    result.matches.length === 0
                      ? "border-hairline bg-canvas"
                      : result.newCount > 0
                        ? "border-emerald bg-emerald-tint"
                        : "border-amber bg-amber-tint"
                  }`}
                >
                  <div className="mono-label flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {result.matches.length} match(es)
                      {result.newCount > 0 ? ` · ${result.newCount} new` : " · no change"}
                    </span>
                    <span className="text-slate">
                      {result.shouldNotify
                        ? result.notified
                          ? "notified ✓"
                          : `preview only · ${result.notifyError ?? "no channel"}`
                        : "nothing to notify"}
                    </span>
                  </div>

                  <ul className="mt-2 space-y-1.5">
                    {result.matches.slice(0, 5).map((m) => (
                      <li key={m.contestId} className="text-[13px] leading-snug text-ink">
                        <span className="num-badge mr-2">{m.patentNumber}</span>
                        {m.title}
                        <span className="mono-label ml-2 text-slate">
                          {m.reason} · ${m.bountyUsd.toLocaleString("en-US")}
                        </span>
                      </li>
                    ))}
                    {result.matches.length > 5 && (
                      <li className="mono-label text-slate">
                        +{result.matches.length - 5} more
                      </li>
                    )}
                    {result.matches.length === 0 && (
                      <li className="text-[13px] text-slate">
                        No contest in the current ledger satisfies this watch.
                      </li>
                    )}
                  </ul>
                </div>
              )}
            </li>
          );
        })}

        {loaded && searches.length === 0 && (
          <li className="py-7 text-center">
            <p className="display text-xl text-hairline-strong">No watches yet</p>
            <p className="mt-1.5 text-[13px] text-slate">
              Add a patent number, CPC symbol, domain or keyword above.
            </p>
          </li>
        )}
      </ul>
    </div>
  );
}
