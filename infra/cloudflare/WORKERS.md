# Deploy PriorArt-Hunter Pro on Cloudflare Workers

Two ways to run this on Cloudflare, and they are not interchangeable. Read §CPU
before choosing — the free plan's limit decides which one you need.

## What the free plan actually gives

Verified against Cloudflare's Limits and Pricing docs, November 2026:

| Limit | Workers Free | Workers Paid ($5/mo) |
| --- | --- | --- |
| Requests | **100,000/day** | 10 million/month included |
| **CPU per HTTP request** | **10 ms** | 30 s (default), up to 5 min |
| CPU per Cron Trigger | 10 ms | 30 s |
| Wall time, HTTP | **No limit** while the client is connected | same |
| Wall time, Cron | 15 min | 15 min |
| Subrequests | 50 per invocation | 10,000 |
| Cron Triggers per account | **5** | 250 |
| Minimum Cron interval | 1 minute | 1 minute |
| Hyperdrive queries | 100,000/day | unlimited |

Two of these bite this app specifically:

- **Wall time has no limit for HTTP** — SSE (`/api/hunt/*/events`, ~2.5 s) and
  the chunked `verify-corpus` requests (3–20 s) are fine. Waiting on `fetch()`
  does not count as CPU.
- **10 ms CPU is the real constraint.** It counts only your own code, not
  network waits — but this app does a lot of its own work: claim
  decomposition, BM25, local dense embeddings, difflib quote matching, coverage
  matrix, and `docx` packaging.

## CPU budget, endpoint by endpoint

| Endpoint | Work | On Free (10 ms) |
| --- | --- | --- |
| `GET /api/health`, `/api/contests` | trivial | ✅ safe |
| `GET /api/hunt/:id` | decomposition + coverage + BM25 + quote gate | ⚠️ borderline |
| `POST /api/verify-corpus/:id {ref}` | one fetch + one re-verify | ✅ safe (mostly I/O) |
| `GET /api/filing/:id?format=docx` | zip packaging of the pack | ⚠️ risky |
| `GET /patent/:id` (SSR dossier) | React render + full analysis | ⚠️ risky |
| `GET /hunt/:id` (SSR workbench) | React render + full analysis | ⚠️ risky |

### What was already changed to fit

1. **`src/lib/coverage.ts` — bounded windowing.** The 476 KB RFC 3720 was
   producing ~8 000 passage windows, each embedded once per limitation — about
   336 000 embeddings. Windows are now stride-sampled to 60 sentences (the
   whole document is still represented; RFC 3720 §10.2.1 sits at byte 239 003,
   so taking only the head would miss it) and each passage is embedded **once**
   instead of once per limitation. Roughly 7× less CPU, and it also speeds up
   the self-hosted deployment.
2. **`src/db/index.ts` — per-request client.** Cloudflare invalidates sockets
   between invocations, so a shared `Pool` breaks. `db` now resolves lazily:
   one pooled client per process on Node (unchanged behaviour), one
   single-use client per request on Workers. Hyperdrive is used when bound.
