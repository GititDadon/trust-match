#!/usr/bin/env bash
# QR load test on an isolated, freshly seeded database (trustmatch_load) with its own server on port 4300.
# The preview/demo, E2E and unit-test databases are never touched, and only the server this script started is stopped.
# Usage: bash scripts/load-qr.sh [duration-seconds] [concurrency]
#   LOAD_DB (must end with _load), LOAD_PORT (default 4300).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE_DB_URL="${DATABASE_URL:-postgresql://tm:tm@localhost:5432/trustmatch}"
LOAD_DB="${LOAD_DB:-trustmatch_load}"
case "$LOAD_DB" in *_load) ;; *) echo "LOAD_DB must end with _load (dedicated database); got ${LOAD_DB}" >&2; exit 1;; esac
DB="${BASE_DB_URL%/*}/${LOAD_DB}"
ADMIN_URL="${BASE_DB_URL%/*}/postgres"
PORT="${LOAD_PORT:-4300}"
if curl -sf "localhost:${PORT}/healthz" >/dev/null 2>&1; then echo "port ${PORT} is already in use by another server; refusing to run" >&2; exit 1; fi

psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS ${LOAD_DB} WITH (FORCE)" -c "CREATE DATABASE ${LOAD_DB}"
cd "$ROOT/apps/api"
DATABASE_URL="$DB" pnpm exec prisma migrate deploy >/dev/null
DATABASE_URL="$DB" SEED_DEMO=true pnpm exec tsx prisma/seed.ts >/dev/null
DATABASE_URL="$DB" NODE_ENV=development DEMO_MODE=true RUN_JOBS=false PORT="$PORT" PUBLIC_BASE_URL="http://localhost:${PORT}" \
  setsid pnpm exec tsx src/server.ts > /tmp/trustmatch-load.log 2>&1 &
SERVER=$!
trap 'kill -- -$SERVER 2>/dev/null || true' EXIT
for i in $(seq 1 40); do curl -sf "localhost:${PORT}/healthz" >/dev/null && break; sleep 1; done
cd "$ROOT"

CODES=$(psql "$DB" -Atc "SELECT string_agg(code, ',') FROM (SELECT p.code FROM \"Plaque\" p JOIN \"QrRoute\" r ON r.\"plaqueId\"=p.id ORDER BY (r.status='ACTIVE') DESC LIMIT 40) x")
BEFORE=$(psql "$DB" -Atc 'SELECT count(*) FROM "ScanEvent"')
node scripts/load-qr.mjs --base "http://localhost:${PORT}" --codes "${CODES},PLQNOTEXIST" --duration "${1:-20}" --concurrency "${2:-50}" && RC=0 || RC=$?
# Wait until the event queue has drained (count stable for 2 polls) instead of a fixed sleep.
PREV=-1; for i in $(seq 1 30); do N=$(psql "$DB" -Atc 'SELECT count(*) FROM "ScanEvent"'); [ "$N" = "$PREV" ] && break; PREV=$N; sleep 1; done
echo "scan events recorded during the test (isolated DB ${LOAD_DB}): $((N - BEFORE))"
exit $RC
