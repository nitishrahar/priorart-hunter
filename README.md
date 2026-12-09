# PriorArt-Hunter Pro

**Cross-lingual patent & Wayback NPL invalidity engine — PATROLL bounty hunting, statutory date
gating, cross-lingual CJK/DE retrieval, time-machine NPL auditing and Pearl-ready claim charts.**

A single Next.js (App Router) application: typed engine modules in `src/lib/`, route handlers as the
API layer, PostgreSQL + Drizzle for operational state, and a litigation-docket interface built for
density rather than decoration.

```bash
npm install
npx drizzle-kit push          # create contests / patents / hunt_jobs / candidates / quotes
npm run build && npm start    # or: npm run dev
open http://localhost:3000
```

The corpus seeds itself on first request, so a fresh database is enough.

---

## 1. Architecture

```
src/
├── app/
│   ├── page.tsx                          # PATROLL bounty radar + instant patent intake terminal
│   ├── hunt/[patentId]/page.tsx          # claim-element matrix workbench (3 panes)
│   ├── time-machine/[patentId]/page.tsx  # cross-lingual CJK/DE + Wayback CDX explorer
│   ├── export/[patentId]/page.tsx        # Pearl claim chart builder + .docx export
│   ├── patent/[pubNumber]/page.tsx       # programmatic SEO invalidity dossier (US PTAB + UPC)
│   └── api/
│       ├── contests/route.ts             # GET radar · POST intake (date engine)
│       ├── hunt/[patentId]/route.ts      # GET analysis · POST queue job
│       ├── hunt/[patentId]/events/route.ts  # SSE progress stream
│       ├── matrix/[patentId]/route.ts    # GET matrix · POST manual overrides → re-solve
│       ├── export/[patentId]/route.ts    # ?format=json | docx | dossier
│       ├── dossier/[pubNumber]/route.ts  # SEO dossier payload (+ FAQPage JSON-LD)
│       ├── wayback/route.ts              # CDX sweep, live or offline
│       ├── config/route.ts               # redacted runtime configuration
│       └── health/route.ts
├── lib/
│   ├── law.ts              # Pre-AIA / AIA / EPC-UPC cutoffs, doc-ID normaliser, dedup gate
│   ├── claims.ts           # deterministic claim → atomic limitation parser + novelty weights
│   ├── citation.ts         # strict PATROLL/Pearl citation + Wayback proof blocks
│   ├── quote.ts            # zero-tolerance verbatim verifier (difflib ratio ≥ 0.96)
│   ├── solver.ts           # exact binary ILP: §102 single reference, §103 combination ≤ 3
│   ├── rerank.ts           # BM25 + local dense embedding + Reciprocal Rank Fusion (k=60)
│   ├── config.ts           # env-driven settings, zero paid keys required
│   ├── llm_adapter.ts      # none|anthropic|openai|gemini|openrouter|ollama + offline fallback
│   ├── connectors.ts       # Wayback CDX, EPO CQL builder, quota guard
│   ├── pipeline.ts         # law gate → dedup gate → rank → quote gate → optimise
│   ├── store.ts            # Drizzle access with a bundled-corpus fallback
│   └── seed.ts             # PATROLL ledger + patent-at-issue + candidate corpus
├── components/             # docket rail, radar, intake terminal, workbench, time machine, stamp
└── db/schema.ts            # contests · patents · hunt_jobs · candidates · quotes
```

### Why this shape

* **One computed truth.** `pipeline.analyze()` is pure; the workbench, SSE stream, export builder and
  dossier all read the same analysis, so a number can never disagree with itself across pages.
* **Every read survives a dead dependency.** Store reads fall back to the bundled corpus, connectors
  fall back to offline captures, the LLM adapter falls back to the deterministic path. No request
  dead-ends.
* **Exact, not heuristic.** The optimiser enumerates the feasible set (6 singles + C(6,2) + C(6,3) =
  41 nodes on the seeded corpus), which is the proven optimum for a binary linear objective — no
  relaxation, no rounding, no greedy approximation.

---

## 2. Statutory rules enforced in code

