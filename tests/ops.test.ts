import { describe, expect, it } from "vitest";

import { parseOpsAbstracts, parseOpsPublications } from "@/lib/ops_client";
import { buildHuntCql, huntCrossLingual, offlineHits, type HuntQuery } from "@/lib/epo_hunter";
import { buildCdxQuery } from "@/lib/connectors";

const QUERY: HuntQuery = {
  languages: ["ja", "ko", "zh", "de"],
  terms: {
    ja: ["記憶装置", "端末"],
    ko: ["저장장치"],
    zh: ["存储装置"],
    de: ["Datenträger"],
  },
  cutoff: "2004-03-23",
  classifications: ["H04L29/06"],
};

const OPS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<ops:ops world-patent-data="http://www.epo.org">
 <ops:biblio-search total-result-count="2">
  <ops:search-result>
   <ops:publication-reference document-id-type="docdb">
    <document-id>
     <country>JP</country><doc-number>2004178427</doc-number><kind>A</kind>
     <date>20040219</date>
    </document-id>
   </ops:publication-reference>
   <ops:publication-reference document-id-type="docdb">
    <document-id>
     <country>DE</country><doc-number>10359807</doc-number><kind>A1</kind>
     <date>20040701</date>
    </document-id>
   </ops:publication-reference>
  </ops:search-result>
 </ops:biblio-search>
 <ops:invention-title lang="ja">携帯型記憶装置と端末間のトンネル通信方法</ops:invention-title>
 <ops:invention-title lang="en">Tunneling communication method between a portable memory device and a terminal</ops:invention-title>
</ops:ops>`;

describe("CQL construction", () => {
  it("builds a quoted, date-bounded, classification-scoped query", () => {
    const cql = buildHuntCql(QUERY);
    expect(cql).toContain('"記憶装置"');
    expect(cql).toContain('"Datenträger"');
    expect(cql).toContain('pd within "19000101" "20040323"');
    expect(cql).toContain("cpc=H04L29/06");
    expect(cql).toContain(" and ");
  });

  it("parenthesises the language clauses so the date binds to all of them", () => {
    const cql = buildHuntCql(QUERY);
    // The whole `or` chain must be wrapped, or `…de") and pd within…` would
    // leave Japanese and Korean results unbounded by the cutoff.
    expect(cql.startsWith("((")).toBe(true);
    expect(cql.indexOf('la="ja"')).toBeLessThan(cql.indexOf("pd within"));
    expect(cql.lastIndexOf('or la="de"')).toBeLessThan(cql.indexOf("pd within"));
    expect(cql.endsWith('(cpc=H04L29/06)')).toBe(true);
  });

  it("scopes each clause to its own language", () => {
    const cql = buildHuntCql(QUERY);
    expect((cql.match(/la="ja"/g) ?? [])).toHaveLength(1);
    expect((cql.match(/la="ko"/g) ?? [])).toHaveLength(1);
    expect((cql.match(/la="de"/g) ?? [])).toHaveLength(1);
  });

  it("searches both title and abstract for each term", () => {
    const cql = buildHuntCql({ ...QUERY, languages: ["ja"], terms: { ja: ["記憶装置"] } });
    expect(cql).toContain('ti="記憶装置"');
    expect(cql).toContain('ab="記憶装置"');
    expect(cql).toContain('la="ja"');
  });

  it("falls back to an English title/abstract query when no terms are supplied", () => {
    const cql = buildHuntCql({ ...QUERY, terms: {} });
    expect(cql).toContain('ti="tunneling"');
    expect(cql).toContain('ab="tunneling"');
    expect(cql).toContain('pd within "19000101" "20040323"');
  });
});

describe("OPS XML parsing", () => {
  it("extracts every publication reference with country, number, kind and date", () => {
    const pubs = parseOpsPublications(OPS_XML);
    expect(pubs).toHaveLength(2);
    expect(pubs[0].docId).toBe("JP2004178427A");
    expect(pubs[0].country).toBe("JP");
    expect(pubs[0].kind).toBe("A");
    expect(pubs[1].docId).toBe("DE10359807A1");
    expect(pubs[1].date).toBe("20040701");
  });

  it("reads invention titles with their language attribute", () => {
    const pubs = parseOpsPublications(OPS_XML, 1);
    expect(pubs).toHaveLength(1);
  });

  it("tolerates unprefixed tags and returns nothing on garbage", () => {
    expect(parseOpsPublications("<html><body>no data</body></html>")).toEqual([]);
    expect(parseOpsPublications("")).toEqual([]);
  });

  it("collects abstracts keyed by document number", () => {
    const xml = `<ops:abstract><document-id><doc-number>2004178427</doc-number></document-id>携帯型記憶装置を端末に接続する。</ops:abstract>`;
    const map = parseOpsAbstracts(xml);
    expect(map.get("2004178427")).toContain("携帯型記憶装置");
  });
});

describe("offline hunt (the $0 path every test runs)", () => {
  it("returns bundled cross-lingual candidates without spending bytes", async () => {
    const result = await huntCrossLingual({ ...QUERY, live: false });
    expect(result.mode).toBe("offline");
    expect(result.bytesSpent).toBe(0);
    expect(result.hits.length).toBeGreaterThan(0);
    expect(result.attempts[0].step).toBe("corpus");
    expect(result.attempts[0].note).toContain("offline");
    expect(result.cql).toContain('la="ja"');
  });

  it("flags which hits predate the controlling cutoff", async () => {
    const result = await huntCrossLingual({ ...QUERY, live: false });
    const before = result.hits.filter((h) => h.predatesCutoff);
    const after = result.hits.filter((h) => !h.predatesCutoff);
    expect(before.length).toBeGreaterThan(0);
    expect(after.some((h) => h.pubDate === "2018-04-12")).toBe(true);
  });

  it("maps language codes onto publication country codes", () => {
    const japanese = offlineHits({ ...QUERY, languages: ["ja"] }, 25);
    expect(japanese.every((h) => h.country === "JP")).toBe(true);

    const korean = offlineHits({ ...QUERY, languages: ["ko"] }, 25);
    expect(korean.every((h) => h.country === "KR")).toBe(true);

    const german = offlineHits({ ...QUERY, languages: ["de"] }, 25);
    expect(german.every((h) => h.country === "DE")).toBe(true);
  });

  it("respects the requested limit", () => {
    expect(offlineHits({ ...QUERY, languages: ["ja", "ko", "zh", "de"] }, 2)).toHaveLength(2);
  });

  it("gives every hit an Espacenet URL", async () => {
    const result = await huntCrossLingual({ ...QUERY, live: false });
    for (const h of result.hits) {
      expect(h.url).toContain("worldwide.espacenet.com");
      expect(h.titles.length).toBeGreaterThan(0);
    }
  });
});

describe("CDX query string", () => {
  it("collapses digests and filters to HTTP 200", () => {
    const q = buildCdxQuery({ url: "usb.org/developers/*", from: "2002", to: "2004" });
    expect(q.startsWith("https://web.archive.org/cdx/search/cdx?")).toBe(true);
    expect(q).toContain("url=usb.org%2Fdevelopers%2F*");
    expect(q).toContain("collapse=digest");
    expect(q).toContain("filter=statuscode%3A200");
    expect(q).toContain("from=2002");
    expect(q).toContain("to=2004");
  });

  it("applies the default limit", () => {
    expect(buildCdxQuery({ url: "example.com" })).toContain("limit=25");
    expect(buildCdxQuery({ url: "example.com", limit: 5 })).toContain("limit=5");
  });
});
