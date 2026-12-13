#!/usr/bin/env bash
# Backup & restore drill in a separate database. Never writes to the source database.
#  1. encrypted backup of the source DB
#  2. restore into a fresh database (trustmatch_restore_drill)
#  3. verify: every table's row count, content checksums of business-critical tables, the append-only audit
#     trigger and the route-change trigger, Prisma migration status, and that the app boots on the restored
#     copy and serves a QR redirect
#  4. a wrong passphrase and a tampered file must fail
# Usage: bash scripts/backup-restore-test.sh   (KEEP=1 keeps the restored database)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
SRC="${DATABASE_URL:-postgresql://tm:tm@localhost:5432/trustmatch}"
ADMIN_URL="${SRC%/*}/postgres"
TARGET="${RESTORE_DB:-trustmatch_restore_drill}"
export BACKUP_PASSPHRASE="${BACKUP_PASSPHRASE:-$(openssl rand -hex 24)}"
WORK="$(mktemp -d)"; REPORT="backups/restore-drill-$(date -u +%Y%m%dT%H%M%SZ).txt"; mkdir -p backups
APP_PID=""
stop_app() { [ -n "$APP_PID" ] && kill -- -"$APP_PID" 2>/dev/null || true; }
cleanup() { [ "${KEEP:-0}" = "1" ] || psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS ${TARGET} WITH (FORCE)" >/dev/null 2>&1 || true; rm -rf "$WORK"; stop_app; }
trap cleanup EXIT
log() { echo "$*" | tee -a "$REPORT"; }
fail() { log "✘ $*"; exit 1; }

log "Backup & restore drill — $(date -u +%FT%TZ)"
log "source: ${SRC##*@}  →  restore target: ${TARGET}"
psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS ${TARGET} WITH (FORCE)"

t0=$(date +%s)
FILE=$(DATABASE_URL="$SRC" bash scripts/backup.sh "$WORK")
log "✓ encrypted backup: $(du -h "$FILE" | cut -f1) in $(( $(date +%s) - t0 ))s ($(head -c 8 "$FILE" | od -An -c | tr -d ' \n') header — not plain SQL)"
if openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass pass:wrong-passphrase -in "$FILE" 2>/dev/null | pg_restore -l >/dev/null 2>&1; then fail "backup readable with a wrong passphrase"; fi
log "✓ wrong passphrase cannot read the backup"
cp "$FILE" "$WORK/tampered.enc"; printf 'X' | dd of="$WORK/tampered.enc" bs=1 seek=2000 conv=notrunc 2>/dev/null; sha256sum "$FILE" | sed "s#$FILE#$WORK/tampered.enc#" > "$WORK/tampered.enc.sha256"
if ADMIN_URL="$ADMIN_URL" bash scripts/restore.sh "$WORK/tampered.enc" "${TARGET}_tampered" >/dev/null 2>&1; then psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS ${TARGET}_tampered WITH (FORCE)"; fail "tampered backup was restored"; fi
psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS ${TARGET}_tampered WITH (FORCE)" >/dev/null
log "✓ tampered backup is rejected by the checksum"

t0=$(date +%s)
DST=$(ADMIN_URL="$ADMIN_URL" bash scripts/restore.sh "$FILE" "$TARGET" | tail -1)
log "✓ restored into a new database in $(( $(date +%s) - t0 ))s"
if ADMIN_URL="$ADMIN_URL" bash scripts/restore.sh "$FILE" "$TARGET" >/dev/null 2>&1; then fail "restore overwrote an existing database"; fi
log "✓ restore refuses to overwrite an existing database"

# Row counts per table
COUNTS_SQL="SELECT string_agg(t || '=' || c, ' ' ORDER BY t) FROM (SELECT relname AS t, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I', relname), false, true, '')))[1]::text::bigint AS c FROM pg_stat_user_tables) x"
A=$(psql "$SRC" -Atc "$COUNTS_SQL"); B=$(psql "$DST" -Atc "$COUNTS_SQL")
[ "$A" = "$B" ] || { diff <(tr ' ' '\n' <<<"$A") <(tr ' ' '\n' <<<"$B") | tee -a "$REPORT"; fail "row counts differ"; }
log "✓ row counts identical for $(wc -w <<<"$A") tables ($(tr ' ' '\n' <<<"$A" | awk -F= '{s+=$2} END {print s}') rows)"

# Content checksums of business-critical tables
for T in Advertiser Host Subscription Payment Refund HostCommission Payout Plaque PlaqueAssignment QrRoute AccountingDocument AuditLog Agreement AgreementAcceptance; do
  Q="SELECT coalesce(md5(string_agg(md5(x::text), '' ORDER BY md5(x::text))), 'empty') FROM \"$T\" x"
  a=$(psql "$SRC" -Atc "$Q" 2>/dev/null || echo missing); b=$(psql "$DST" -Atc "$Q" 2>/dev/null || echo missing)
  [ "$a" = "$b" ] || fail "content differs in $T"
done
log "✓ content checksums identical (money, plaques, routing, documents, agreements, audit log)"

# Integrity controls survive the restore
TRG=$(psql "$DST" -Atc "SELECT string_agg(tgname, ',' ORDER BY tgname) FROM pg_trigger WHERE NOT tgisinternal")
[[ "$TRG" == *audit_log_no_update* && "$TRG" == *qr_route_notify* ]] || fail "triggers missing after restore: $TRG"
if psql "$DST" -qc 'UPDATE "AuditLog" SET action = action WHERE id IN (SELECT id FROM "AuditLog" LIMIT 1)' >/dev/null 2>&1; then fail "audit log is writable after restore"; fi
log "✓ append-only audit trigger and route-change trigger active on the restored copy"
(cd apps/api && DATABASE_URL="$DST" pnpm exec prisma migrate status >/dev/null) || fail "migration history not intact"
log "✓ migration history intact (prisma migrate status)"

# The application boots on the restored copy and serves a redirect
CODE=$(psql "$DST" -Atc "SELECT code FROM \"QrRoute\" WHERE status='ACTIVE' LIMIT 1")
if curl -sf localhost:4200/healthz >/dev/null 2>&1; then fail "port 4200 is already in use by another server"; fi
cd apps/api; DATABASE_URL="$DST" NODE_ENV=development RUN_JOBS=false PORT=4200 LOG_LEVEL=warn setsid pnpm exec tsx src/server.ts >"$WORK/app.log" 2>&1 </dev/null & APP_PID=$!; cd "$ROOT"
for i in $(seq 1 30); do curl -sf localhost:4200/healthz >/dev/null && break; sleep 1; done
curl -sf localhost:4200/healthz >/dev/null || fail "app does not start on the restored database"
if [ -n "$CODE" ]; then
  ST=$(curl -s -o /dev/null -w '%{http_code}' -H 'user-agent: Mozilla/5.0 (iPhone)' "localhost:4200/q/$CODE")
  [ "$ST" = "302" ] || fail "QR $CODE answered $ST on the restored copy"
  log "✓ app boots on the restored copy; QR $CODE redirects (302)"
else
  log "✓ app boots on the restored copy (no active plaque to test)"
fi
stop_app
log "RESULT: PASS — report: $REPORT"
