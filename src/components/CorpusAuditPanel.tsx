"use client";

import { useCallback, useEffect, useState } from "react";

type AuditStatus =
  | "LIVE_VERIFIED"
  | "LIVE_MISMATCH"
  | "ARCHIVE_VERIFIED"
  | "BUNDLED_ONLY"
  | "FETCH_FAILED";

interface Audit {
  refId: string;
  docId: string;
  shortTitle: string;
  kind: string;
  status: AuditStatus;
  mode: string;
  route: string;
  url: string | null;
  chars: number;
  sha256: string;
  claims: number | null;
  claim1Verified: boolean;
  quotesChecked: number;
  quotesVerified: number;
  quotesFlipped: number;
  error: string | null;
}

interface Payload {
  summary?: {
    eligible: number;
    filingGrade: number;
    bundledOnly: number;
    failed: number;
    mismatched: number;
    persisted: number;
    quotesVerifiedAfter: number;
    quotesRefusedAfter: number;
  };
  audits?: Audit[];
  error?: string;
}

const TONE: Record<AuditStatus, string> = {
  LIVE_VERIFIED: "chip-ok",
  ARCHIVE_VERIFIED: "chip-ok",
  LIVE_MISMATCH: "chip-warn",
  BUNDLED_ONLY: "text-slate",
  FETCH_FAILED: "chip-bad",
};

const LABEL: Record<AuditStatus, string> = {
  LIVE_VERIFIED: "live verified",
  ARCHIVE_VERIFIED: "archive verified",
  LIVE_MISMATCH: "live · quote mismatch",
  BUNDLED_ONLY: "bundled only",
  FETCH_FAILED: "fetch failed",
};

/**
 * Filing-grade corpus audit: fetches each reference's authoritative full text,
 * re-runs the verbatim gate, and reports which exhibits are ready to file.
 */
