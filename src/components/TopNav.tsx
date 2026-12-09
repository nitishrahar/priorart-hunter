"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

interface ConfigPayload {
  config?: {
    llm?: { provider: string; mode: string };
    embeddings?: { provider: string; mode: string };
    connectors?: { mode: string; waybackLive: boolean };
    quota?: { pct: number; remainingBytes: number };
  };
}

function buildNav(activePatentId: string) {
  return [
    { href: "/", label: "Radar", section: "01" },
    { href: "/#alerts", label: "Alerts", section: "03a" },
    { href: `/hunt/${activePatentId}`, label: "Workbench", section: "04" },
    { href: `/time-machine/${activePatentId}`, label: "Time-Machine", section: "05" },
    { href: `/export/${activePatentId}`, label: "Export", section: "06" },
    { href: `/patent/${activePatentId}`, label: "Dossier", section: "07" },
  ];
}

/** Normalise whatever the operator typed into a document identifier. */
export function normalizeQuery(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^US(\d{7,9})(B\d)?$/, "US$1")
    .trim();
}

/**
 * Global application shell: wordmark, section navigation, live engine status
 * and the top-level patent resolver. Rendered once by the root layout so every
 * route inherits the same chrome instead of re-implementing a header strip.
 */
export function TopNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ConfigPayload["config"] | null>(null);
  const [healthy, setHealthy] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch("/api/config")
        .then((r) => r.json())
        .catch(() => null),
      fetch("/api/health")
        .then((r) => r.ok)
        .catch(() => false),
    ]).then(([cfg, ok]) => {
      if (!alive) return;
      if (cfg?.config) setStatus(cfg.config);
      setHealthy(ok as boolean);
    });
    return () => {
      alive = false;
    };
  }, []);

  const submit = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      const id = normalizeQuery(query);
      if (!id) return;
      router.push(`/hunt/${id}`);
    },
    [query, router],
  );

  const quota = status?.quota;
  const llm = status?.llm;
  const connectors = status?.connectors;

  return (
    <header className="sticky top-0 z-50 border-b border-hairline bg-white/95 backdrop-blur-sm">
      <div className="flex h-12 items-center gap-x-4 px-4 md:px-6">
        {/* wordmark */}
        <a
          href="/"
          className="flex shrink-0 items-baseline gap-2 text-ink transition-colors duration-150 hover:text-cobalt"
        >
          <span className="display text-[19px] leading-none">PriorArt</span>
          <span className="mono-label text-slate">Hunter&nbsp;Pro</span>
        </a>

        <span className="hidden h-4 w-px bg-hairline lg:block" />

        {/* section navigation */}
        <nav
          aria-label="Primary"
          className="-mx-1 flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1"
        >
          {buildNav(
            (() => {
              const parts = pathname.split("/").filter(Boolean);
              if (
                parts.length >= 2 &&
                ["hunt", "time-machine", "export", "patent"].includes(parts[0])
              ) {
                return parts[1];
              }
              return "US10397374B2";
            })(),
          ).map((item) => {
            const [prefix, segment] = item.href.split("/");
            const isHash = item.href.includes("#");
            const active = isHash
              ? false
              : prefix === "" && segment === ""
                ? pathname === "/"
                : pathname.startsWith(`/${segment}`);
            return (
              <a
                key={item.href}
                href={item.href}
                className={`mono-label shrink-0 border px-2.5 py-1.5 transition-colors duration-150 ${
                  active
                    ? "border-ink bg-ink text-white"
                    : "border-transparent text-slate hover:border-hairline hover:text-ink"
                }`}
              >
                <span className="tnum mr-1.5 opacity-60">{item.section}</span>
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* resolver */}
        <form onSubmit={submit} className="flex shrink-0 items-center gap-1.5">
          <label htmlFor="topnav-resolver" className="sr-only">
            Open a patent
          </label>
          <input
            id="topnav-resolver"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="US 10,397,374"
            spellCheck={false}
            className="w-[136px] border border-hairline bg-canvas px-2.5 py-1.5 font-mono text-[12px] text-ink outline-none transition-colors duration-150 placeholder:text-hairline-strong focus:border-cobalt focus:bg-white sm:w-[168px]"
          />
          <button
            type="submit"
            className="mono-label border border-ink px-2.5 py-1.5 text-ink transition-colors duration-150 hover:bg-ink hover:text-white"
          >
            open
          </button>
        </form>

        {/* live engine status */}
        <div className="flex shrink-0 items-center gap-2.5">
          <span
            className="flex items-center gap-1.5"
            title={healthy === false ? "health endpoint unreachable" : "api healthy"}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                healthy === false ? "bg-crimson" : "pulse-dot bg-emerald"
              }`}
            />
            <span className="mono-label text-slate">{healthy === false ? "down" : "online"}</span>
          </span>

          {quota && (
            <span className="hidden items-center gap-1.5 xl:flex" title="EPO OPS weekly fair use">
              <span className="mono-label text-slate">ops</span>
              <span className="block h-1.5 w-12 bg-slate/15">
                <span
                  className={`block h-full ${quota.pct > 85 ? "bg-crimson" : "bg-amber"}`}
                  style={{ width: `${Math.min(100, quota.pct)}%` }}
                />
              </span>
              <span className="tnum font-mono text-[11px] text-slate">{quota.pct}%</span>
            </span>
          )}

          {llm && (
            <span className="mono-label hidden text-slate 2xl:inline" title="LLM adapter">
              llm <span className="text-ink">{llm.provider}</span>
            </span>
          )}
          {connectors && (
            <span className="mono-label hidden text-slate 2xl:inline" title="Connector mode">
              · <span className="text-ink">{connectors.mode}</span>
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
