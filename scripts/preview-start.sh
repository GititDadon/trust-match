#!/usr/bin/env bash
# Starts the preview server (API + built web app on one port, 4000) in demo/sandbox mode.
# In GitHub Codespaces the public base URL is derived automatically so QR codes and links point at the preview.
set -euo pipefail
cd "$(dirname "$0")/../apps/api"
if [ -n "${CODESPACE_NAME:-}" ]; then
  export PUBLIC_BASE_URL="https://${CODESPACE_NAME}-4000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
fi
export NODE_ENV=development DEMO_MODE=true SANDBOX_INBOX=true
pkill -f "tsx src/server.ts" 2>/dev/null || true
nohup pnpm exec tsx src/server.ts > /tmp/trustmatch.log 2>&1 &
for i in $(seq 1 30); do curl -sf localhost:4000/healthz >/dev/null && break; sleep 1; done
echo "✓ Trust Match preview: ${PUBLIC_BASE_URL:-http://localhost:4000}  (log: /tmp/trustmatch.log)"
