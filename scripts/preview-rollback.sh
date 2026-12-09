#!/usr/bin/env bash
# Returns the preview to the version it ran before the last scripts/preview-update.sh, without deleting anything.
#   bash scripts/preview-rollback.sh                    → previous code, rebuilt and restarted (database untouched)
#   bash scripts/preview-rollback.sh --restore-snapshot → additionally restores the update's snapshot into a NEW database
#                                                         (trustmatch_restored_<time>) and prints how to switch to it.
#                                                         The current database is never dropped or overwritten.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
say() { printf '%s\n' "$*"; }
STATE=backups/last-update.env
[ -f "$STATE" ] || { say "✘ no record of an update ($STATE)"; exit 1; }
# shellcheck disable=SC1090
. "$STATE"
[ -n "${BEFORE:-}" ] || { say "✘ $STATE has no previous version"; exit 1; }
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then say "✘ local changes to tracked files; commit or stash them first"; exit 1; fi

git reset --quiet --keep "$BEFORE"
say "✓ code back at ${BEFORE:0:7}"
(cd apps/api && pnpm exec prisma generate >/dev/null)
pnpm --filter web build >/dev/null
bash scripts/preview-start.sh

if [ "${1:-}" = "--restore-snapshot" ]; then
  [ -n "${SNAPSHOT:-}" ] && [ -f "$SNAPSHOT" ] || { say "✘ the snapshot ${SNAPSHOT:-?} is not available"; exit 1; }
  DB_URL="${DATABASE_URL:-$(grep -E '^DATABASE_URL=' apps/api/.env | cut -d= -f2-)}"
  NEW="trustmatch_restored_$(date -u +%Y%m%d%H%M%S)"
  ADMIN_URL="${DB_URL%/*}/postgres"
  psql "$ADMIN_URL" -qc "CREATE DATABASE \"$NEW\""
  gunzip -c "$SNAPSHOT" | psql -q -v ON_ERROR_STOP=1 "${DB_URL%/*}/$NEW" >/dev/null
  say "✓ snapshot restored into the new database $NEW (the current database is unchanged)."
  say "  To use it: set DATABASE_URL=${DB_URL%/*}/$NEW in apps/api/.env and run bash scripts/preview-start.sh"
fi
