#!/usr/bin/env bash
# Runs the QR load test against a running server, using real plaque codes from its database
# (active, inactive and one unknown code). Read-only apart from the scan events it records.
# Usage: BASE=http://localhost:4000 bash scripts/load-qr.sh [duration-seconds] [concurrency]
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${DATABASE_URL:-postgresql://tm:tm@localhost:5432/trustmatch}"
CODES=$(psql "$DB" -Atc "SELECT string_agg(code, ',') FROM (SELECT p.code FROM \"Plaque\" p JOIN \"QrRoute\" r ON r.\"plaqueId\"=p.id ORDER BY (r.status='ACTIVE') DESC LIMIT 40) x")
BEFORE=$(psql "$DB" -Atc 'SELECT count(*) FROM "ScanEvent"')
node scripts/load-qr.mjs --base "${BASE:-http://localhost:4000}" --codes "${CODES},PLQNOTEXIST" --duration "${1:-20}" --concurrency "${2:-50}"; RC=$?
sleep 3
AFTER=$(psql "$DB" -Atc 'SELECT count(*) FROM "ScanEvent"')
echo "scan events recorded during the test: $((AFTER - BEFORE))"
exit $RC
