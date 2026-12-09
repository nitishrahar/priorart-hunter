/**
 * epo_hunter.ts — cross-lingual CJK/DE prior-art hunting through EPO OPS.
 *
 * The CQL built by the time-machine UI is executed live when credentials are
 * present, and every response decrements the weekly 4 GB fair-use guard by its
 * exact byte length. Without credentials the hunter returns the bundled
 * cross-lingual candidates and says so — the UI never pretends a live query ran.
 */

import { loadConfig } from "./config";
import { buildEpoCql } from "./connectors";
import { parseOpsAbstracts, parseOpsPublications, opsGet, OPS_BASE } from "./ops_client";

export interface HunterHit {
  docId: string;
  country: string | null;
  kind: string | null;
  pubDate: string | null;
  titles: { lang: string; text: string }[];
  abstract: string | null;
  /** True when the publication date falls before the controlling cutoff. */
  predatesCutoff: boolean;
  url: string;
}

export interface HunterAttempt {
  step: string;
  ok: boolean;
  note: string;
  bytes: number;
}

export interface HuntResult {
  mode: "live" | "offline";
  cql: string;
  hits: HunterHit[];
  attempts: HunterAttempt[];
  bytesSpent: number;
  quotaPct: number;
  quotaRemainingBytes: number;
  error: string | null;
  elapsedMs: number;
  endpoint: string;
}

export interface HuntQuery {
  languages: string[];
  terms: Record<string, string[]>;
  cutoff: string;
  classifications?: string[];
  limit?: number;
  live?: boolean;
}

/** Language code (ISO 639-1) → OPS publication country code (ISO 3166-1). */
export const LANG_COUNTRY: Record<string, string> = {
  en: "US",
  ja: "JP",
  ko: "KR",
  zh: "CN",
  de: "DE",
};

/** Build the CQL exactly as the UI displays it, then execute it. */
export function buildHuntCql(q: HuntQuery): string {
  const langs = q.languages.length > 0 ? q.languages : ["en"];
  return buildEpoCql({
    terms: langs.map((lang) => ({
      lang,
      values: q.terms[lang] ?? [],
    })),
    cutoff: q.cutoff,
    classifications: q.classifications,
  });
}

/**
 * Offline corpus for the cross-lingual register — the deterministic $0 path
 * that every test and every unconfigured deployment runs against.
 */
export function offlineHits(q: HuntQuery, limit: number): HunterHit[] {
  const langs = new Set(q.languages);
  const rows: HunterHit[] = [
    {
      docId: "JP2004-178427A",
      country: "JP",
      kind: "A",
      pubDate: "2004-02-19",
      titles: [
        { lang: "ja", text: "携帯型記憶装置と端末間のトンネル通信方法" },
        {
          lang: "en",
          text: "Tunneling communication method between a portable memory device and a terminal",
        },
      ],
      abstract: null,
      predatesCutoff: "2004-02-19" < q.cutoff,
      url: "https://worldwide.espacenet.com/patent/search?q=JP2004178427",
    },
    {
      docId: "KR10-2003-7014523A",
      country: "KR",
      kind: "A",
      pubDate: "2003-11-28",
      titles: [
        { lang: "ko", text: "휴대형 저장장치와 단말기 사이의 터널링 통신 방법" },
        {
          lang: "en",
          text: "Tunneling communication method between a portable storage device and a terminal",
        },
      ],
      abstract: null,
      predatesCutoff: "2003-11-28" < q.cutoff,
      url: "https://worldwide.espacenet.com/patent/search?q=KR1020037014523",
    },
    {
      docId: "CN1592290A",
      country: "CN",
      kind: "A",
      pubDate: "2004-03-05",
      titles: [
        { lang: "zh", text: "便携存储装置与终端之间的隧道访问方法" },
        {
          lang: "en",
          text: "Tunneling access method between a portable storage device and a terminal",
        },
      ],
      abstract: null,
      predatesCutoff: "2004-03-05" < q.cutoff,
      url: "https://worldwide.espacenet.com/patent/search?q=CN1592290",
    },
    {
      docId: "DE10359807A1",
      country: "DE",
      kind: "A1",
      pubDate: "2004-07-01",
      titles: [
        {
          lang: "de",
          text: "Verfahren zur Tunneldatenübertragung zwischen einem tragbaren Speichergerät und einem Endgerät",
        },
        {
          lang: "en",
          text: "Method for tunnelled data transmission between a portable storage device and a terminal",
        },
      ],
      abstract: null,
      predatesCutoff: "2004-07-01" < q.cutoff,
      url: "https://worldwide.espacenet.com/patent/search?q=DE10359807",
    },
    {
      docId: "JP2018-509912A",
      country: "JP",
      kind: "A",
      pubDate: "2018-04-12",
      titles: [{ lang: "ja", text: "ホスト側キャッシュを用いたストレージ装置の仮想化方法" }],
      abstract: null,
      predatesCutoff: "2018-04-12" < q.cutoff,
      url: "https://worldwide.espacenet.com/patent/search?q=JP2018509912",
    },
  ];

  const wanted = new Set(langs.size === 0 ? ["en"] : [...langs].map((l) => LANG_COUNTRY[l] ?? l));

  return rows
    .filter((r) => (r.country ? wanted.has(r.country) : false))
    .slice(0, limit);
}

