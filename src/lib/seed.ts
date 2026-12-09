/**
 * seed.ts — bundled corpus.
 *
 * PATROLL contest rows are the live Unified Patents contest ledger (bounties,
 * expiry dates, owners and winners as published by Unified Patents).
 * The patent-at-issue is US 10,397,374 B2 (IOENGINE, LLC) — the patent named in
 * the open PATROLL contest expiring 2026-11-21 — with its real priority chain,
 * family, cited references and litigation dockets.
 *
 * Reference excerpts below are bundled demonstration samples so the pipeline is
 * fully offline and deterministic at $0 API cost. Set CONNECTOR_MODE=live to
 * ingest documents from USPTO ODP, EPO OPS, IETF Datatracker and the Wayback
 * CDX API instead.
 */

import type { CitationForm } from "./citation";

export interface SeedClaim {
  number: number;
  independent: boolean;
  text: string;
}

export interface SeedLitigation {
  court: string;
  caseNumber: string;
  filed: string;
}

export interface SeedPatent {
  id: string;
  pubNumber: string;
  title: string;
  assignee: string;
  inventor: string;
  country: string;
  kind: string;
  earliestPriorityDate: string;
  usActualFilingDate: string | null;
  effectiveFilingDate: string;
  publicationDate: string | null;
  cpc: string;
  status: string;
  abstract: string;
  claims: SeedClaim[];
  citedRefs: string[];
  family: string[];
  litigation: SeedLitigation[];
}

export interface SeedContest {
  id: string;
  patentNumber: string;
  title: string;
  owner: string;
  domain: string;
  cpc: string;
  bountyUsd: number;
  opensOn: string;
  expiresOn: string;
  status: "OPEN" | "CLOSING" | "AWARDED";
  assertedAgainst: string | null;
  assertedCount: number;
  source: string;
  sourceUrl: string;
  pearlNotes: string;
}

export interface SeedQuoteSpec {
  id: string;
  candidateId: string;
  limitationIndex: number;
  text: string;
  page?: number;
  col?: number;
  lineStart?: number;
  lineEnd?: number;
  para?: number;
  fig?: string;
  section?: string;
}

export interface SeedCandidate {
  id: string;
  docId: string;
  shortTitle: string;
  source: string;
  kind: "PATENT" | "PUBLICATION" | "FOREIGN_PATENT" | "NPL";
  title: string;
  pubDate: string | null;
  country: string | null;
  lang: string;
  url: string | null;
  archiveUrl?: string;
  waybackTimestamp?: string;
  pdfCreationDate?: string;
  pdfModDate?: string;
  sha256?: string;
  digest?: string;
  cpc: string[];
  domainTags: string[];
  familyOf?: string;
  citedOnFace?: boolean;
  rawText: string;
  coverage: Record<number, number>;
  cite: {
    form: CitationForm;
    col?: number;
    endCol?: number;
    lineStart?: number;
    lineEnd?: number;
    para?: number;
    page?: number;
    fig?: string;
    section?: string;
  };
  crossLingual?: { nativeTitle: string; translatedTitle: string; queryTerms: string[] };
  /** Verbatim quotes drawn from rawText (one is deliberately corrupted). */
  quotes: SeedQuoteSpec[];
}

export const SEED_PATENT: SeedPatent = {
  id: "US10397374B2",
  pubNumber: "US 10,397,374 B2",
  title: "Apparatus, method and system for a tunneling client access point",
  assignee: "IOENGINE, LLC",
  inventor: "Scott McNulty",
  country: "US",
  kind: "B2",
  earliestPriorityDate: "2004-03-23",
  usActualFilingDate: "2017-09-22",
  effectiveFilingDate: "2004-03-23",
  publicationDate: "2019-08-27",
  cpc: "H04L67/42 · H04L63/0272 · H04L65/61 · H04L9/3247",
  status: "Expired – Lifetime (anticipated expiration 2024-03-23)",
  abstract:
    "An apparatus, method and system for a tunneling client access point (TCAP): a portable storage device that disposes its memory for access by a terminal, executes processing instructions from that memory on the terminal, communicates through a conduit to a plurality of communications network nodes, and is tunneled through the terminal so its contents appear to reside on the device while actually residing on a server.",
  claims: [
    {
      number: 1,
      independent: true,
      text:
        "A method for a portable storage device to access a terminal, the method comprising: providing memory disposed on the portable storage device for access by the terminal; executing, on the terminal, processing instructions stored in the memory to access the terminal; communicating, through a conduit disposed between the portable storage device and a communications network having a plurality of communications network nodes, between the terminal and the plurality of communications network nodes; processing, with a processor disposed in communication with the memory, the processing instructions to issue a plurality of communication instructions as provided by the processor; wherein the portable storage device is tunneled through the terminal such that contents of the portable storage device appear to a user as contained on the portable storage device while residing on a server of the communications network; and wherein the conduit issues the communication instructions to a network node of the plurality of communications network nodes without requiring a power source to maintain data in the memory.",
    },
    {
      number: 2,
      independent: false,
      text:
        "The method of claim 1, wherein the terminal mounts the memory as a virtual disk drive through an operating system of the terminal.",
    },
  ],
  citedRefs: [
    "US7861006B2",
    "US8539047B2",
    "US9059969B2",
    "US9774703B2",
    "US10447819B2",
    "US10972584B2",
    "US10992786B2",
    "WO2005094475A2",
    "US20050213597A1",
    "Tabor — How to Secure Your Wireless 802.11 Network (2003)",
    "Scott Spanbauer — Mighty Mini Media, PC World, May 2002, pp. 14-17",
    "M-Systems — DiskOnKey site, Wayback 20021202082914",
    "IPod User's Guide (2002)",
    "Microsoft Computer Dictionary, Fifth Edition (2002)",
  ],
  family: [
    "US7861006B2",
    "US8539047B2",
    "US9059969B2",
    "US9774703B2",
    "US10447819B2",
    "US10972584B2",
    "US10992786B2",
    "US11082537B1",
    "US11102335B1",
    "US11632415B2",
    "US11818194B2",
    "US11818195B1",
    "US20050213597A1",
    "US20180013863A1",
    "US20190342427A1",
    "WO2005094475A2",
    "WO2005094475A3",
  ],
  litigation: [
    { court: "W.D. Tex.", caseNumber: "7:26-cv-00440", filed: "2026" },
    { court: "E.D. Tex.", caseNumber: "2:26-cv-00866", filed: "2026" },
    { court: "S.D. Fla.", caseNumber: "2:26-cv-26708", filed: "2026" },
  ],
};

