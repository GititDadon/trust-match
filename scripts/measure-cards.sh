#!/usr/bin/env bash
# Measures the control-center card list at 10 / 500 / 5000 / 10000 cards on a dedicated, freshly created database
# (trustmatch_perf_load), never the demo or test databases. Optional "before" implementation: BEFORE_MODULE=<path>.
# Usage: bash scripts/measure-cards.sh [sizes...]   → JSON lines on stdout
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE_DB_URL="${DATABASE_URL:-postgresql://tm:tm@localhost:5432/trustmatch}"
DB_NAME=trustmatch_perf_load
ADMIN_URL="${BASE_DB_URL%/*}/postgres"
export DATABASE_URL="${BASE_DB_URL%/*}/${DB_NAME}" PRISMA_QUERY_EVENTS=1 NODE_ENV=development LOG_LEVEL=silent
cd "$ROOT/apps/api"
for n in "${@:-10 500 5000 10000}"; do
  for size in $n; do
    psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)" -c "CREATE DATABASE ${DB_NAME}" >/dev/null
    pnpm exec prisma migrate deploy >/dev/null
    node --expose-gc --import tsx ../../scripts/measure-cards.mts "$size"
  done
done
psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)" >/dev/null
