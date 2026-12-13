#!/usr/bin/env bash
# End-to-end browser tests against an isolated, freshly seeded database (trustmatch_e2e) on port 4100.
# The preview/demo database is never touched. Usage: bash scripts/e2e.sh [playwright args]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE_DB_URL="${DATABASE_URL:-postgresql://tm:tm@localhost:5432/trustmatch}"
E2E_DB="${E2E_DB:-trustmatch_e2e}"
export DATABASE_URL="${BASE_DB_URL%/*}/${E2E_DB}"
ADMIN_URL="${BASE_DB_URL%/*}/postgres"
PORT="${E2E_PORT:-4100}"

case "$E2E_DB" in *_e2e) ;; *) echo "E2E_DB must end with _e2e (dedicated database); got ${E2E_DB}" >&2; exit 1;; esac
psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS ${E2E_DB} WITH (FORCE)" -c "CREATE DATABASE ${E2E_DB}"
cd "$ROOT/apps/api"
pnpm exec prisma migrate deploy >/dev/null
SEED_DEMO=true pnpm exec tsx prisma/seed.ts >/dev/null
if [ ! -f "$ROOT/apps/web/dist/index.html" ] || [ -n "$(find "$ROOT/apps/web/src" -newer "$ROOT/apps/web/dist/index.html" -print -quit)" ]; then pnpm --filter web build >/dev/null; fi

export NODE_ENV=development DEMO_MODE=true SANDBOX_INBOX=true RUN_JOBS=false PORT PUBLIC_BASE_URL="http://localhost:${PORT}"
# Never reuse or kill a server we did not start: the port must be free, and only our own process group is stopped.
if curl -sf "localhost:${PORT}/healthz" >/dev/null 2>&1; then echo "port ${PORT} is already in use by another server; refusing to run" >&2; exit 1; fi
setsid pnpm exec tsx src/server.ts > /tmp/trustmatch-e2e.log 2>&1 &
SERVER=$!
trap 'kill -- -$SERVER 2>/dev/null || true' EXIT
for i in $(seq 1 40); do curl -sf "localhost:${PORT}/healthz" >/dev/null && break; sleep 1; done

cd "$ROOT"
BASE="http://localhost:${PORT}" pnpm exec playwright test -c e2e/playwright.config.ts --trace off "$@"