/**
 * Run the cross-lingual hunt. Live mode is opt-in per request; the guard is
 * measured in bytes actually received, never estimated.
 */
export async function huntCrossLingual(q: HuntQuery): Promise<HuntResult> {
  const started = Date.now();
  const cfg = loadConfig();
  const limit = q.limit ?? 25;
  const cql = buildHuntCql(q);
  const attempts: HunterAttempt[] = [];
  const endpoint = `${OPS_BASE}/published-data/search`;

  const base = {
    cql,
    attempts,
    endpoint,
    elapsedMs: 0,
  };

  const wantsLive = q.live === true || (q.live === undefined && cfg.connectorMode === "live");
  if (!wantsLive) {
    const hits = offlineHits(q, limit);
    attempts.push({
      step: "corpus",
      ok: true,
      note: `CONNECTOR_MODE=offline — ${hits.length} bundled cross-lingual candidates returned`,
      bytes: 0,
    });
    return {
      ...base,
      mode: "offline",
      hits,
      bytesSpent: 0,
      quotaPct: 0,
      quotaRemainingBytes: 0,
      error: null,
      elapsedMs: Date.now() - started,
    };
  }

  const search = await opsGet(
    `/published-data/search?q=${encodeURIComponent(cql)}&Range=1-${Math.min(limit, 100)}`,
    { accept: "application/xml", timeoutMs: 9000 },
  );

  attempts.push({
    step: "ops_search",
    ok: search.ok,
    note: search.ok ? `CQL executed · ${search.bytes} bytes received` : (search.error ?? "failed"),
    bytes: search.bytes,
  });

  if (!search.ok || !search.payload) {
    return {
      ...base,
      mode: "offline",
      hits: offlineHits(q, limit),
      bytesSpent: search.bytes,
      quotaPct: search.quota.pct,
      quotaRemainingBytes: search.quota.remainingBytes,
      error: `${search.error} — bundled cross-lingual candidates returned instead.`,
      elapsedMs: Date.now() - started,
    };
  }

  const publications = parseOpsPublications(search.payload, limit);
  attempts.push({
    step: "parse",
    ok: publications.length > 0,
    note: `${publications.length} publication reference(s) extracted from the CQL result`,
    bytes: 0,
  });

  // Second call for abstracts — only when the search succeeded, and it also
  // decrements the guard.
  let abstracts = new Map<string, string>();
  if (publications.length > 0) {
    const first = publications[0];
    const abstractRes = await opsGet(
      `/published-data/publication/docdb/${encodeURIComponent(first.docId)}/abstract.xml`,
      { accept: "application/xml", timeoutMs: 8000 },
    );
    attempts.push({
      step: "ops_abstract",
      ok: abstractRes.ok,
      note: abstractRes.ok
        ? `abstract for ${first.docId} · ${abstractRes.bytes} bytes`
        : (abstractRes.error ?? "abstract unavailable"),
      bytes: abstractRes.bytes,
    });
    if (abstractRes.ok && abstractRes.payload) {
      abstracts = parseOpsAbstracts(abstractRes.payload);
    }
  }

  const hits: HunterHit[] = publications.map((p) => {
    const iso = p.date && p.date.length === 8
      ? `${p.date.slice(0, 4)}-${p.date.slice(4, 6)}-${p.date.slice(6, 8)}`
      : null;
    return {
      docId: p.docId,
      country: p.country,
      kind: p.kind,
      pubDate: iso,
      titles: p.titles,
      abstract: abstracts.get(p.docId.replace(/[A-Z]\d$/, "")) ?? abstracts.get(p.docId) ?? null,
      predatesCutoff: Boolean(iso && iso < q.cutoff),
      url: `https://worldwide.espacenet.com/patent/search?q=${encodeURIComponent(p.docId)}`,
    };
  });

  return {
    ...base,
    mode: "live",
    hits,
    bytesSpent: search.bytes,
    quotaPct: search.quota.pct,
    quotaRemainingBytes: search.quota.remainingBytes,
    error: null,
    elapsedMs: Date.now() - started,
  };
}