export function CorpusAuditPanel({ patentId }: { patentId: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [busy, setBusy] = useState(false);
  const [ranOnce, setRanOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Audit one reference at a time.
   *
   * Auditing the whole corpus in a single request fetches every document live
   * and exceeds the 100 s proxy timeout on Cloudflare's free plan (HTTP 524),
   * so each reference is its own request — every one stays well inside the
   * limit and progress is visible as it lands.
   */
  const run = useCallback(async () => {
    setBusy(true);
    setData(null);
    setError(null);
    const collected: Audit[] = [];
    const totals = { filingGrade: 0, bundledOnly: 0, failed: 0, mismatched: 0, persisted: 0 };
    let quotesVerified = 0;
    let quotesRefused = 0;

    try {
      // 1. Discover the eligible references.
      const listRes = await fetch(`/api/hunt/${encodeURIComponent(patentId)}`);
      const list = (await listRes.json()) as {
        candidates?: { docId: string; status: string }[];
      };
      const refs = (list.candidates ?? [])
        .filter((c) => c.status === "ELIGIBLE")
        .map((c) => c.docId);

      if (refs.length === 0) {
        setData({ error: "no eligible references to audit" });
        return;
      }

      // 2. One request per reference.
      for (const ref of refs) {
        const res = await fetch(`/api/verify-corpus/${encodeURIComponent(patentId)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ live: true, ref }),
        });
        const chunk = (await res.json()) as Payload & { chunked?: boolean };
        if (!res.ok) {
          setError(chunk.error ?? `audit failed for ${ref}`);
          continue;
        }
        for (const a of chunk.audits ?? []) collected.push(a);
        const s = chunk.summary;
        if (s) {
          totals.filingGrade += s.filingGrade;
          totals.bundledOnly += s.bundledOnly;
          totals.failed += s.failed;
          totals.mismatched += s.mismatched;
          totals.persisted += s.persisted;
          quotesVerified += s.quotesVerifiedAfter;
          quotesRefused += s.quotesRefusedAfter;
        }
        // Render incrementally so progress is visible during the loop.
        setData({
          summary: {
            eligible: collected.length,
            filingGrade: totals.filingGrade,
            bundledOnly: totals.bundledOnly,
            failed: totals.failed,
            mismatched: totals.mismatched,
            persisted: totals.persisted,
            quotesVerifiedAfter: quotesVerified,
            quotesRefusedAfter: quotesRefused,
          },
          audits: [...collected],
        });
      }
      setRanOnce(true);
    } catch {
      setError("corpus verification unavailable");
    } finally {
      setBusy(false);
    }
  }, [patentId]);

  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patentId]);

  const s = data?.summary;

  return (
    <div className="border border-hairline bg-white">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink px-4 py-3">
        <div>
          <span className="mono-label text-slate">06d / filing-grade audit</span>
          <h2 className="display mt-1 text-[clamp(1.6rem,3vw,2.2rem)]">
            Which exhibits are ready to file?
          </h2>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-ink-soft">
            Each reference is fetched from its authoritative source — Google Patents claims and
            description, RFC plain text, or a Wayback <span className="font-mono">id_</span> capture —
            then the verbatim gate is re-run against the real bytes. Bundled excerpts are reported as
            such, never passed off as verified.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button
            onClick={() => void run()}
            disabled={busy}
            className="mono-label bg-cobalt px-3 py-2.5 text-white transition-colors duration-150 hover:bg-ink disabled:opacity-50"
          >
            {busy ? "auditing…" : ranOnce ? "re-audit corpus ▸" : "audit corpus ▸"}
          </button>
          <p className="mono-label text-hairline-strong">
            {busy ? "one request per reference" : "one request per reference"}
          </p>
        </div>
      </div>

      {data?.error && (
        <p className="border-b border-hairline bg-crimson-tint px-4 py-2.5 text-[13px] text-crimson">
          {data.error}
        </p>
      )}

      {s && (
        <div className="grid grid-cols-2 gap-px bg-hairline sm:grid-cols-4 lg:grid-cols-7">
          {[
            [String(s.eligible), "references audited"],
            [String(s.filingGrade), "filing-grade"],
            [String(s.mismatched), "quote mismatch"],
            [String(s.bundledOnly), "bundled only"],
            [String(s.failed), "fetch failed"],
            [String(s.persisted), "persisted"],
            [`${s.quotesVerifiedAfter}/${s.quotesVerifiedAfter + s.quotesRefusedAfter}`, "quotes verified"],
          ].map(([v, k]) => (
            <div key={k} className="bg-white px-3 py-3">
              <p className="tnum font-mono text-[20px] text-ink">{v}</p>
              <p className="mono-label mt-1 text-slate">{k}</p>
            </div>
          ))}
        </div>
      )}

      <ul className="ledger">
        {(data?.audits ?? []).map((a) => (
          <li key={a.refId} className="ledger-row px-4 py-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="num-badge">{a.shortTitle}</span>
                  <span className={`chip ${TONE[a.status]}`}>{LABEL[a.status]}</span>
                  <span className="chip">{a.kind}</span>
                  {a.claims !== null && (
                    <span className="chip chip-info">{a.claims} claims parsed</span>
                  )}
                </div>
                <p className="mono-label mt-1.5 text-slate">{a.route}</p>
                {a.url && (
                  <a
                    href={a.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="mono-label mt-1 block break-all text-cobalt hover:underline"
                  >
                    {a.url}
                  </a>
                )}
                <p className="mono-label mt-1 break-all text-hairline-strong">
                  {a.chars.toLocaleString("en-US")} chars · sha256 {a.sha256.slice(0, 32)}…
                </p>
                {a.error && <p className="mt-1 text-[12.5px] text-crimson">{a.error}</p>}
              </div>

              <div className="shrink-0 text-right">
                <p className="tnum font-mono text-[17px] text-ink">
                  {a.quotesVerified}/{a.quotesChecked}
                </p>
                <p className="mono-label text-slate">quotes verified</p>
                {a.quotesFlipped > 0 && (
                  <p className="mono-label mt-1 text-crimson">{a.quotesFlipped} flipped</p>
                )}
              </div>
            </div>
          </li>
        ))}

        {busy && (data?.audits ?? []).length === 0 && (
          <li className="py-6 text-center">
            <p className="mono-label text-slate">
              fetching full text for every eligible reference…
            </p>
          </li>
        )}
      </ul>

      {s && s.filingGrade < s.eligible && (
        <p className="border-t border-hairline bg-amber-tint px-4 py-3 text-[12.5px] leading-relaxed text-amber">
          <span className="mono-label">action required · </span>
          {s.eligible - s.filingGrade} reference(s) could not be verified against their authoritative
          source. Their bundled excerpts are still charted, but they are not filing-grade: confirm the
          wording against the original document before submission.
        </p>
      )}
    </div>
  );
}
