/**
 * coverage.ts — deterministic limitation-level coverage engine.
 *
 * Computes C_{i,j} in [0, 1] directly from:
 *   1. IDF-weighted technical concept recall between limitation l_j and
 *      sliding sentence windows of candidate i's text,
 *   2. Cross-lingual technical lexicon alignment (EN <-> JA / KO / ZH / DE)
 *      so native CJK/DE prior art scores without a paid translation API,
 *   3. Local dense trigram embedding cosine similarity, and
 *   4. Verbatim quote coupling — a VERIFIED quote (>= 0.96) anchors the cell
 *      with auditable textual support, while a MISMATCH quote receives zero
 *      credit and flags `quoteRefused: true`.
 */

import { cosine, localEmbedding, tokenize } from "./rerank";

export interface CoverageLimitationInput {
  index: number;
  text: string;
  weight: number;
}

export interface CoverageCandidateInput {
  id: string;
  docId: string;
  shortTitle: string;
  title: string;
  lang: string;
  rawText: string;
  citation?: string;
  translatedTitle?: string | null;
  nativeTitle?: string | null;
}

export interface CoverageQuoteInput {
  id: string;
  candidateId: string;
  limitationIndex: number;
  text: string;
  status: "VERIFIED" | "MISMATCH";
  ratio: number;
  citation?: string;
}

export interface ComputedCoverageCell {
  refId: string;
  limitationIndex: number;
  /** Final hybrid score in [0, 1] fed to the MILP solver when auto-derived. */
  score: number;
  /** Pure text-retrieval score before verbatim-quote anchoring. */
  irScore: number;
  lexicalRecall: number;
  denseCosine: number;
  quoteVerified: boolean;
  quoteRefused: boolean;
  matchedTerms: string[];
  bestSnippet: string;
  citation?: string;
}

const CLAIM_BOILERPLATE = new Set([
  "method",
  "system",
  "apparatus",
  "device",
  "comprising",
  "comprises",
  "consisting",
  "including",
  "wherein",
  "whereby",
  "thereby",
  "plurality",
  "disposed",
  "configured",
  "provided",
  "providing",
  "first",
  "second",
  "third",
  "said",
  "each",
  "least",
  "such",
  "that",
  "from",
  "into",
  "through",
  "between",
  "having",
  "with",
  "upon",
  "over",
  "under",
  "across",
  "adapted",
  "operable",
  "operably",
  "associated",
  "according",
  "claim",
]);

/** Deterministic technical stemmer for patent & RFC terminology. */
export function stemTech(word: string): string {
  const w = word.toLowerCase().trim();
  if (w.length <= 3) return w;
  if (w.startsWith("communic")) return "communic";
  if (w.startsWith("execut")) return "execut";
  if (w.startsWith("instruct")) return "instruct";
  if (w.startsWith("process")) return "process";
  if (w.startsWith("tunnel")) return "tunnel";
  if (w.startsWith("storag") || w.startsWith("store") || w.startsWith("stori")) return "stor";
  if (w.startsWith("memor")) return "memori";
  if (w.startsWith("termin")) return "termin";
  if (w.startsWith("portabl")) return "portabl";
  if (w.startsWith("network")) return "network";
  if (w.startsWith("conduit")) return "conduit";
  if (w.startsWith("server") || w.startsWith("served")) return "server";
  if (w.startsWith("virtual")) return "virtual";
  if (w.startsWith("allocat")) return "allocat";
  if (w.startsWith("perform")) return "perform";
  if (w.startsWith("defragment")) return "defragment";
  if (w.startsWith("spectr")) return "spectr";
  if (w.startsWith("optic")) return "optic";
  if (w.startsWith("contigu")) return "contigu";
  if (w.startsWith("frequen")) return "frequen";
  if (w.startsWith("vulnerab")) return "vulnerab";
  if (w.startsWith("remedi")) return "remedi";
  if (w.startsWith("detect")) return "detect";
  if (w.startsWith("transmit") || w.startsWith("transmiss")) return "transmit";
  if (w.startsWith("secur")) return "secur";
  if (w.startsWith("patch")) return "patch";
  if (w.startsWith("toggl")) return "toggl";
  if (w.startsWith("consum")) return "consum";
  if (w.endsWith("ing") && w.length > 5) return w.slice(0, -3);
  if (w.endsWith("ed") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("es") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 4) return w.slice(0, -1);
  return w;
}

/**
 * Cross-lingual technical concept lexicon: maps English stems to English
 * synonyms (e.g. RFC/USB terminology vs claim patentese) AND native JA/KO/ZH/DE
 * equivalents so foreign-language prior art is scored deterministically.
 */