3. **`next.config.ts` — `outputFileTracingIncludes`.** `pg@8.20` gates a
   `require("pg-cloudflare")` behind a runtime check Next's tracer cannot
   follow, so the OpenNext esbuild pass fails without it
   ([opennextjs#1214](https://github.com/opennextjs/opennextjs-cloudflare/issues/1214)).

If the ⚠️ endpoints still return **Error 1102** (`Worker exceeded resource
limits`), the honest options are Workers Paid ($5/mo, 30 s CPU) or keeping an
origin for the workbench and using Workers only for the read-heavy dossier
pages.

## Deploy

### 1. Database

Workers cannot run Postgres, so use a hosted one:

- **Neon** free tier — 0.5 GB, does not expire
- **Supabase** free tier — 500 MB

### 2. Hyperdrive (recommended — pools at the edge, caches queries)

```bash
npx wrangler hyperdrive create priorart-pg \
  --connection-string="postgresql://user:pass@host:5432/db?sslmode=require"
# → outputs an id; paste it into wrangler.jsonc:
#   "hyperdrive": [{ "binding": "HYPERDRIVE", "id": "<that id>" }]
```

Without Hyperdrive, set a direct connection instead:

```bash
npx wrangler secret put DATABASE_URL
```

### 3. Build and deploy the app

```bash
npx opennextjs-cloudflare build
npx opennextjs-cloudflare deploy
```

First deploy gives you `<name>.<subdomain>.workers.dev`. Then:

```bash
npx wrangler hyperdrive query priorart-pg --command "select 1"   # connectivity
npx opennextjs-cloudflare preview                               # local, needs wrangler
```

Apply the schema to the hosted database once:

```bash
DATABASE_URL="postgresql://…" npx drizzle-kit push --force
```

### 4. Cron Trigger worker (PATROLL watcher)

Separate Worker so it spends one of the five free triggers rather than
competing with the app:

```bash
cd infra/cloudflare/cron
# edit wrangler.jsonc → vars.APP_ORIGIN to your workers.dev or custom domain
npx wrangler deploy
```

It runs `*/15 * * * *` and calls `POST /api/searches/run` then
`POST /api/notify`. Both endpoints accept a bearer token when
`PATROLL_WATCH_SECRET` is set on **both** sides:

```bash
npx wrangler secret put PATROLL_WATCH_SECRET        # app
cd infra/cloudflare/cron && npx wrangler secret put PATROLL_WATCH_SECRET   # worker
```

Unset on both sides = the endpoints stay open, which is fine for a private
deployment but not for a public one that has a Telegram token configured.

### 5. Custom domain

Add a route in `wrangler.jsonc`:

```jsonc
"routes": [{ "pattern": "priorart-hunter.com", "custom_domain": true }]
```

Then in the Cloudflare dashboard: **SSL/TLS → Overview → Full (strict)** — never
Flexible, or the origin's HTTP→HTTPS redirect loops. Cache Rules and the
Rocket Loader warning are in
[`CLOUDFLARE.md`](./CLOUDFLARE.md) — they apply identically here.

## Free vs. the origin alternative

| | Workers Free | Cloudflare + EC2/VPS origin |
| --- | --- | --- |
| Cost | $0 for 100k req/day, **then blocked** (Error 1027) | $0 for 6 months, then ~$3.60/mo |
| CPU | 10 ms/req — analysis endpoints at risk | unrestricted |
| Bandwidth | unlimited | unlimited (Cloudflare) |
| Cron | 5 triggers, min 1 min | systemd timer, any interval |
| Postgres | must be external (Neon/Supabase) | runs on the box |
| Cold start | none | none |
| Custom domain | free SSL | free SSL (Origin CA, 15 years) |

**Recommendation:** for the traffic goal, Workers Free is genuinely good — the
dossier pages are the SEO surface and Cloudflare's edge makes them fast
worldwide at $0 with no bandwidth cap. Run the workbench (hunt, matrix,
filing export) behind Workers Paid or on the origin once a real researcher
uses it daily. The two paths share the same codebase; `src/db/index.ts` picks
the runtime automatically.

## Verify

```bash
curl -fsS https://priorart-hunter.workers.dev/api/health
curl -fsS https://priorart-hunter.workers.dev/api/contests | jq .summary

# SSE survives the edge (no limit on HTTP wall time):
timeout 6 curl -fsSN https://priorart-hunter.workers.dev/api/hunt/US10397374B2/events | head -4

# Chunked audit — one reference, one request, far inside 100 s:
curl -fsS -X POST https://priorart-hunter.workers.dev/api/verify-corpus/US10397374B2 \
  -H 'content-type: application/json' -d '{"live":true,"ref":"RFC3720"}' | jq .summary

# Cron worker
npx wrangler tail                         # in infra/cloudflare/cron
# wait for a */15 boundary, expect:
#   watches: 200
#   closing alerts: 200
```