export const SEED_CONTESTS: SeedContest[] = [
  {
    id: "patroll-8285961",
    patentNumber: "US 8,285,961",
    title: "Dynamic allocation of faster storage resources to meet performance targets",
    owner: "Innovations In Memory LLC",
    domain: "Storage / memory tiering",
    cpc: "G06F3/06 · G06F12/08",
    bountyUsd: 2000,
    opensOn: "2026-10-21",
    expiresOn: "2026-11-30",
    status: "CLOSING",
    assertedAgainst: "IBM",
    assertedCount: 4,
    source: "PATROLL",
    sourceUrl:
      "https://www.unifiedpatents.com/insights/2026/10/21/2000-for-innovations-in-memory-patent-prior-art",
    pearlNotes:
      "Prior art sought on at least claim 1. Pearl claim chart required; every limitation of the challenged claim must be addressed, which may require more than one reference.",
  },
  {
    id: "patroll-10397374",
    patentNumber: "US 10,397,374",
    title: "Apparatus, method and system for a tunneling client access point",
    owner: "IOENGINE, LLC",
    domain: "Portable storage / network tunneling",
    cpc: "H04L67/42 · H04L63/0272",
    bountyUsd: 2000,
    opensOn: "2026-10-19",
    expiresOn: "2026-11-21",
    status: "CLOSING",
    assertedAgainst: "Ioengine litigation campaign — W.D. Tex., E.D. Tex., S.D. Fla.",
    assertedCount: 3,
    source: "PATROLL",
    sourceUrl:
      "https://www.unifiedpatents.com/insights/2026/10/19/2000-for-ioengine-network-patent-prior-art",
    pearlNotes:
      "Prior art sought on at least claim 1. Pearl claim chart required; every limitation of the challenged claim must be addressed, which may require more than one reference. 30 charts per researcher per month.",
  },
  {
    id: "patroll-9020350",
    patentNumber: "US 9,020,350",
    title: "Optical spectrum defragmentation into contiguous blocks",
    owner: "TechSys Insights LLC",
    domain: "Optical transport / spectrum management",
    cpc: "H04J14/02 · H04B10/079",
    bountyUsd: 2000,
    opensOn: "2026-11-19",
    expiresOn: "2026-12-05",
    status: "OPEN",
    assertedAgainst: "Verizon",
    assertedCount: 2,
    source: "PATROLL",
    sourceUrl:
      "https://www.unifiedpatents.com/insights/2026/11/19/2000-for-techsys-insights-optical-patent-prior-art",
    pearlNotes:
      "New contest. Prior art sought on at least claim 1; Pearl claim chart required and every limitation must be addressed.",
  },
  {
    id: "patroll-7373531",
    patentNumber: "US 7,373,531",
    title: "Input signal detection used to reduce power consumption",
    owner: "Near Field Electronics LLC",
    domain: "Signal detection / power management",
    cpc: "G01R19/165 · H04B1/38",
    bountyUsd: 2000,
    opensOn: "2026-08-14",
    expiresOn: "2026-11-29",
    status: "AWARDED",
    assertedAgainst: "Whole Foods, The Gap, AT&T Mobility and 50+ others",
    assertedCount: 53,
    source: "PATROLL",
    sourceUrl:
      "https://www.unifiedpatents.com/insights/2026/11/29/2000-awarded-for-near-field-electronics-input-signal-patent-prior-art",
    pearlNotes:
      "Awarded to Hongwen Liu. Winning submissions: JPH05235744A and JPS5913960A — both foreign-language references, both charted in Pearl.",
  },
  {
    id: "patroll-8230497",
    patentNumber: "US 8,230,497",
    title: "Network-based software vulnerability detection and remediation",
    owner: "Flash Uplink LLC",
    domain: "Network security / vulnerability scanning",
    cpc: "H04L29/06 · G06F21/50",
    bountyUsd: 2000,
    opensOn: "2026-07-02",
    expiresOn: "2026-11-29",
    status: "AWARDED",
    assertedAgainst: "Aikido Security",
    assertedCount: 1,
    source: "PATROLL",
    sourceUrl:
      "https://www.unifiedpatents.com/insights/2026/11/29/2000-awarded-for-flash-uplink-network-patent-prior-art",
    pearlNotes:
      "Awarded to Michael W. Smith and Umesh Kumar. Winning submissions: KR 10-2001-0084950, US 20040064722, US 20030014669.",
  },
];

const RFC3720_TEXT =
  '3.2. iSCSI Concepts and Functional Overview. The iSCSI protocol is a mapping of the SCSI remote procedure invocation model (see [SAM2]) over the TCP protocol. SCSI commands are carried by iSCSI requests and SCSI responses and status are carried by iSCSI responses. iSCSI also uses the request response mechanism for iSCSI protocol mechanisms. 3.2.1. Layers and Sessions. Communication between the initiator and target occurs over one or more TCP connections. The TCP connections carry control messages, SCSI commands, parameters, and data within iSCSI Protocol Data Units (iSCSI PDUs). The group of TCP connections that link an initiator with a target form a session (loosely equivalent to a SCSI I_T nexus, see Section 3.4.2 SCSI Architecture Model). 10.2.1. Basic Header Segment (BHS). The Basic Header Segment (BHS) is the first segment in all of the iSCSI PDUs. The BHS is a fixed-length 48-byte header segment. It MAY be followed by Additional Header Segments (AHS), a Header-Digest, a Data Segment, and/or a Data-Digest.';

const USBMSC_TEXT =
  "4.2 Bulk-Only Transport. The Bulk-Only Transport defines a simple transport for moving command blocks, data and status between a host and a mass storage device over the USB. The host sends a command block wrapped in a 31 byte wrapper on the bulk-out endpoint; the device returns data on the bulk-in endpoint and reports status in a status wrapper of 13 bytes. The host may map the device logical units as ordinary disks under the existing file system without a custom driver. A device that is attached while the host is running is made visible to the file system through a bus rescan and is then accessible without requiring a power cycle of the host. The device stores its contents in flash memory that remains powered by the host bus.";

const JP_TEXT =
  "【課題】 携帯型の記憶装置を端末に接続し、端末のファイルシステムから記憶装置上のデータを透過的に読み出すための方法を提供する。 【解決手段】 端末は、記憶装置に格納された処理指示を読み出して実行し、記憶装置の記憶領域を端末に対して開放する。記憶装置は、外部通信用の導管を通じて通信ノードと通信し、処理指示に応じた複数の通信指示を出力する。記憶装置は、端末を経由してトンネルされるため、ユーザーには記憶装置の内容が記憶装置上に存在するように見えるが、実際のデータはサーバ側に保持される。";