export const CROSS_LINGUAL_LEXICON: Record<string, string[]> = {
  portabl: ["portable", "removable", "thumb", "mobile", "usb", "flash", "携帯", "携帯型", "휴대", "휴대형", "便携", "tragbar"],
  stor: ["storage", "store", "disk", "drive", "mass storage", "scsi", "target", "記憶装置", "ストレージ", "저장장치", "存储装置", "存储", "speichergerät", "datenträger"],
  memori: ["memory", "flash", "logical unit", "lun", "block", "ram", "rom", "記憶領域", "メモリ", "기억 영역", "메모리", "存储空间", "内存", "speicher"],
  termin: ["terminal", "host", "initiator", "client", "computer", "workstation", "station", "端末", "ホスト", "단말기", "호스트", "终端", "主机", "endgerät"],
  execut: ["execute", "executing", "invocation", "invoke", "run", "running", "driver", "operating system", "i/o", "実行", "読み出して実行", "실행", "执行", "ausführen"],
  instruct: ["instruction", "command", "cdb", "pdu", "request", "command block", "opcode", "処理指示", "通信指示", "指示", "처리 지시", "통신 지시", "处理指令", "通信指示", "befehl"],
  conduit: ["conduit", "bus", "tcp", "connection", "session", "endpoint", "interconnect", "bulk-only", "transport", "導管", "バス", "도관", "导管", "总线", "verbindung", "kanal"],
  network: ["network", "internet", "ip", "tcp", "lan", "wlan", "distribution system", "通信網", "ネットワーク", "통신망", "通信网络", "网络", "netzwerk"],
  node: ["node", "endpoint", "target", "initiator", "station", "router", "server", "通信ノード", "ノード", "통신 노드", "通信节点", "节点", "knoten"],
  process: ["processor", "processing", "controller", "cpu", "device server", "task", "プロセッサ", "処理", "처리", "处理", "prozessor"],
  communic: ["communicate", "communication", "transfer", "transport", "transmit", "pdu", "message", "delivery", "通信", "送受信", "통신", "传输", "übertragung"],
  tunnel: ["tunnel", "tunneling", "tunneled", "encapsulat", "transparent", "remote target", "mapping", "トンネル", "透過的", "터널링", "隧道", "tunnelung", "tunneldatenübertragung"],
  server: ["server", "target", "remote", "target node", "device server", "サーバ", "サーバー", "서버", "服务器"],
  virtual: ["virtual", "ordinary disk", "locally attached", "appear", "logical unit", "mapped", "仮想", "仮想ディスク", "가상", "虚拟"],
  power: ["power", "powered", "bus-powered", "power cycle", "battery", "consumption", "電源", "電力", "省電力", "전력", "전원", "电源", "功耗", "stromversorgung"],
  user: ["user", "host", "file system", "visible", "accessible", "ユーザー", "ユーザ", "사용자", "用户", "benutzer"],
  allocat: ["allocate", "allocation", "reallocat", "tier", "tiering", "migrat", "cache", "dynamic", "割当", "割り当て", "할당", "分配", "zuweisung"],
  perform: ["performance", "latency", "throughput", "iops", "sla", "target", "faster", "ssd", "性能", "高速", "성능", "性能目标"],
  optic: ["optical", "wdm", "dwdm", "wavelength", "fiber", "lambda", "transponder", "光", "波長", "광", "파장", "光网络", "波长", "optisch"],
  spectr: ["spectrum", "spectral", "slot", "frequency slot", "subcarrier", "band", "スペクトル", "周波数帯", "스펙트럼", "频谱", "spektrum"],
  defragment: ["defragment", "defragmentation", "rearrang", "consolidat", "compact", "rerout", "再配置", "デフラグ", "재배치", "碎片整理"],
  contigu: ["contiguous", "adjacent", "continuous", "scattered", "unused", "block", "連続", "隣接", "연속", "连续"],
  signal: ["signal", "clock", "input signal", "waveform", "pulse", "edge", "信号", "クロック", "신호", "信号检测"],
  toggl: ["toggle", "toggling", "transition", "stopped", "idle", "activity", "遷移", "停止", "토글", "翻转"],
  frequen: ["frequency", "period", "rate", "threshold", "detector", "周波数", "주파수", "频率", "frequenz"],
  host: ["host", "terminal", "endpoint", "client", "ホスト", "端末", "호스트", "단말기", "主机", "终端"],
  detect: ["detect", "detection", "identify", "monitor", "scan", "検出", "監視", "검출", "탐지", "스캔", "检测", "扫描", "erkennen"],
  transmit: ["transmit", "transfer", "send", "dispatch", "deliver", "送信", "転送", "전송", "송신", "传输", "发送", "übertragen"],
  secur: ["security", "secure", "auth", "vulnerability", "セキュリティ", "保安", "보안", "安全", "sicherheit"],
  patch: ["patch", "update", "remediation", "fix", "パッチ", "更新", "패치", "복구", "补丁", "修复"],
  vulnerab: ["vulnerability", "exploit", "cve", "patch", "remediat", "scan", "scanner", "security", "脆弱性", "취약점", "漏洞", "schwachstelle"],
  remedi: ["remediate", "remediation", "patch", "mitigat", "quarantine", "update", "修復", "パッチ", "패치", "복구", "보안", "修复"],
};

