#!/usr/bin/env sh
# PriorArt-Hunter Pro — PATROLL contest snapshot diff & notifier hook.
# Invoked by infra/systemd/priorart-patroll-watch.service every 15 minutes.
set -eu

API_BASE="${API_BASE:-http://127.0.0.1:3000}"

# 1. Run standing watches (delta-only — fires only on genuinely new matches).
curl -fsS -X POST "${API_BASE}/api/searches/run" \
  -H "content-type: application/json" \
  -d "{}" >/dev/null || true

# 2. Deliver urgent CLOSING alerts when Telegram credentials are configured.
if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ]; then
  curl -fsS -X POST "${API_BASE}/api/notify" \
    -H "content-type: application/json" \
    -d '{"kind":"CLOSING"}' >/dev/null || true
fi