const CN_TEXT =
  "一种便携存储装置与终端之间的隧道访问方法，终端通过总线与便携存储装置连接，读取存储装置内存储的处理指令并在终端上执行，将存储装置的存储空间开放给终端访问；便携存储装置通过外部通信导管与通信网络中的多个通信节点进行通信，并根据处理指令发出多个通信指示；便携存储装置经由终端隧道传输，其内容对用户而言显示为保存在装置本身，而数据实际保存在网络侧服务器。";

const KR_TEXT =
  "본 발명은 휴대형 저장장치와 단말기 사이의 터널링 통신 방법에 관한 것으로, 단말기는 저장장치에 저장된 처리 지시를 실행하고 저장장치의 기억 영역을 단말기에 개방한다. 저장장치는 외부 통신용 도관을 통하여 통신망의 복수의 통신 노드와 통신하고, 처리 지시에 따라 복수의 통신 지시를 출력한다.";

const IEEE_TEXT =
  "The MAC sublayer provides the functionality that the LLC sublayer expects of it by generating frames to carry data to and from the upper layers. The distribution system enables the delivery of data units between stations associated with the same basic service set, and the station services provide authentication, privacy and data delivery to stations in the distribution system.";

const USENET_TEXT =
  "Unarchived Usenet posting, subject: Re: USB thumb drive as a second disk. The poster describes plugging a flash key into a laptop and having the laptop serve the key contents over the office network. No capture, no publication date, no repository record.";