/** Extract deduplicated technical concept stems from a claim limitation. */
export function extractConcepts(text: string): string[] {
  const rawTokens = tokenize(text).filter((t) => !CLAIM_BOILERPLATE.has(t) && t.length > 2);
  const stems: string[] = [];
  const seen = new Set<string>();
  for (const tok of rawTokens) {
    const s = stemTech(tok);
    if (CLAIM_BOILERPLATE.has(s)) continue;
    if (!seen.has(s)) {
      seen.add(s);
      stems.push(s);
    }
  }
  return stems;
}

/**
 * Bounded windowing.
 *
 * A 476 KB RFC must not produce 8 000 passage windows: every window is then
 * embedded once per limitation, which blows past the 10 ms CPU budget of a
 * Cloudflare Worker and is wasted work on any platform. Windows are
 * stride-sampled so the whole document is represented — a citation can sit
 * hundreds of kilobytes in (RFC 3720 §10.2.1 sits at byte 239 003) — rather
 * than only its head.
 */
const MAX_PASSAGE_SENTENCES = 60;
const MAX_SENTENCE_CHARS = 600;

export function splitPassages(rawText: string, extraHeaders: string[] = []): string[] {
  const normalized = rawText.replace(/\s+/g, " ").trim();
  const all = normalized
    .split(/(?<=[.!?。！？；;])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);

  const clamp = (s: string): string =>
    s.length > MAX_SENTENCE_CHARS ? `${s.slice(0, MAX_SENTENCE_CHARS)}…` : s;

  const sentences =
    all.length > MAX_PASSAGE_SENTENCES
      ? Array.from({ length: MAX_PASSAGE_SENTENCES }, (_, i) =>
          clamp(all[Math.floor((i * all.length) / MAX_PASSAGE_SENTENCES)]),
        )
      : all.map(clamp);

  const windows: string[] = [];
  if (sentences.length <= 1) {
    if (normalized) windows.push(clamp(normalized));
  } else {
    for (let i = 0; i < sentences.length; i++) {
      windows.push(sentences[i]);
      if (i + 1 < sentences.length) {
        windows.push(`${sentences[i]} ${sentences[i + 1]}`);
      }
    }
  }

  const header = extraHeaders.filter(Boolean).join(" ").trim();
  if (header) windows.push(header);
  if (windows.length === 0 && normalized) windows.push(clamp(normalized));
  return windows;
}

