#!/usr/bin/env bash
# Starts (or restarts) the preview: API + built web app on one port (4000), demo/sandbox mode.
# Self-healing, so the preview comes up without manual troubleshooting:
#   • runs the one-time setup if dependencies, .env or the web build are missing
#   • waits for Postgres, applies pending migrations, seeds demo data only if the database is empty
#   • rebuilds the web app if its sources changed since the last build (e.g. after git pull)
#   • runs the server under a supervisor that restarts it if it ever crashes
#   • verifies /healthz and prints the last log lines if it does not come up
# In GitHub Codespaces the public base URL is derived automatically so QR codes and links point at the preview.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PORT="${PORT:-4000}"
LOG=/tmp/trustmatch.log
PIDFILE=/tmp/trustmatch-supervisor.pid
say() { printf '%s\n' "$*"; }

# 0. In Codespaces, bring the checkout up to date with its branch on GitHub (a codespace never pulls by itself, so an
#    old codespace would otherwise keep showing the commit it was created from). Only a fast-forward of a clean
#    checkout: local changes are never touched, and anything else is just reported.
if [ -n "${CODESPACES:-}" ] && [ "${PREVIEW_AUTO_UPDATE:-1}" = 1 ] && git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
  if [ -z "$(git status --porcelain --untracked-files=no)" ]; then
    BEFORE=$(git rev-parse HEAD)
    if git fetch --quiet 2>/dev/null && git merge --ff-only --quiet '@{u}' 2>/dev/null; then
      say "• code: $(git rev-parse --abbrev-ref HEAD) @ $(git rev-parse --short HEAD)"
      # This script may itself have changed: run the updated copy from the top.
      [ "$(git rev-parse HEAD)" != "$BEFORE" ] && PREVIEW_AUTO_UPDATE=0 exec bash "$0" "$@"
    else
      say "• could not fast-forward to the latest commit; showing $(git rev-parse --short HEAD)"
    fi
  else
    say "• local changes present: not updating the code (showing $(git rev-parse --short HEAD))"
  fi
fi

# 1. one-time setup if anything essential is missing
if [ ! -d node_modules ] || [ ! -f apps/api/.env ]; then
  say "• first run: installing and configuring (one time)…"
  bash scripts/preview-setup.sh
elif [ pnpm-lock.yaml -nt node_modules/.modules.yaml ]; then
  say "• dependencies changed: installing…"; pnpm install --frozen-lockfile >/dev/null
fi
(cd apps/api && pnpm exec prisma generate >/dev/null 2>&1)

DB_URL="${DATABASE_URL:-$(grep -E '^DATABASE_URL=' apps/api/.env | cut -d= -f2-)}"
export DATABASE_URL="$DB_URL"

# 2. Postgres
DB_HOST=$(node -e "const u=new URL(process.argv[1]);console.log(u.hostname+' '+(u.port||5432))" "$DB_URL")
for i in $(seq 1 60); do
  node -e "require('net').connect(+process.argv[2], process.argv[1]).on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))" $DB_HOST && break
  [ "$i" = 1 ] && say "• waiting for the database…"
  if [ "$i" = 5 ] && command -v service >/dev/null && [[ "$DB_HOST" == localhost* ]]; then (service postgresql start >/dev/null 2>&1 || true); fi
  [ "$i" = 60 ] && { say "✘ database not reachable at $DB_HOST — in Codespaces: Rebuild Container; locally: start Postgres"; exit 1; }
  sleep 2
done

# 3. schema and demo data
(cd apps/api && pnpm exec prisma migrate deploy >/dev/null) || { say "✘ database migration failed; the server was not restarted. Details: cd apps/api && pnpm exec prisma migrate deploy"; exit 1; }
# Only a database that answers AND is empty gets demo data; a query error stops here instead of seeding on top of data.
USERS=$(cd apps/api && node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.count().then(n=>{console.log(n);return p.\$disconnect()}).catch(e=>{console.error(e.message);process.exit(1)})") || { say "✘ could not read the database to decide about demo data"; exit 1; }
if [ "$USERS" = "0" ]; then say "• empty database: loading demo data…"; (cd apps/api && SEED_DEMO=true pnpm exec tsx prisma/seed.ts >/dev/null); fi

# 4. web build up to date
if [ ! -f apps/web/dist/index.html ] || [ -n "$(find apps/web/src apps/web/index.html -newer apps/web/dist/index.html -print -quit 2>/dev/null)" ]; then
  say "• building the web app…"; pnpm --filter web build >/dev/null
fi

# 5. (re)start under a supervisor
if [ -n "${CODESPACE_NAME:-}" ]; then
  export PUBLIC_BASE_URL="https://${CODESPACE_NAME}-${PORT}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
fi
export NODE_ENV=development DEMO_MODE=true SANDBOX_INBOX=true PORT
# Stop only the preview this script started (its own process group), never other servers such as E2E or load runs.
if [ -f "$PIDFILE" ]; then P=$(cat "$PIDFILE"); kill -- -"$P" 2>/dev/null || { pkill -TERM -P "$P" 2>/dev/null; kill "$P" 2>/dev/null; } || true; fi
for i in $(seq 1 10); do curl -sf "localhost:${PORT}/healthz" >/dev/null 2>&1 || break; sleep 1; done
if curl -sf "localhost:${PORT}/healthz" >/dev/null 2>&1; then say "✘ port ${PORT} is used by another server that this script did not start; stop it or use PORT=…"; exit 1; fi
cd apps/api
nohup setsid bash -c '
  n=0
  while true; do
    echo "[supervisor] $(date -u +%FT%TZ) starting server"
    pnpm exec tsx src/server.ts
    code=$?; n=$((n+1))
    echo "[supervisor] server exited with code $code (restart #$n)"
    sleep $(( n < 5 ? 2 : 10 ))
  done' > "$LOG" 2>&1 < /dev/null &
echo $! > "$PIDFILE"

for i in $(seq 1 45); do curl -sf "localhost:${PORT}/healthz" >/dev/null && break; sleep 1; done
if ! curl -sf "localhost:${PORT}/healthz" >/dev/null; then
  say "✘ the server did not start. Last log lines:"; tail -n 30 "$LOG"; exit 1
fi
say "✓ Trust Match preview: ${PUBLIC_BASE_URL:-http://localhost:${PORT}}  (log: $LOG, auto-restart on crash)"
say "  staff: admin@demo.trustmatch.test / Demo-Preview-2026 · advertiser: 050-0000301 · host: 050-0000201 · messages: /sandbox/inbox"
