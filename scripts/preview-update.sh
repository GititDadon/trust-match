#!/usr/bin/env bash
# Updates a running preview / demo environment to the latest version on GitHub WITHOUT deleting data.
# Every step either succeeds or stops the update with the previous version still running; nothing is reported as
# success unless the new version is up and healthy.
#
#   1. preflight: no local edits to tracked files, enough disk space, the target commit can be fetched
#   2. database snapshot (backups/preview-<time>.sql.gz, git-ignored) – MANDATORY and verified (gzip integrity and the
#      pg_dump completion marker). If it cannot be taken the update stops before anything changes.
#      Only ALLOW_NO_BACKUP=1 overrides this, on purpose.
#   3. fast-forward to origin/<branch> (never a merge or a reset of your own work)
#   4. dependencies, Prisma client, web build – if any fails: code is moved back to the previous commit, the old
#      version keeps running, nothing in the database changed
#   5. migrations (prisma migrate deploy: forward-only, each migration in its own transaction, never drops data).
#      If one fails: the code goes back to the previous commit and the old version is restarted; the snapshot is there
#      if a manual restore is ever needed (see "Recovery" below)
#   6. restart and health check (/healthz must answer and report the database) – if it fails, the previous version is
#      started again automatically
#   7. additive demo-data stages (each checks its own marker; existing records are never deleted or overwritten).
#      A failure here is reported as a failure, but the new version stays up (no data was removed)
#
# Usage:     bash scripts/preview-update.sh [branch]          (default: the branch that is checked out, e.g. the
#                                                              redesign branch in its Codespace – never main by surprise)
# Recovery:  bash scripts/preview-rollback.sh                 (previous code; optional restore of the snapshot into a NEW
#                                                              database – the current one is never overwritten)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
CURRENT=$(git rev-parse --abbrev-ref HEAD)
[ -n "${1:-}" ] || [ "$CURRENT" != "HEAD" ] || { printf '✘ no branch is checked out (detached HEAD); name one: bash scripts/preview-update.sh <branch>\n'; exit 1; }
BRANCH="${1:-$CURRENT}"
[ "$BRANCH" = "$CURRENT" ] || { printf '✘ the checked-out branch is %s but the update targets %s; switch first (git switch %s). Nothing was changed.\n' "$CURRENT" "$BRANCH" "$BRANCH"; exit 1; }
PORT="${PORT:-4000}"
STATE=backups/last-update.env
say() { printf '%s\n' "$*"; }
fail() { say "✘ $*"; exit 1; }

# ── 1. preflight ────────────────────────────────────────────────────────────────────────────────────────────────
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  say "✘ there are local changes to tracked files. Commit or stash them first (git stash), then run again:"
  git status --short --untracked-files=no
  exit 1
fi
FREE_MB=$(df -Pm . | awk 'NR==2{print $4}')
[ "${FREE_MB:-0}" -ge 500 ] || fail "only ${FREE_MB} MB free disk space; at least 500 MB are needed for the snapshot and the build. Nothing was changed."
git fetch --quiet origin "$BRANCH" || fail "could not fetch origin/$BRANCH. Nothing was changed."
BEFORE=$(git rev-parse HEAD)
TARGET=$(git rev-parse "origin/$BRANCH")
git merge-base --is-ancestor "$BEFORE" "$TARGET" || fail "the local branch has commits that are not on GitHub; cannot fast-forward. Nothing was changed."

# ── 2. snapshot (mandatory, verified) ──────────────────────────────────────────────────────────────────────────
DB_URL="${DATABASE_URL:-$(grep -E '^DATABASE_URL=' apps/api/.env 2>/dev/null | cut -d= -f2- || true)}"
SNAP=""
if [ -n "$DB_URL" ] && command -v pg_dump >/dev/null; then
  mkdir -p backups && chmod 700 backups
  SNAP="backups/preview-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
  if ! (set -o pipefail; pg_dump --no-owner --no-privileges "$DB_URL" | gzip > "$SNAP"); then
    rm -f "$SNAP"; fail "could not take a database snapshot — update stopped, nothing changed"
  fi
  chmod 600 "$SNAP"
  gzip -t "$SNAP" 2>/dev/null || { rm -f "$SNAP"; fail "the snapshot is corrupt — update stopped, nothing changed"; }
  gunzip -c "$SNAP" | tail -n 5 | grep -q 'PostgreSQL database dump complete' || { rm -f "$SNAP"; fail "the snapshot is incomplete — update stopped, nothing changed"; }
  say "✓ database snapshot verified: $SNAP ($(du -h "$SNAP" | cut -f1))"