| Rule | Where |
| --- | --- |
| Pre-AIA when EFD < 2013-03-16, AIA at/after | `law.determineRegime` |
| §102(b) one-year bar = US actual filing − 1 year | `law.computeCutoffs` |
| §102(a)/(e) cutoff = earliest priority date | `law.computeCutoffs` |
| §102(a)(1)/(a)(2) global + secret prior art (AIA) | `law.computeCutoffs` |
| EPC Art. 54(2)/(3) absolute novelty (UPC) | `law.computeCutoffs` |
| `publication_date >= cutoff` → hard reject | `law.gateCandidate` |
| missing date → `UNVERIFIED_DATE` quarantine, never ranked | `law.gateCandidate` |
| cited-on-face + INPADOC family disqualification | `law.disqualify` |
| kind-code / leading-zero drift immunity | `law.normalizeDocId` |
| PATROLL/Pearl citation formats | `citation.formatCitation` |
| Wayback `id_` permalink + timestamp + PDF dates + SHA-256 | `citation.buildArchivalProof` |
| verbatim quotes verified ≥ 0.96 with raw offsets | `quote.verifyQuote` |
| §102 vs §103 exact integer programme | `solver.solve` |

---

## 3. API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/contests` | PATROLL radar + aggregate bounty summary |
| `POST` | `/api/contests` | intake `{patentNumber, earliestPriorityDate?, usActualFilingDate?}` → regime + cutoffs |
| `GET` | `/api/hunt/:patentId` | full analysis: cutoffs, gated candidates, verified quotes, solver |
| `POST` | `/api/hunt/:patentId` | queue an async hunt |
| `GET` | `/api/hunt/:patentId/events` | SSE: `open` → `step`×12 → `done` |
| `GET` | `/api/matrix/:patentId` | coverage matrix + §102/§103 report |
| `POST` | `/api/matrix/:patentId` | `{overrides:[{refId,limitationIndex,score}]}` → exact re-solve |
| `GET` | `/api/export/:patentId?format=json\|docx\|dossier` | Pearl JSON (SHA-256 audited), real `.docx`, dossier |
| `GET` | `/api/dossier/:pubNumber` | SEO dossier payload with FAQPage JSON-LD |
| `GET` | `/api/wayback?url=…&live=1` | CDX sweep, live or bundled |
| `GET` | `/api/config` | redacted runtime configuration + quota |
| `GET` | `/api/health` | healthcheck |

```bash
curl -s -X POST localhost:3000/api/contests -H 'content-type: application/json' \
  -d '{"patentNumber":"US 10,397,374 B2"}' | jq .cutoffs
curl -sN localhost:3000/api/hunt/US10397374B2/events | head
curl -s 'localhost:3000/api/export/US10397374B2?format=docx' -o chart.docx
```

---

## 4. Configuration

Everything is optional. Defaults are deterministic and cost nothing.

| Variable | Default | Effect |
| --- | --- | --- |
| `DATABASE_URL` | — | PostgreSQL connection (Drizzle) |
| `LLM_PROVIDER` | `none` | `none\|anthropic\|openai\|gemini\|openrouter\|ollama` |
| `LLM_MODEL` / `LLM_BASE_URL` | per provider | model + endpoint override |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` | unset | only read server-side, never exposed |
| `EMBEDDING_PROVIDER` | `local_e5` | `local_e5\|bm25_only\|openai` |
| `CONNECTOR_MODE` | `offline` | `offline\|live` external retrieval |
| `WAYBACK_LIVE` | `0` | `1` to sweep the live CDX API |
| `EPO_OPS_KEY`, `USPTO_API_KEY` | unset | enables live bibliographic fetch |
| `EPO_WEEKLY_QUOTA_BYTES` | `4200000000` | 4 GB/week fair-use guard |
| `EPO_WEEKLY_USED_BYTES` | `1370000000` | consumed bytes reported by `/api/config` |

**Never used:** `api.patentsview.org` (410 Gone) and the paused `search.patentsview.org`. Live
bibliographic retrieval goes through the USPTO Open Data Portal (`https://api.uspto.gov/api/v1/`),
EPO OPS REST v3.2 (`https://ops.epo.org/3.2/rest-services/`), and a Google Patents structured
HTML parser as the zero-key fallback.

