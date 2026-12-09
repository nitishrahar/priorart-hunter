# Deploy on the AWS Free Tier

PriorArt-Hunter Pro on a single free-tier EC2 instance. The whole `infra/`
directory already exists — `docker-compose.yml`, `nginx.conf` with SSE-safe
`proxy_buffering off`, and systemd units — so this is a bring-up guide, not a
port.

## 0. Which free tier do you have?

This determines everything. Check **Billing → Credits** in the console.

| Account created | Model | Outcome |
| --- | --- | --- |
| Before 15 Jul 2025 | Legacy 12-month | The 750-hour allowances have **already expired**. Only always-free services (Lambda, DynamoDB, CloudFront egress) remain. |
| On/after 15 Jul 2025 | **Credit model** | **$200 credits**, Free Plan lasts the earlier of **6 months** or credits running out. |

On the **Free Plan**, EC2 Free Tier sizes include `t3.micro`, `t3.small`,
`t4g.micro`, `t4g.small`, `c7i-flex.large`, `m7i-flex.large`. **Pick `t3.small`
or `t4g.small` — 2 GB RAM.** The 1 GB of a `t2.micro` is not enough for a
Next.js production build.

## 1. Launch

```
EC2 → Launch instance
  Name:            priorart-hunter
  AMI:             Ubuntu 24.04 LTS (amd64 or arm64)
  Type:            t3.small  (t4g.small if you chose arm64 — cheaper on CPU)
  Key pair:        your existing key
  Storage:         30 GB gp3   (the whole free-tier EBS allowance)
  Security group:  inbound 22/tcp (your IP), 80/tcp, 443/tcp
  Advanced → User data: paste infra/aws/userdata.sh
```

`userdata.sh` installs Docker, adds **2 GB of swap** (without which the build
OOMs), clones the repo, starts the compose stack and schedules a nightly
`pg_dump`.

Edit `git clone https://github.com/YOUR_ORG/priorart-hunter.git` in the
userdata first if the repo is private — use a deploy key or an HTTPS token.

## 2. First bring-up (HTTP, no TLS yet)

`infra/nginx.conf` redirects port 80 to 443 and mounts certificates from
`./tls`, so with no certificates nginx crash-loops. `userdata.sh` starts the
stack in **HTTP-only** mode instead:

```bash
ssh ubuntu@<PUBLIC_IP>
cd /opt/priorart-hunter
docker compose -f infra/docker-compose.yml \
               -f infra/aws/docker-compose.aws.yml \
               -f infra/aws/docker-compose.http.yml up -d --build
curl -fsS http://localhost/api/health     # → 200
```

The build takes 5–10 minutes on `t3.small`. Watch it with
`docker compose logs -f app`. Memory: `free -h` should show the swap in use.

## 3. TLS (step 2)

If the domain is fronted by Cloudflare, **skip certbot** and issue a free
Cloudflare Origin CA certificate instead — valid **15 years**, so nothing ever
needs renewing. See [`infra/cloudflare/CLOUDFLARE.md`](../cloudflare/CLOUDFLARE.md)
§3.

```bash
sudo mkdir -p infra/tls
sudo tee    infra/tls/fullchain.pem > /dev/null   # Cloudflare Origin CA cert
sudo tee    infra/tls/privkey.pem   > /dev/null   # Cloudflare Origin CA key
sudo chmod 600 infra/tls/privkey.pem
# Now drop the http overlay so the real nginx (with SSE proxying) takes over:
docker compose -f infra/docker-compose.yml -f infra/aws/docker-compose.aws.yml up -d
```

Otherwise, with a directly-exposed origin:

```bash
sudo apt install -y certbot && sudo certbot certonly --standalone -d yourdomain.com
sudo cp /etc/letsencrypt/live/yourdomain.com/fullchain.pem infra/tls/
sudo cp /etc/letsencrypt/live/yourdomain.com/privkey.pem  infra/tls/
docker compose -f infra/docker-compose.yml -f infra/aws/docker-compose.aws.yml up -d
```