elif [ "${ALLOW_NO_BACKUP:-0}" = "1" ]; then
  say "! no snapshot (ALLOW_NO_BACKUP=1). The update itself never deletes data, but there is no restore point."
else
  fail "pg_dump or DATABASE_URL is not available, so no snapshot can be taken — update stopped, nothing changed. Install the PostgreSQL client tools, or run with ALLOW_NO_BACKUP=1 to accept the risk."
fi
printf 'BEFORE=%s\nTARGET=%s\nSNAPSHOT=%s\nAT=%s\n' "$BEFORE" "$TARGET" "$SNAP" "$(date -u +%FT%TZ)" > "$STATE"

if [ "$BEFORE" = "$TARGET" ]; then say "• code already up to date (${TARGET:0:7})"; fi

back_to_previous() {
  say "↩ returning to the previous version ${BEFORE:0:7}…"
  git reset --quiet --keep "$BEFORE" || say "! could not move the code back automatically; run: git reset --keep $BEFORE"
  (cd apps/api && pnpm exec prisma generate >/dev/null 2>&1) || true
  pnpm --filter web build >/dev/null 2>&1 || true
  if bash scripts/preview-start.sh >/dev/null 2>&1; then say "✓ previous version is running again"; else say "✘ the previous version did not start either; see /tmp/trustmatch.log"; fi
}

# ── 3. code ────────────────────────────────────────────────────────────────────────────────────────────────────
git merge --ff-only --quiet "$TARGET"
say "✓ code ${BEFORE:0:7} → ${TARGET:0:7}"

# ── 4. dependencies, client, build (old version keeps serving meanwhile) ─────────────────────────────────────────
if ! pnpm install --frozen-lockfile >/tmp/preview-update-install.log 2>&1; then
  tail -n 20 /tmp/preview-update-install.log; back_to_previous; fail "installing dependencies failed. The database was not touched."
fi
if ! (cd apps/api && pnpm exec prisma generate >/dev/null 2>&1); then back_to_previous; fail "generating the database client failed. The database was not touched."; fi
if ! pnpm --filter web build >/tmp/preview-update-build.log 2>&1; then
  tail -n 20 /tmp/preview-update-build.log; back_to_previous; fail "building the web app failed. The database was not touched."
fi
say "✓ dependencies and web build"

# ── 5. migrations ──────────────────────────────────────────────────────────────────────────────────────────────
if ! (cd apps/api && pnpm exec prisma migrate deploy) >/tmp/preview-update-migrate.log 2>&1; then
  tail -n 30 /tmp/preview-update-migrate.log
  back_to_previous
  fail "a database migration failed (it was rolled back by its own transaction; no data was deleted). Snapshot: ${SNAP:-none}. See /tmp/preview-update-migrate.log"
fi
say "✓ migrations applied"

# ── 6. restart + health ────────────────────────────────────────────────────────────────────────────────────────
if ! bash scripts/preview-start.sh; then back_to_previous; fail "the new version did not start; the previous version was restarted"; fi
HEALTH=$(curl -sf "localhost:${PORT}/healthz" || true)
echo "$HEALTH" | grep -q '"ok":true' || { back_to_previous; fail "health check failed after the update; the previous version was restarted"; }
say "✓ new version healthy"

# ── 7. additive demo data ──────────────────────────────────────────────────────────────────────────────────────
if ! (cd apps/api && SEED_DEMO=true pnpm exec tsx prisma/seed.ts) >/tmp/preview-update-seed.log 2>&1; then
  tail -n 20 /tmp/preview-update-seed.log
  fail "the new version is running, but adding new demo-data stages failed (nothing was deleted). See /tmp/preview-update-seed.log"
fi
grep -v '^Environment' /tmp/preview-update-seed.log | tail -n 5 || true
printf 'RESULT=ok\n' >> "$STATE"
say "✓ preview updated to ${TARGET:0:7} — existing data kept. Restore point: ${SNAP:-none}"