function matchConceptInPassage(concept: string, passageLower: string, passageStems: Set<string>): string | null {
  if (passageStems.has(concept)) return concept;
  for (const ps of passageStems) {
    if (ps.length >= 4 && concept.length >= 4 && (ps.startsWith(concept) || concept.startsWith(ps))) {
      return concept;
    }
  }
  const synonyms = CROSS_LINGUAL_LEXICON[concept];
  if (synonyms) {
    for (const syn of synonyms) {
      const sLower = syn.toLowerCase();
      if (passageLower.includes(sLower)) {
        return syn === concept ? concept : `${concept}→${syn}`;
      }
      const synStem = stemTech(sLower);
      if (synStem.length >= 4 && passageStems.has(synStem)) {
        return `${concept}→${syn}`;
      }
    }
  }
  return null;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * Compute the full C_{i,j} coverage matrix with per-cell IR provenance.
 */
export function computeCoverageMatrix(
  limitations: CoverageLimitationInput[],
  candidates: CoverageCandidateInput[],
  quotes: CoverageQuoteInput[] = [],
): ComputedCoverageCell[] {
  // 1. Extract concepts per limitation and compute within-claim IDF weights
  //    so point-of-novelty concepts outweigh ubiquitous words like "terminal".
  const limConcepts = new Map<number, string[]>();
  const conceptDf = new Map<string, number>();

  for (const lim of limitations) {
    const concepts = extractConcepts(lim.text);
    limConcepts.set(lim.index, concepts);
    for (const c of concepts) {
      conceptDf.set(c, (conceptDf.get(c) ?? 0) + 1);
    }
  }

  const nLim = Math.max(1, limitations.length);
  const idfOf = (c: string): number =>
    1 + Math.log((nLim + 1) / ((conceptDf.get(c) ?? 0) + 1));

  // Index quotes by (candidateId, limitationIndex)
  const quoteMap = new Map<string, CoverageQuoteInput[]>();
  for (const q of quotes) {
    const key = `${q.candidateId}:${q.limitationIndex}`;
    const list = quoteMap.get(key);
    if (list) list.push(q);
    else quoteMap.set(key, [q]);
  }

  const limVecs = new Map<number, number[]>();
  for (const lim of limitations) {
    limVecs.set(lim.index, localEmbedding(lim.text));
  }

  const out: ComputedCoverageCell[] = [];

  for (const cand of candidates) {
    const passages = splitPassages(cand.rawText, [
      cand.title,
      cand.translatedTitle ?? "",
      cand.nativeTitle ?? "",
    ]);

    const prepared = passages.map((p) => {
      const lower = p.toLowerCase();
      const stems = new Set(tokenize(p).map(stemTech));
      // Embedded once per passage, not once per (passage × limitation): the
      // dense term is then a cheap cosine instead of a full re-embed.
      return { raw: p, lower, stems, base: localEmbedding(p) };
    });

    for (const lim of limitations) {
      const concepts = limConcepts.get(lim.index) ?? [];
      const totalIdf = concepts.reduce((s, c) => s + idfOf(c), 0) || 1;
      const limVec = limVecs.get(lim.index) ?? [];

      let bestIr = 0;
      let bestLex = 0;
      let bestDense = 0;
      let bestMatched: string[] = [];
      let bestSnippet = passages[0] ?? cand.title;

      for (const p of prepared) {
        let matchedIdf = 0;
        const matched: string[] = [];
        const englishBackfill: string[] = [];

        for (const c of concepts) {
          const hit = matchConceptInPassage(c, p.lower, p.stems);
          if (hit) {
            matchedIdf += idfOf(c);
            matched.push(hit);
            englishBackfill.push(c);
          }
        }

        const lexRecall = clamp01(matchedIdf / totalIdf);

        const denseSim = clamp01(
          englishBackfill.length > 0
            ? cosine(limVec, localEmbedding(`${p.raw} ${englishBackfill.join(" ")}`))
            : cosine(limVec, p.base),
        );

        // Non-linear calibration: strong concept recall (>= 0.65) maps into the
        // >= 0.72 taught band; weak single-word overlap stays well below tau.
        const rawHybrid = 0.74 * lexRecall + 0.26 * denseSim;
        const calibrated = clamp01(rawHybrid * 1.12);

        if (calibrated > bestIr) {
          bestIr = calibrated;
          bestLex = lexRecall;
          bestDense = denseSim;
          bestMatched = matched;
          bestSnippet = p.raw.slice(0, 240);
        }
      }

      const cellQuotes = quoteMap.get(`${cand.id}:${lim.index}`) ?? [];
      const verifiedQuote = cellQuotes.find((q) => q.status === "VERIFIED");
      const refusedOnly = !verifiedQuote && cellQuotes.some((q) => q.status === "MISMATCH");

      let finalScore = bestIr;
      let citation = cand.citation;

      if (verifiedQuote) {
        // Score the verified quote text itself to measure topical alignment
        const qLower = verifiedQuote.text.toLowerCase();
        const qStems = new Set(tokenize(verifiedQuote.text).map(stemTech));
        let qIdf = 0;
        for (const c of concepts) {
          if (matchConceptInPassage(c, qLower, qStems)) qIdf += idfOf(c);
        }
        const qOverlap = clamp01(qIdf / totalIdf);
        // Verified verbatim evidence mapped to this limitation anchors >= 0.78
        finalScore = clamp01(Math.max(bestIr, 0.78 + 0.17 * Math.max(qOverlap, bestLex)));
        bestSnippet = verifiedQuote.text.slice(0, 240);
        if (verifiedQuote.citation) citation = verifiedQuote.citation;
      } else if (refusedOnly) {
        // A refused (hallucinated/mismatched) quote must never anchor coverage;
        // cap strictly below tau unless independent passage evidence already clears tau.
        finalScore = Math.min(bestIr, 0.68);
      }

      out.push({
        refId: cand.id,
        limitationIndex: lim.index,
        score: Number(finalScore.toFixed(4)),
        irScore: Number(bestIr.toFixed(4)),
        lexicalRecall: Number(bestLex.toFixed(4)),
        denseCosine: Number(bestDense.toFixed(4)),
        quoteVerified: Boolean(verifiedQuote),
        quoteRefused: refusedOnly,
        matchedTerms: bestMatched,
        bestSnippet,
        citation,
      });
    }
  }

  return out;
}