## 4. CloudFront in front (optional, always-free)

CloudFront includes **1 TB of egress per month** indefinitely. Cache
`/_next/static/*` and `/images/*` at the edge so EC2 never serves them:

- Origin: the EC2 public DNS
- Behaviour 1: `/_next/static/*`, `/images/*` → cache 1 day
- Behaviour 2: `Default (*)` → **no caching** (the SSE endpoint
  `/api/hunt/*/events` must never be buffered or cached; `infra/nginx.conf`
  already disables proxy buffering for it)

## 5. The traps that turn "free" into a bill

| Trap | Cost | Fix |
| --- | --- | --- |
| **Public IPv4** | $0.005/hr ≈ **$3.60/mo** | The legacy free tier includes 750 hrs/mo for the first 12 months. On the credit model, check whether yours does. **Budget for $3.60/mo.** |
| **Idle Elastic IP** | $3.60/mo each | `aws ec2 release-address --allocation-id …` for anything unattached |
| **Joining an AWS Organization** | Upgrades Free Plan → Paid **immediately** | Do not join or create an Organization while on the Free Plan |
| **Stop ≠ free** | EBS keeps billing | Terminate to stop the charge; keep the nightly `pg_dump` |
| **EBS `DeleteOnTermination=false`** | Orphaned volumes | Launch with deletion on termination enabled |
| **NAT Gateway** | **$32/mo** | Never create one. Use the instance's own public IP |
| **Free Plan expiry** | Account **suspended**, data erased after 90 days | Off-box backups are mandatory, not optional |

## 6. Set the billing alarm first

Before launching anything:

```bash
aws budgets create-budget \
  --account-id <ACCT> --budget-name zero-spend \
  --budget-type COST --time-unit MONTHLY --budget-limit Amount=1,Unit=USD \
  --notifications-with-subscribers NotificationType=ACTUAL,ComparisonOperator=GREATER_THAN,\
Threshold=0,SubscriptionType=EMAIL,Address=you@example.com
```

Also enable **Free Tier usage alerts** under Billing Preferences — AWS emails
you at 85% of any free-tier limit.

## 7. Backups (the 90-day erase)

The userdata schedules a nightly dump into `/opt/backups`. Copy them off-box,
because a suspended account takes the instance with it:

```bash
aws s3 cp /opt/backups/ s3://priorart-backups/ --recursive --exclude "*" --include "*.sql.gz"
```

## 8. Put Cloudflare in front (recommended over CloudFront)

Do this instead of step 4. Cloudflare free has **no bandwidth cap and no
request cap** — CloudFront's always-free allowance is 1 TB/month and then
$0.09/GB, which a viral article can blow through. Full setup, cache rules, the
Origin CA certificate and the Cloudflare-specific traps are in
[`infra/cloudflare/CLOUDFLARE.md`](../cloudflare/CLOUDFLARE.md).

Three things matter for this app specifically:

1. **SSL mode must be Full (strict).** "Flexible" makes Cloudflare speak HTTP
   to an origin that redirects HTTP → HTTPS, which is an infinite loop.
2. **Disable Rocket Loader.** It breaks React hydration.
3. **`POST /api/verify-corpus` exceeds Cloudflare's 100 s proxy timeout when it
   audits every reference at once.** It now accepts a single `ref` per request
   and `CorpusAuditPanel` loops them, so every request stays inside the limit.

## 10. What "free" actually costs over time

| Phase | Cost | Why |
| --- | --- | --- |
| Months 1–6 | **$0** | Free Plan credits cover everything, incl. the IPv4 |
| Months 7–12 | ~$3.60/mo | Public IPv4 once the free IPv4 allowance ends |
| Month 13+ | **~$14/mo** | `t3.small` ($11.80) + IPv4 ($3.60) — no longer free tier |

That is still cheaper than every managed alternative for the same
always-on-postgres-plus-SSE workload, and `infra/` moves to any other
$4–5 VPS unchanged if you outgrow it.
