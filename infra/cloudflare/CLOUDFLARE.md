# Cloudflare in front of PriorArt-Hunter Pro (free plan)

Cloudflare free is the right front door for this app, and it is better than
CloudFront for the traffic question, because Cloudflare free has **no
bandwidth cap and no request cap**. AWS CloudFront's always-free allowance is
1 TB/month and then $0.09/GB — a viral article can cost real money. Cloudflare
does not.

This guide assumes an origin on a single VPS or EC2 instance running the
`infra/docker-compose.yml` stack.

## 1. What Cloudflare free actually gives

| Capability | Cloudflare free | AWS CloudFront always-free |
| --- | --- | --- |
| Bandwidth | **Unlimited** | 1 TB/month, then $0.09/GB |
| Requests | **Unlimited** | 1,000,000/month |
| SSL | Universal SSL, auto-renewed | ACM, free |
| DDoS protection | Included, unmetered | AWS Shield Standard |
| Cache purge API | 1,000/day | 1,000/month |
| Proxy timeout | **100 s** | CloudFront default 60 s |
| WAF rules | 5 free custom rules | None |

The 100-second proxy timeout is the one limit that touches this app — see §5.

## 2. DNS

Add the site to Cloudflare, then point the registrar at the two nameservers
Cloudflare issues. Then:

```
A      @      <ORIGIN_PUBLIC_IP>     Proxied (orange cloud)
CNAME  www    priorart-hunter.com    Proxied (orange cloud)
```

Do **not** add a record for `ssh` or any admin host as Proxied — leave those
DNS-only (grey) or off entirely.

## 3. SSL/TLS — use an Origin CA certificate, not certbot

Set **SSL/TLS → Overview → Full (strict)**. Never "Flexible": Flexible makes
Cloudflare talk plain HTTP to the origin, and because `infra/nginx.conf`
redirects every port-80 request to HTTPS you get an **infinite redirect loop**.

Rather than Let's Encrypt and a renewal cron, issue a **Cloudflare Origin CA
certificate** — free, trusted only by Cloudflare, valid **15 years**, so it
never needs renewing while Cloudflare fronts the origin.

```
SSL/TLS → Origin Server → Create Certificate
  Hostnames:  priorart-hunter.com, *.priorart-hunter.com
  Validity:   15 years
```

Copy the two blocks onto the origin at exactly the paths `infra/nginx.conf`
already mounts:

```bash
sudo mkdir -p /opt/priorart-hunter/infra/tls
sudo tee    /opt/priorart-hunter/infra/tls/fullchain.pem > /dev/null   # Origin CA cert
sudo tee    /opt/priorart-hunter/infra/tls/privkey.pem   > /dev/null   # Origin CA key
sudo chmod 600 /opt/priorart-hunter/infra/tls/privkey.pem
cd /opt/priorart-hunter
docker compose -f infra/docker-compose.yml up -d    # drops the http overlay, nginx takes over
```

No certbot, no renewal timer, no 90-day expiry.

## 4. Cache rules (the whole point)

Dynamic Next.js responses are not cached by default, so cache the assets that
are actually expensive and bypass everything that must never be cached.

**SSL/TLS → Edge Certificates:** enable Always Use HTTPS.

**Caching → Cache Rules** (free plan allows 10):

| # | Rule name | If | Then |
| --- | --- | --- | --- |
| 1 | Cache immutable build assets | URI Path starts with `/_next/static/` | Eligible for cache, Edge TTL 1 year, Browser TTL 1 year |
| 2 | Cache images | URI Path starts with `/images/` | Eligible for cache, Edge TTL 1 month |
| 3 | **Bypass all API** | URI Path starts with `/api/` | **Bypass cache** |

Rule 3 is not optional. `/api/filing/*/format=docx` returns a binary download
whose response header carries the pack's SHA-256; caching it would serve a
stale chart to a researcher who just changed one quotation. `/api/hunt/*/events`
is an SSE stream and must never be buffered.

## 5. The 100-second timeout — and the fix already in the code

Cloudflare's proxy timeout on every plan below Enterprise is **100 seconds**.
Two endpoints matter:

