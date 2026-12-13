#!/usr/bin/env bash
# Container start: wait for Postgres, apply migrations, load clearly-marked demo data only into an EMPTY database,
# then run the server. Existing data is never reset or reseeded.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
# A hosted staging (Render, or REQUIRE_DEMO_PASSWORD=true) never starts without the site password: fail closed.
if [ -n "${RENDER:-}" ] || [ "${REQUIRE_DEMO_PASSWORD:-}" = true ]; then
  DP="${DEMO_PASSWORD:-}"; [ "${#DP}" -ge 12 ] || { echo "DEMO_PASSWORD (at least 12 characters) is required for a hosted staging; not starting"; exit 1; }
fi
gen() { node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"; }
# Secrets: use the provided ones; otherwise create them once and keep them on the data volume.
mkdir -p /data
[ -f /data/secrets.env ] || { printf 'SESSION_SECRET=%s\nFIELD_ENCRYPTION_KEY=%s\nIP_HASH_SALT=%s\nPAYMENT_WEBHOOK_SECRET=%s\n' "$(gen)" "$(gen)" "$(gen)" "$(gen)" > /data/secrets.env; chmod 600 /data/secrets.env; }
while IFS='=' read -r k v; do [ -n "${!k:-}" ] || export "$k=$v"; done < /data/secrets.env
export DEMO_MODE="${DEMO_MODE:-true}" SANDBOX_INBOX="${SANDBOX_INBOX:-true}" PUBLIC_BASE_URL="${PUBLIC_BASE_URL:-${RENDER_EXTERNAL_URL:-http://localhost:${PORT:-4000}}}"
for i in $(seq 1 60); do node -e "const u=new URL(process.env.DATABASE_URL);require('net').connect(+(u.port||5432),u.hostname).on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))" && break; [ "$i" = 60 ] && { echo "database not reachable"; exit 1; }; sleep 2; done
pnpm exec prisma migrate deploy
USERS=$(node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.count().then(n=>{console.log(n);return p.\$disconnect()})")
if [ "$USERS" = "0" ]; then echo "empty database: loading demo data"; SEED_DEMO=true pnpm exec tsx prisma/seed.ts; fi
echo "Trust Match demo on ${PUBLIC_BASE_URL} (sandbox providers only)"
exec pnpm exec tsx src/server.ts