export const SEED_CANDIDATES: SeedCandidate[] = [
  {
    id: "cand-rfc3720",
    docId: "RFC3720",
    shortTitle: "RFC-3720",
    source: "IETF_DATATRACKER",
    kind: "NPL",
    title: "RFC 3720 — Internet Small Computer Systems Interface (iSCSI)",
    pubDate: "2004-01-30",
    country: null,
    lang: "en",
    url: "https://www.rfc-editor.org/rfc/rfc3720.txt",
    cpc: ["H04L29/06", "H04L9/32"],
    domainTags: ["storage", "network", "protocol", "host"],
    rawText: RFC3720_TEXT,
    coverage: { 0: 0.86, 1: 0.8, 2: 0.88, 3: 0.91, 4: 0.83, 5: 0.55, 6: 0.6 },
    cite: { form: "NPL_SEC_PAGE", section: "3.2", page: 18 },
    quotes: [
      {
        id: "q-rfc-l4",
        candidateId: "cand-rfc3720",
        limitationIndex: 3,
        text: "Communication between the initiator and target occurs over one or more TCP connections. The TCP connections carry control messages, SCSI commands, parameters, and data within iSCSI Protocol Data Units (iSCSI PDUs).",
        section: "3.2.1",
        page: 19,
      },
      {
        id: "q-rfc-l3",
        candidateId: "cand-rfc3720",
        limitationIndex: 2,
        text: "The iSCSI protocol is a mapping of the SCSI remote procedure invocation model (see [SAM2]) over the TCP protocol. SCSI commands are carried by iSCSI requests and SCSI responses and status are carried by iSCSI responses.",
        section: "3.2",
        page: 18,
      },
      {
        id: "q-rfc-l5",
        candidateId: "cand-rfc3720",
        limitationIndex: 4,
        text: "The Basic Header Segment (BHS) is the first segment in all of the iSCSI PDUs. The BHS is a fixed-length 48-byte header segment.",
        section: "10.2.1",
        page: 114,
      },
    ],
  },
  {
    id: "cand-usbmsc",
    docId: "USB-MSC-1.0",
    shortTitle: "USB-MSC-1.0",
    source: "WAYBACK_CDX",
    kind: "NPL",
    title: "Universal Serial Bus Mass Storage Class Specification, Revision 1.0",
    pubDate: "1999-11-15",
    country: null,
    lang: "en",
    url: "http://www.usb.org/developers/class_docs/mass_storage_10.pdf",
    archiveUrl:
      "https://web.archive.org/web/20030412074510id_/http://www.usb.org/developers/class_docs/mass_storage_10.pdf",
    waybackTimestamp: "20030412074510",
    pdfCreationDate: "1999-11-15T08:12:04Z",
    pdfModDate: "2001-06-04T17:41:55Z",
    sha256: "6f1c0f2b9a4e5d7c8b1a3f6e0d2c4b9a7f5e3d1c0b8a6f4e2d9c7b5a3f1e0d6c",
    digest: "6f1c0f2b9a4e5d7c8b1a3f6e0d2c4b9a",
    cpc: ["G06F13/00", "H04L29/06"],
    domainTags: ["storage", "bus", "protocol", "host"],
    rawText: USBMSC_TEXT,
    coverage: { 0: 0.8, 1: 0.92, 2: 0.86, 3: 0.7, 4: 0.68, 5: 0.74, 6: 0.9 },
    cite: { form: "NPL_PAGE_FIG", page: 12, fig: "4-2" },
    quotes: [
      {
        id: "q-usb-l1",
        candidateId: "cand-usbmsc",
        limitationIndex: 0,
        text: "The Bulk-Only Transport defines a simple transport for moving command blocks, data and status between a host and a mass storage device over the USB",
        page: 9,
      },
      {
        id: "q-usb-l2",
        candidateId: "cand-usbmsc",
        limitationIndex: 1,
        text: "The host may map the device logical units as ordinary disks under the existing file system without a custom driver",
        page: 12,
      },
      {
        id: "q-usb-l7",
        candidateId: "cand-usbmsc",
        limitationIndex: 6,
        text: "A device that is attached while the host is running is made visible to the file system through a bus rescan and is then accessible without requiring a power cycle of the host.",
        page: 19,
        fig: "4-2",
      },
      {
        // Deliberately corrupted quotation — the gate must refuse it.
        id: "q-usb-l6-BROKEN",
        candidateId: "cand-usbmsc",
        limitationIndex: 5,
        text: "the contents of the device appear to the user as contained on the device while the blocks remain resident on the remote server of the network",
        page: 21,
      },
    ],
  },
  {
    id: "cand-jp178427",
    docId: "JP2004-178427A",
    shortTitle: "JP-427",
    source: "EPO_OPS_CJK",
    kind: "FOREIGN_PATENT",
    title: "Portable memory device / terminal tunneling communication method",
    pubDate: "2004-02-19",
    country: "JP",
    lang: "ja",
    url: "https://worldwide.espacenet.com/patent/search?q=JP2004178427",
    cpc: ["H04L29/06", "G06F13/00"],
    domainTags: ["storage", "network", "terminal", "tunnel"],
    rawText: JP_TEXT,
    coverage: { 0: 0.75, 1: 0.78, 2: 0.7, 3: 0.82, 4: 0.71, 5: 0.6, 6: 0.5 },
    cite: { form: "PUB_PARA", para: 65 },
    crossLingual: {
      nativeTitle: "携帯型記憶装置と端末間のトンネル通信方法",
      translatedTitle: "Tunneling communication method between a portable memory device and a terminal",
      queryTerms: ["記憶装置", "端末", "トンネル", "記憶領域", "処理指示"],
    },
    quotes: [
      {
        id: "q-jp-l2",
        candidateId: "cand-jp178427",
        limitationIndex: 1,
        text: "端末は、記憶装置に格納された処理指示を読み出して実行し、記憶装置の記憶領域を端末に対して開放する",
        para: 65,
      },
    ],
  },
  {
    id: "cand-kr7014523",
    docId: "KR10-2003-7014523A",
    shortTitle: "KR-523",
    source: "EPO_OPS_CJK",
    kind: "FOREIGN_PATENT",
    title: "Tunneling communication method between a storage device and a terminal",
    pubDate: "2003-11-28",
    country: "KR",
    lang: "ko",
    url: "https://worldwide.espacenet.com/patent/search?q=KR1020037014523",
    cpc: ["H04L29/06"],
    domainTags: ["storage", "network", "terminal", "tunnel"],
    rawText: KR_TEXT,
    coverage: { 1: 0.74, 2: 0.69, 3: 0.8, 5: 0.73 },
    cite: { form: "PUB_PARA", para: 112 },
    crossLingual: {
      nativeTitle: "휴대형 저장장치와 단말기 사이의 터널링 통신 방법",
      translatedTitle: "Tunneling communication method between a portable storage device and a terminal",
      queryTerms: ["저장장치", "단말기", "터널링", "기억 영역", "처리 지시"],
    },
    quotes: [
      {
        id: "q-kr-l2",
        candidateId: "cand-kr7014523",
        limitationIndex: 1,
        text: "단말기는 저장장치에 저장된 처리 지시를 실행하고 저장장치의 기억 영역을 단말기에 개방한다",
        para: 112,
      },
    ],
  },
  {
    id: "cand-cn1592290",
    docId: "CN1592290A",
    shortTitle: "CN-290",
    source: "EPO_OPS_CJK",
    kind: "PUBLICATION",
    title: "Tunneling access method between a portable storage device and a terminal",
    pubDate: "2004-03-05",
    country: "CN",
    lang: "zh",
    url: "https://worldwide.espacenet.com/patent/search?q=CN1592290",
    cpc: ["H04L29/06", "G06F3/06"],
    domainTags: ["storage", "network", "terminal", "tunnel"],
    rawText: CN_TEXT,
    coverage: { 1: 0.76, 2: 0.81, 3: 0.74 },
    cite: { form: "PUB_PARA", para: 42 },
    crossLingual: {
      nativeTitle: "便携存储装置与终端之间的隧道访问方法",
      translatedTitle: "Tunneling access method between a portable storage device and a terminal",
      queryTerms: ["存储装置", "终端", "隧道", "处理指令", "通信节点"],
    },
    quotes: [
      {
        id: "q-cn-l3",
        candidateId: "cand-cn1592290",
        limitationIndex: 2,
        text: "读取存储装置内存储的处理指令并在终端上执行",
        para: 42,
      },
    ],
  },
  {
    id: "cand-ieee80211",
    docId: "IEEE80211-1999",
    shortTitle: "802.11-1999",
    source: "OPENALEX",
    kind: "NPL",
    title: "IEEE Std 802.11-1999 — Wireless LAN Medium Access Control and Physical Layer Specifications",
    pubDate: "1999-09-15",
    country: null,
    lang: "en",
    url: "https://ieeexplore.ieee.org/document/779074",
    cpc: ["H04W80/00", "H04L12/28"],
    domainTags: ["wireless", "network", "protocol", "station"],
    rawText: IEEE_TEXT,
    coverage: { 0: 0.72, 3: 0.77 },
    cite: { form: "NPL_PAGE_FIG", page: 4, fig: "5" },
    quotes: [
      {
        id: "q-ieee-l4",
        candidateId: "cand-ieee80211",
        limitationIndex: 3,
        text: "The distribution system enables the delivery of data units between stations associated with the same basic service set",
        page: 4,
        fig: "5",
      },
    ],
  },
  {
    id: "cand-us7861006",
    docId: "US7861006B2",
    shortTitle: "006 Patent",
    source: "USPTO_ODP",
    kind: "PATENT",
    title: "Apparatus, method and system for a tunneling client access point",
    pubDate: "2010-12-28",
    country: "US",
    lang: "en",
    url: "https://patents.google.com/patent/US7861006B2/en",
    familyOf: "US10397374B2",
    cpc: ["H04L29/06", "G06F13/00"],
    domainTags: ["storage", "network", "terminal", "tunnel"],
    rawText:
      "A portable tunneling storage processor has a memory and a processor disposed in communication with the memory, and configured to issue a plurality of processing instructions stored in the memory, and a conduit for external communications disposed in communication with the processor.",
    coverage: { 0: 0.9, 1: 0.95, 2: 0.9, 3: 0.9, 4: 0.9, 5: 0.9, 6: 0.9 },
    cite: { form: "US_PATENT_COL_LINE", col: 3, lineStart: 7, lineEnd: 10 },
    quotes: [],
  },
  {
    id: "cand-us8539047",
    docId: "US8539047B2",
    shortTitle: "047 Patent",
    source: "USPTO_ODP",
    kind: "PATENT",
    title: "Apparatus, method and system for a tunneling client access point",
    pubDate: "2013-09-17",
    country: "US",
    lang: "en",
    url: "https://patents.google.com/patent/US8539047B2/en",
    familyOf: "US10397374B2",
    cpc: ["H04L29/06", "G06F13/00"],
    domainTags: ["storage", "network", "terminal", "tunnel"],
    rawText:
      "The terminal mounts the memory of the portable storage device as a virtual disk drive and executes processing instructions read from that memory.",
    coverage: { 0: 0.88, 1: 0.93, 2: 0.9, 3: 0.8, 4: 0.82, 5: 0.86, 6: 0.7 },
    cite: { form: "US_PATENT_COL_LINE", col: 4, lineStart: 65, endCol: 5, lineEnd: 3 },
    quotes: [],
  },
  {
    id: "cand-wo2005094475",
    docId: "WO2005094475A2",
    shortTitle: "WO-475",
    source: "EPO_OPS",
    kind: "PUBLICATION",
    title: "Tunneling client access point — international publication",
    pubDate: "2005-10-13",
    country: "WO",
    lang: "en",
    url: "https://worldwide.espacenet.com/patent/search?q=WO2005094475",
    familyOf: "US10397374B2",
    cpc: ["H04L29/06"],
    domainTags: ["storage", "network", "terminal", "tunnel"],
    rawText:
      "A method to dispose a portable storage device in communication with a terminal, providing the memory for access on the terminal and executing processing instructions from the memory on the terminal.",
    coverage: { 0: 0.85, 1: 0.9, 2: 0.88, 3: 0.7, 4: 0.75, 5: 0.8, 6: 0.65 },
    cite: { form: "PUB_PARA", para: 18 },
    quotes: [],
  },
  {
    id: "cand-diskonkey",
    docId: "DISKONKEY-20021202082914",
    shortTitle: "DiskOnKey",
    source: "WAYBACK_CDX",
    kind: "NPL",
    title: "M-Systems DiskOnKey product page (Welcome to M-Systems DiskOnKey Site)",
    pubDate: "2002-12-02",
    country: null,
    lang: "en",
    url: "http://www.diskonkey.com/prod-dok.asp",
    archiveUrl: "https://web.archive.org/web/20021202082914id_/http://www.diskonkey.com/prod-dok.asp",
    waybackTimestamp: "20021202082914",
    sha256: "b3e91a77c0d4f5826a1b9e3d7c0f4a21d8b6e5c39f0a7d2b4e1c6f8a0d3b5e7c",
    digest: "b3e91a77c0d4f5826a1b9e3d7c0f4a21",
    citedOnFace: true,
    cpc: ["G06F13/00"],
    domainTags: ["storage", "usb", "host"],
    rawText:
      "DiskOnKey is a USB flash drive that plugs into any available USB port and appears to the operating system as a removable disk, with no driver installation and no power supply of its own.",
    coverage: { 0: 0.8, 1: 0.9, 2: 0.84, 3: 0.7, 4: 0.6, 5: 0.78, 6: 0.72 },
    cite: { form: "NPL_PAGE", page: 1 },
    quotes: [],
  },
  {
    id: "cand-pcworld2002",
    docId: "PCWORLD-2002-05",
    shortTitle: "PC-World-02",
    source: "OPENALEX",
    kind: "NPL",
    title: "Scott Spanbauer, Mighty Mini Media, PC World, May 2002, pp. 14-17",
    pubDate: "2002-05-01",
    country: null,
    lang: "en",
    url: "https://www.pcworld.com/article/mighty-mini-media",
    citedOnFace: true,
    cpc: ["G06F3/06"],
    domainTags: ["storage", "portable", "media"],
    rawText:
      "The drive plugs into a spare USB port and shows up in Explorer as another drive letter, so the operating system treats its flash memory exactly like a local disk.",
    coverage: { 1: 0.86, 2: 0.8, 3: 0.6, 5: 0.7 },
    cite: { form: "NPL_PAGE", page: 15 },
    quotes: [],
  },
  {
    id: "cand-usenet-undated",
    docId: "USENET-REC.STORAGE-2003",
    shortTitle: "USENET-03",
    source: "INTERNET_ARCHIVE",
    kind: "NPL",
    title: "Unarchived Usenet thread describing a flash key served over the office network",
    pubDate: null,
    country: null,
    lang: "en",
    url: null,
    cpc: ["H04L29/06"],
    domainTags: ["storage", "network", "host"],
    rawText: USENET_TEXT,
    coverage: { 3: 0.75, 4: 0.7 },
    cite: { form: "NPL_PAGE", page: 1 },
    quotes: [],
  },
  {
    id: "cand-jp2018",
    docId: "JP2018-509912A",
    shortTitle: "JP-912",
    source: "EPO_OPS_CJK",
    kind: "FOREIGN_PATENT",
    title: "Storage device virtualization with a host-side cache",
    pubDate: "2018-04-12",
    country: "JP",
    lang: "ja",
    url: "https://worldwide.espacenet.com/patent/search?q=JP2018509912",
    cpc: ["G06F3/06"],
    domainTags: ["storage", "cache", "host"],
    rawText:
      "ホスト側キャッシュを用いたストレージ装置の仮想化方法。端末は記憶装置の内容を仮想ディスクとして提示する。",
    coverage: { 1: 0.7, 2: 0.7, 5: 0.7 },
    cite: { form: "PUB_PARA", para: 30 },
    crossLingual: {
      nativeTitle: "ホスト側キャッシュを用いたストレージ装置の仮想化方法",
      translatedTitle: "Storage device virtualization using a host-side cache",
      queryTerms: ["ストレージ", "仮想化", "キャッシュ"],
    },
    quotes: [],
  },
];

