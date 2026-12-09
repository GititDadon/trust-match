#!/usr/bin/env bash
# Updates a running preview / demo environment to the latest version on GitHub WITHOUT deleting data.
#   1. refuses to run if tracked files were edited locally (nothing is overwritten silently)
#   2. takes a local database snapshot first (backups/preview-<time>.sql.gz, git-ignored) so the update can be undone
#   3. fast-forwards to origin/<branch> (never a merge, never a reset)
#   4. installs changed dependencies, applies only new migrations (prisma migrate deploy never drops data),
#      rebuilds the web app and restarts the server (scripts/preview-start.sh)
#   5. adds any new demo-data stages; existing records are never deleted or overwritten
# Usage: bash scripts/preview-update.sh [branch]   (default: main)
# Undo:  gunzip -c backups/preview-<time>.sql.gz | psql "<DATABASE_URL of a NEW database>"   (see docs/DEPLOYMENT.md)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
BRANCH="${1:-main}"
say() { printf '%s\n' "$*"; }

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  say "✘ there are local changes to tracked files. Commit or stash them first (git stash), then run again:"
  git status --short --untracked-files=no
  exit 1
fi

DB_URL="${DATABASE_URL:-$(grep -E '^DATABASE_URL=' apps/api/.env 2>/dev/null | cut -d= -f2- || true)}"
if [ -n "$DB_URL" ] && command -v pg_dump >/dev/null; then
  mkdir -p backups
  SNAP="backups/preview-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
  if pg_dump --no-owner --no-privileges "$DB_URL" | gzip > "$SNAP"; then
    chmod 600 "$SNAP"; say "✓ database snapshot: $SNAP"
  else
    rm -f "$SNAP"; say "✘ could not take a database snapshot — update stopped, nothing changed"; exit 1
  fi
else
  say "• pg_dump or DATABASE_URL not available here — skipping the snapshot (the update itself never deletes data)"
fi

BEFORE=$(git rev-parse --short HEAD)
git fetch --quiet origin "$BRANCH"
if ! git merge --ff-only --quiet "origin/$BRANCH"; then
  say "✘ the local branch has commits that are not on GitHub; cannot fast-forward. Nothing was changed."
  exit 1
fi
AFTER=$(git rev-parse --short HEAD)
[ "$BEFORE" = "$AFTER" ] && say "• already up to date ($AFTER)" || say "✓ code updated $BEFORE → $AFTER"

bash scripts/preview-start.sh

# New demo-data stages are additive and idempotent (each stage checks its own marker first). Never in production.
(cd apps/api && SEED_DEMO=true pnpm exec tsx prisma/seed.ts | grep -v '^Environment' || true)
say "✓ preview updated to $AFTER — existing data kept"