---

## 5. Verification

```bash
# unit + integration invariants (100 assertions across 7 suites)
npx vitest run

# types
npx next typegen && npx tsc --noEmit --pretty false

# production build
npm run build

# schema
npx drizzle-kit push

# live endpoints
curl -s localhost:3000/api/health
curl -s localhost:3000/api/contests | jq .summary
curl -s -X POST localhost:3000/api/contests -H 'content-type: application/json' \
  -d '{"patentNumber":"US 10,397,374 B2"}' | jq '.cutoffs.bars'
curl -s localhost:3000/api/hunt/US10397374B2 | jq '{stats, single: .solver.anticipation.shortTitle, combo: .solver.obviousness.shortTitles}'
curl -s 'localhost:3000/api/export/US10397374B2?format=docx' -o /tmp/chart.docx && file /tmp/chart.docx

# browser end-to-end (requires @playwright/test + chromium)
npm i -D @playwright/test && npx playwright install chromium
npx playwright test infra/e2e --config infra/e2e/playwright.config.ts
```

Test suites: `tests/law.test.ts` (regimes, cutoffs, date gate, normalisation, dedup),
`tests/claims.test.ts` (decomposition, weights, determinism), `tests/citation.test.ts` (PATROLL
formats, proof blocks), `tests/quote.test.ts` (exact / normalised / refused quotations),
`tests/solver.test.ts` (§102, §103, τ boundary, bonuses, determinism),
`tests/rerank.test.ts` (BM25, embeddings, RRF), `tests/corpus.test.ts` (end-to-end over the
bundled corpus: 6 eligible, 3 `OWN_FAMILY`, 2 `CITED_ON_FACE`, 1 quarantined, 1 rejected,
10 verified quotes, 1 refused, §103 pair at 100%).

---

## 6. Deployment

```bash
docker compose -f infra/docker-compose.yml up -d --build
docker compose -f infra/docker-compose.yml exec app npx drizzle-kit push
```

Or on a bare VPS with systemd:

```bash
sudo cp infra/systemd/*.service infra/systemd/*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now priorart-api.service
sudo systemctl enable --now priorart-patroll-watch.timer   # 15-minute radar poll
```

`infra/nginx.conf` terminates TLS and disables proxy buffering on `/api/hunt/*/events` so the SSE
progress stream is not buffered. `infra/systemd/priorart-patroll-watch.service` snapshots the radar
to `/var/lib/priorart/` and can notify a self-hosted Telegram bot on new or closing contests.

---

## 7. Data provenance

* **PATROLL ledger** reflects published Unified Patents contest posts: patent numbers, owners,
  bounties, expiry dates, asserted parties and awarded winning references.
* **Patent-at-issue** `US 10,397,374 B2` (IOENGINE, LLC) uses its real priority chain
  (2004-03-23 → Pre-AIA), application/publication dates, CPCs, INPADOC family, face-of-patent
  citations and 2026 litigation dockets.
* **Candidate reference excerpts** are bundled demonstration samples so the pipeline is offline and
  deterministic at $0. Set `CONNECTOR_MODE=live` (and `WAYBACK_LIVE=1`) to ingest real documents
  from USPTO ODP, EPO OPS, IETF Datatracker and the Wayback CDX API.
* The verifier checks quotations against the stored source text of the document the platform
  ingested; it never asserts a quotation is present in a document it has not read.

---

## 8. Interface

Light institutional legal-quant, not a dark dashboard: `#F8FAFC` paper, hairline-ruled ledger rows
instead of card grids, a fixed docket rail, Instrument Serif against Inter with IBM Plex Mono for
every patent number, CPC code, date and bounty (`font-variant-numeric: tabular-nums` throughout),
legal cobalt `#1D4ED8`, verified emerald `#047857`, missing-limitation crimson `#B91C1C`, date
warning amber `#B45309`. Motion is machined — 140–220 ms state changes, a typewriter SSE log, a
verification tick that snaps down the matrix, and a rubber stamp that settles onto the winning
combination. All of it disabled under `prefers-reduced-motion`.