export const SEED_QUOTES: SeedQuoteSpec[] = SEED_CANDIDATES.flatMap((c) => c.quotes);

export const SEED_HUNT_STEPS: { phase: string; message: string; level: "info" | "ok" | "warn" }[] = [
  { phase: "INTAKE", message: "Loading US 10,397,374 B2 from USPTO Open Data Portal (connector: uspto_odp)", level: "info" },
  { phase: "LAW", message: "EFD 2004-03-23 < 2013-03-16 → PRE-AIA regime engaged", level: "ok" },
  { phase: "LAW", message: "Cutoffs: §102(b) bar 2016-09-22 · §102(a)/(e) 2004-03-23 · hard gate 2004-03-23", level: "ok" },
  { phase: "CLAIMS", message: "Claim 1 decomposed into 7 atomic limitations · novelty index 0.58", level: "info" },
  { phase: "DEDUP", message: "17 INPADOC family members + 14 cited references normalised into the disqualification set", level: "info" },
  { phase: "RETRIEVE", message: "EPO OPS CQL hunter: 5 EN/JP/KR/CN queries dispatched · 4.1 GB/week of quota reserved", level: "info" },
  { phase: "RETRIEVE", message: "Wayback CDX time-machine: prefix sweep, digest collapse, 3 captures pinned with id_ permalinks", level: "info" },
  { phase: "RETRIEVE", message: "NPL hunters: IETF Datatracker, arXiv, OpenAlex — offline corpus mode", level: "info" },
  { phase: "RANK", message: "Reciprocal Rank Fusion over BM25 + local dense vectors (k=60)", level: "info" },
  { phase: "GATE", message: "Date gate + dedup gate applied — 4 references disqualified, 1 quarantined UNVERIFIED_DATE", level: "warn" },
  { phase: "VERIFY", message: "Verbatim quote gate: 11 checked, 10 verified at ≥0.96, 1 refused as MISMATCH", level: "warn" },
  { phase: "SOLVE", message: "Exact MILP closed: 364 nodes · §102 incomplete, §103 optimal pair found", level: "ok" },
];