| Endpoint | Time | Verdict |
| --- | --- | --- |
| `GET /api/hunt/:id/events` (SSE) | ~2.5 s — emits a step every 170 ms | Safe. Active, never idle. |
| `POST /api/verify-corpus/:id` (all refs) | **150 s+** measured live | **Would 524.** |
| `POST /api/verify-corpus/:id` `{ref: "RFC3720"}` | 3–20 s | Safe. |

`verify-corpus` was therefore made **chunked**: it now accepts a single `ref`
and audits one reference per request, and `CorpusAuditPanel` loops the eligible
references client-side, rendering each result as it lands. Every request stays
far inside 100 s and progress is visible instead of a hanging bar.

If you add a slower bulk operation later, either chunk it the same way or move
it behind a job + poll using the existing `hunt_jobs` table.

## 6. Turn these off — they break Next.js

| Setting | Where | Why off |
| --- | --- | --- |
| **Rocket Loader** | Speed → Optimization | Injects a script loader that **breaks React hydration**. Non-negotiable. |
| Auto Minify | Speed → Optimization | Rewrites JS; already minified by Next.js. |
| Email Obfuscation | Scrape Shield | Rewrites page text, which can corrupt a rendered quote in a claim chart. |
| Mirage / Polish | Speed | Image rewrites you did not ask for. |

A claim chart that has been silently text-mutated by an intermediary is worse
than no chart — the whole point of the quote verifier is character-exact
fidelity.

## 7. Hide the origin IP

Once you have served traffic directly even once, the origin IP is discoverable
from historic DNS (SecurityTrails, DNSDumpster). Lock the origin to
Cloudflare's published ranges:

```bash
# /opt/priorart-hunter/infra/cloudflare/allow-cloudflare.sh
# Fetches Cloudflare's IP lists and writes an nginx allowlist.
curl -fsS https://www.cloudflare.com/ips-v4 -o /tmp/cf4
curl -fsS https://www.cloudflare.com/ips-v6 -o /tmp/cf6
{
  echo "# Auto-generated from cloudflare.com/ips — do not edit by hand"
  while read -r cidr; do echo "allow ${cidr};"; done < /tmp/cf4
  while read -r cidr; do echo "allow ${cidr};"; done < /tmp/cf6
  echo "deny all;"
} > /opt/priorart-hunter/infra/cloudflare/allowlist.conf
docker compose -f /opt/priorart-hunter/infra/docker-compose.yml restart nginx
```

Then include it in the `server` block of `infra/nginx.conf`:

```nginx
server {
  listen 443 ssl;
  include /etc/nginx/allowlist.conf;   # mounted read-only by compose
  ...
}
```

Also add a Cloudflare **WAF custom rule** to reject any request whose
`X-Forwarded-For` does not come through the proxy, and enable Bot Fight Mode.

## 8. Verify the whole chain

```bash
curl -fsSI https://priorart-hunter.com/api/health | grep -i "cf-ray\|server:"
#   server: cloudflare   ← proxied

curl -fsSI https://priorart-hunter.com/images/archive-desk.jpg | grep -i "cf-cache-status"
#   HIT                  ← edge cache working

curl -fsS  https://priorart-hunter.com/api/health
#   {"status":"ok",...}

# SSE survives the proxy:
timeout 6 curl -fsSN https://priorart-hunter.com/api/hunt/US10397374B2/events | head -4

# Chunked audit stays inside 100 s per request:
time curl -fsS -X POST https://priorart-hunter.com/api/verify-corpus/US10397374B2 \
  -H 'content-type: application/json' -d '{"live":true,"ref":"RFC3720"}' | jq .summary
```

## 9. Free-plan limits worth knowing

| Limit | Value | Affects this app? |
| --- | --- | --- |
| Proxy timeout | 100 s | Yes — solved by chunking (§5) |
| Cache Rules | 10 | No — 3 are enough |
| Page Rules | 10 | Legacy, use Cache Rules instead |
| Custom WAF rules | 5 | Enough for the origin-lock rule |
| Purge API | 1,000/day | Plenty |
| Workers requests | 100,000/day | Only if you add Workers later |
| Upload size through proxy | 100 MB | Fine — .docx packs are ~13 KB |