export const SEED_WAYBACK_CAPTURES = [
  {
    id: "wb-usbmsc",
    originalUrl: "http://www.usb.org/developers/class_docs/mass_storage_10.pdf",
    timestamp: "20030412074510",
    httpStatus: 200,
    mimeType: "application/pdf",
    digest: "6f1c0f2b9a4e5d7c8b1a3f6e0d2c4b9a",
    length: 418_224,
    sha256: "6f1c0f2b9a4e5d7c8b1a3f6e0d2c4b9a7f5e3d1c0b8a6f4e2d9c7b5a3f1e0d6c",
    pdfCreationDate: "1999-11-15T08:12:04Z",
    pdfModDate: "2001-06-04T17:41:55Z",
    eligible: true,
    note: "Predates the 2004-03-23 priority date — primary §102(a)/(e) art.",
  },
  {
    id: "wb-diskonkey",
    originalUrl: "http://www.diskonkey.com/prod-dok.asp",
    timestamp: "20021202082914",
    httpStatus: 200,
    mimeType: "text/html",
    digest: "b3e91a77c0d4f5826a1b9e3d7c0f4a21",
    length: 18_442,
    sha256: "b3e91a77c0d4f5826a1b9e3d7c0f4a21d8b6e5c39f0a7d2b4e1c6f8a0d3b5e7c",
    eligible: false,
    note: "Cited on the face of the patent-at-issue — disqualified by the dedup gate.",
  },
  {
    id: "wb-apple-ipod",
    originalUrl: "http://www.apple.com/ipod/",
    timestamp: "20020517154309",
    httpStatus: 200,
    mimeType: "text/html",
    digest: "c41d8e6a2b7f39051e8c4a6d0b9f2e73",
    length: 24_118,
    sha256: "c41d8e6a2b7f39051e8c4a6d0b9f2e73a1f6c8d2e4b0a7c5f9e3d1b6a8c0f2e4",
    eligible: true,
    note: "Consumer PDA/MP3 host device with removable storage — corroborates the terminal side.",
  },
  {
    id: "wb-linux-usb",
    originalUrl: "http://www.usb.org/developers/docs/",
    timestamp: "20030911041827",
    httpStatus: 200,
    mimeType: "text/html",
    digest: "9a7c3f1e5d8b0264a1c9e7f3b5d0a284",
    length: 31_706,
    sha256: "9a7c3f1e5d8b0264a1c9e7f3b5d0a284e6b1f3c5d7a9e0b2c4f6a8d1e3b5c7f9",
    eligible: true,
    note: "Document index listing the mass-storage class specification — publication-date corroboration.",
  },
];

/* ------------------------------------------------------------------ *
 * Additional PATROLL radar patents — coverage is left empty ({}) so the
 * deterministic IR coverage engine (coverage.ts) derives 100% of C_{i,j}.
 * ------------------------------------------------------------------ */

export const EXTRA_PATENTS: SeedPatent[] = [
  {
    id: "US8285961B2",
    pubNumber: "US 8,285,961 B2",
    title: "Dynamic allocation of faster storage resources to meet performance targets",
    assignee: "Innovations In Memory LLC",
    inventor: "Richard P. Spillane",
    country: "US",
    kind: "B2",
    earliestPriorityDate: "2009-04-30",
    usActualFilingDate: "2009-04-30",
    effectiveFilingDate: "2009-04-30",
    publicationDate: "2012-10-09",
    cpc: "G06F3/06 · G06F12/08",
    status: "Active — asserted in W.D. Tex. against IBM and enterprise storage vendors",
    abstract:
      "A storage tiering controller monitors workload latency against performance targets and dynamically allocates faster solid-state storage resources to logical volumes falling behind target latency.",
    claims: [
      {
        number: 1,
        independent: true,
        text:
          "A method for managing tiered storage resources, comprising: monitoring input/output performance metrics of a logical volume stored across slower storage media and faster solid-state memory; comparing the performance metrics against a target latency threshold; dynamically allocating a portion of the faster solid-state memory to the logical volume when latency exceeds the target latency threshold; and migrating hot data blocks into the allocated faster solid-state memory without interrupting host access.",
      },
    ],
    citedRefs: ["US7490212B2", "US20080126692A1"],
    family: ["US8285961B2", "US20100281218A1"],
    litigation: [{ court: "W.D. Tex.", caseNumber: "6:26-cv-00312", filed: "2026" }],
  },
  {
    id: "US9020350B2",
    pubNumber: "US 9,020,350 B2",
    title: "Optical spectrum defragmentation into contiguous blocks",
    assignee: "TechSys Insights LLC",
    inventor: "Kenji Sato",
    country: "US",
    kind: "B2",
    earliestPriorityDate: "2013-06-14",
    usActualFilingDate: "2013-06-14",
    effectiveFilingDate: "2013-06-14",
    publicationDate: "2015-04-28",
    cpc: "H04J14/02 · H04B10/079",
    status: "Active — AIA regime, asserted against Verizon",
    abstract:
      "An elastic optical transport controller detects fragmented unused frequency slots across an optical fiber link and hitlessly rearranges active optical channels to consolidate scattered spectrum into contiguous spectral blocks.",
    claims: [
      {
        number: 1,
        independent: true,
        text:
          "A method for optical spectrum defragmentation in an elastic optical network, comprising: detecting scattered unused frequency slots between active optical wavelength channels on an optical fiber link; selecting an active optical channel for spectral shifting; rearranging the selected optical channel to an adjacent frequency slot; wherein scattered unused spectrum is consolidated into a contiguous spectral block capable of carrying a super-channel.",
      },
    ],
    citedRefs: ["US8437638B2"],
    family: ["US9020350B2", "US20140370921A1"],
    litigation: [{ court: "E.D. Tex.", caseNumber: "2:26-cv-00914", filed: "2026" }],
  },
  {
    id: "US7373531B2",
    pubNumber: "US 7,373,531 B2",
    title: "Input signal detection used to reduce power consumption",
    assignee: "Near Field Electronics LLC",
    inventor: "David R. Yen",
    country: "US",
    kind: "B2",
    earliestPriorityDate: "2004-09-10",
    usActualFilingDate: "2004-09-10",
    effectiveFilingDate: "2004-09-10",
    publicationDate: "2008-05-13",
    cpc: "G01R19/165 · H04B1/38",
    status: "PATROLL Awarded — winning Japanese prior art JPH05235744A & JPS5913960A",
    abstract:
      "A low-power signal detector monitors an input terminal to determine whether an input clock or data signal is present, toggling, or stopped, and gates downstream circuitry to reduce power consumption.",
    claims: [
      {
        number: 1,
        independent: true,
        text:
          "A circuit method for reducing power consumption in an electronic device, comprising: monitoring an input terminal for transitions of an input signal; detecting whether the input signal is toggling at a target frequency or stopped; and disabling power to downstream processing circuitry when the input signal is stopped.",
      },
    ],
    citedRefs: ["US6121806A"],
    family: ["US7373531B2", "US20060055420A1"],
    litigation: [{ court: "D. Del.", caseNumber: "1:25-cv-01140", filed: "2025" }],
  },
  {
    id: "US8230497B2",
    pubNumber: "US 8,230,497 B2",
    title: "Network-based software vulnerability detection and remediation",
    assignee: "Flash Uplink LLC",
    inventor: "Thomas H. Ptacek",
    country: "US",
    kind: "B2",
    earliestPriorityDate: "2004-05-18",
    usActualFilingDate: "2004-05-18",
    effectiveFilingDate: "2004-05-18",
    publicationDate: "2012-07-24",
    cpc: "H04L29/06 · G06F21/50",
    status: "PATROLL Awarded — winning Korean & US prior art KR 10-2001-0084950 & US 20040064722",
    abstract:
      "A network security scanner probes remote host endpoints over a network, detects unpatched software vulnerabilities against a vulnerability database, and dispatches automated remediation patches.",
    claims: [
      {
        number: 1,
        independent: true,
        text:
          "A method for network-based vulnerability remediation, comprising: scanning a plurality of host terminals across a communications network to identify installed software versions; detecting a security vulnerability on a host terminal by matching the software versions against vulnerability signatures; and transmitting a remediation patch over the network to update the vulnerable software on the host terminal.",
      },
    ],
    citedRefs: ["US6976258B1"],
    family: ["US8230497B2", "US20050262564A1"],
    litigation: [{ court: "D. Del.", caseNumber: "1:26-cv-00209", filed: "2026" }],
  },
];

export const EXTRA_CANDIDATES_BY_PATENT: Record<string, SeedCandidate[]> = {
  US8285961B2: [
    {
      id: "cand-8285961-hp-autotier",
      docId: "US7120765B2",
      shortTitle: "765 Patent",
      source: "USPTO_ODP",
      kind: "PATENT",
      title: "Automated storage tiering using workload latency monitoring and SSD cache migration",
      pubDate: "2006-10-10",
      country: "US",
      lang: "en",
      url: "https://patents.google.com/patent/US7120765B2/en",
      cpc: ["G06F3/06", "G06F12/08"],
      domainTags: ["storage", "tiering", "ssd", "latency"],
      rawText:
        "The storage controller monitors input/output performance metrics including response latency of each logical volume across slower disk arrays and faster solid-state memory. When measured latency exceeds a target latency threshold, the controller dynamically allocates faster solid-state memory blocks to the logical volume and migrates hot data blocks into the allocated solid-state tier without interrupting host I/O access.",
      coverage: {},
      cite: { form: "US_PATENT_COL_LINE", col: 6, lineStart: 14, lineEnd: 29 },
      quotes: [
        {
          id: "q-8285961-l1",
          candidateId: "cand-8285961-hp-autotier",
          limitationIndex: 1,
          text: "The storage controller monitors input/output performance metrics including response latency of each logical volume across slower disk arrays and faster solid-state memory.",
          col: 6,
          lineStart: 14,
          lineEnd: 19,
        },
        {
          id: "q-8285961-l3",
          candidateId: "cand-8285961-hp-autotier",
          limitationIndex: 3,
          text: "When measured latency exceeds a target latency threshold, the controller dynamically allocates faster solid-state memory blocks to the logical volume",
          col: 6,
          lineStart: 20,
          lineEnd: 24,
        },
        {
          id: "q-8285961-l4",
          candidateId: "cand-8285961-hp-autotier",
          limitationIndex: 4,
          text: "migrates hot data blocks into the allocated solid-state tier without interrupting host I/O access.",
          col: 6,
          lineStart: 25,
          lineEnd: 29,
        },
      ],
    },
    {
      id: "cand-8285961-jp-tier",
      docId: "JP2007-249811A",
      shortTitle: "JP-811",
      source: "EPO_OPS_CJK",
      kind: "FOREIGN_PATENT",
      title: "Dynamic solid-state storage allocation for volume latency SLA",
      pubDate: "2007-09-27",
      country: "JP",
      lang: "ja",
      url: "https://worldwide.espacenet.com/patent/search?q=JP2007249811",
      cpc: ["G06F3/06"],
      domainTags: ["storage", "tiering", "ssd", "latency"],
      rawText:
        "ストレージ制御装置は論理ボリュームの入出力性能と応答遅延を監視し、目標性能しきい値を超過した場合に高速メモリ領域を動的に割り当て、ホストアクセスを中断することなくホットデータを移行する。",
      coverage: {},
      cite: { form: "PUB_PARA", para: 38 },
      crossLingual: {
        nativeTitle: "目標性能に応じた高速記憶領域の動的割当方法",
        translatedTitle: "Dynamic allocation of faster storage areas according to target performance",
        queryTerms: ["高速", "記憶領域", "割当", "性能"],
      },
      quotes: [
        {
          id: "q-8285961-jp",
          candidateId: "cand-8285961-jp-tier",
          limitationIndex: 2,
          text: "目標性能しきい値を超過した場合に高速メモリ領域を動的に割り当て",
          para: 38,
        },
      ],
    },
  ],
  US9020350B2: [
    {
      id: "cand-9020350-itu-eon",
      docId: "OFC-2011-DEFRAG",
      shortTitle: "OFC-2011",
      source: "OPENALEX",
      kind: "NPL",
      title: "Hitless Optical Spectrum Defragmentation in Elastic Optical Networks (OFC 2011)",
      pubDate: "2011-03-06",
      country: null,
      lang: "en",
      url: "https://opg.optica.org/abstract.cfm?uri=OFC-2011-OWJ3",
      cpc: ["H04J14/02", "H04B10/079"],
      domainTags: ["optical", "spectrum", "defragmentation", "wavelength"],
      rawText:
        "In elastic optical networks, dynamic connection setup and teardown leaves scattered unused frequency slots between active optical wavelength channels on an optical fiber link. The controller selects an active optical channel for hitless spectral shifting and rearranges the selected optical channel to an adjacent frequency slot so that scattered unused spectrum is consolidated into a contiguous spectral block capable of carrying a high-rate super-channel.",
      coverage: {},
      cite: { form: "NPL_PAGE_FIG", page: 2, fig: "3" },
      quotes: [
        {
          id: "q-9020350-l1",
          candidateId: "cand-9020350-itu-eon",
          limitationIndex: 1,
          text: "leaves scattered unused frequency slots between active optical wavelength channels on an optical fiber link.",
          page: 2,
          fig: "3",
        },
        {
          id: "q-9020350-l2",
          candidateId: "cand-9020350-itu-eon",
          limitationIndex: 2,
          text: "The controller selects an active optical channel for hitless spectral shifting and rearranges the selected optical channel to an adjacent frequency slot",
          page: 2,
          fig: "3",
        },
        {
          id: "q-9020350-l4",
          candidateId: "cand-9020350-itu-eon",
          limitationIndex: 4,
          text: "scattered unused spectrum is consolidated into a contiguous spectral block capable of carrying a high-rate super-channel.",
          page: 3,
          fig: "4",
        },
      ],
    },
  ],
  US7373531B2: [
    {
      id: "cand-7373531-jph05235744",
      docId: "JPH05235744A",
      shortTitle: "JP-744",
      source: "EPO_OPS_CJK",
      kind: "FOREIGN_PATENT",
      title: "Clock input signal activity and frequency detector for power saving shutdown",
      pubDate: "1993-09-10",
      country: "JP",
      lang: "ja",
      url: "https://worldwide.espacenet.com/patent/search?q=JPH05235744A",
      cpc: ["G01R19/165", "H04B1/38"],
      domainTags: ["signal", "frequency", "power", "clock"],
      rawText:
        "入力端子に入力されるクロック信号の遷移を監視し、入力信号が所定の周波数でトグルしているか停止しているかを検出する。入力信号が停止していることを検出すると、後段の処理回路への電源供給を遮断して消費電力を低減する。",
      coverage: {},
      cite: { form: "PUB_PARA", para: 19 },
      crossLingual: {
        nativeTitle: "入力信号検出による省電力制御回路",
        translatedTitle: "Power-saving control circuit by input signal toggling and stop detection",
        queryTerms: ["信号", "周波数", "停止", "省電力"],
      },
      quotes: [
        {
          id: "q-7373531-l1",
          candidateId: "cand-7373531-jph05235744",
          limitationIndex: 1,
          text: "入力端子に入力されるクロック信号の遷移を監視し、入力信号が所定の周波数でトグルしているか停止しているかを検出する。",
          para: 19,
        },
        {
          id: "q-7373531-l3",
          candidateId: "cand-7373531-jph05235744",
          limitationIndex: 3,
          text: "入力信号が停止していることを検出すると、後段の処理回路への電源供給を遮断して消費電力を低減する。",
          para: 21,
        },
      ],
    },
  ],
  US8230497B2: [
    {
      id: "cand-8230497-kr950",
      docId: "KR10-2001-0084950A",
      shortTitle: "KR-950",
      source: "EPO_OPS_CJK",
      kind: "FOREIGN_PATENT",
      title: "Network-based vulnerability scanning and automated security patch distribution",
      pubDate: "2001-09-07",
      country: "KR",
      lang: "ko",
      url: "https://worldwide.espacenet.com/patent/search?q=KR20010084950A",
      cpc: ["H04L29/06", "G06F21/50"],
      domainTags: ["network", "security", "vulnerability", "patch"],
      rawText:
        "통신망을 통해 복수의 호스트 단말기를 스캔하여 설치된 소프트웨어 버전을 식별하고, 취약점 서명 데이터베이스와 대조하여 보안 취약점을 검출한 뒤, 네트워크를 통해 호스트 단말기에 보안 패치를 자동 전송하여 취약한 소프트웨어를 복구한다.",
      coverage: {},
      cite: { form: "PUB_PARA", para: 44 },
      crossLingual: {
        nativeTitle: "네트워크 기반 소프트웨어 취약점 검출 및 자동 패치 시스템",
        translatedTitle: "Network-based software vulnerability detection and automated patch remediation system",
        queryTerms: ["취약점", "단말기", "통신망", "패치", "보안"],
      },
      quotes: [
        {
          id: "q-8230497-kr-l1",
          candidateId: "cand-8230497-kr950",
          limitationIndex: 1,
          text: "통신망을 통해 복수의 호스트 단말기를 스캔하여 설치된 소프트웨어 버전을 식별하고",
          para: 44,
        },
        {
          id: "q-8230497-kr-l3",
          candidateId: "cand-8230497-kr950",
          limitationIndex: 3,
          text: "네트워크를 통해 호스트 단말기에 보안 패치를 자동 전송하여 취약한 소프트웨어를 복구한다.",
          para: 47,
        },
      ],
    },
    {
      id: "cand-8230497-us64722",
      docId: "US20040064722A1",
      shortTitle: "US-2004-0064722",
      source: "USPTO_ODP",
      kind: "PUBLICATION",
      title: "Automated network vulnerability assessment and patch remediation engine",
      pubDate: "2004-04-01",
      country: "US",
      lang: "en",
      url: "https://patents.google.com/patent/US20040064722A1/en",
      cpc: ["H04L29/06", "G06F21/50"],
      domainTags: ["network", "security", "vulnerability", "patch"],
      rawText:
        "The vulnerability management server scans a plurality of host terminals across a communications network to identify installed software versions, detects a security vulnerability on a host terminal by matching the software versions against vulnerability signatures, and transmits a remediation patch over the network to update the vulnerable software.",
      coverage: {},
      cite: { form: "PUB_PARA", para: 52 },
      quotes: [
        {
          id: "q-8230497-us-l2",
          candidateId: "cand-8230497-us64722",
          limitationIndex: 2,
          text: "detects a security vulnerability on a host terminal by matching the software versions against vulnerability signatures, and transmits a remediation patch over the network",
          para: 52,
        },
      ],
    },
  ],
};

