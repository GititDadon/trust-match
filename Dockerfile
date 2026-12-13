# Trust Match – demo/staging image (API + built web app on one port). Sandbox providers only: no real charges,
# messages or documents. Used by `docker compose up` (local one-command demo) and render.yaml (optional free staging).
FROM node:22-bookworm AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --ignore-scripts=false
COPY apps ./apps
RUN cd apps/api && pnpm exec prisma generate && cd /app && pnpm --filter web build

FROM base AS run
ENV NODE_ENV=development PORT=4000 WEB_DIST_DIR=/app/apps/web/dist STORAGE_DIR=/data/storage EVENT_SPOOL_DIR=/data/event-spool
COPY --from=build /app /app
COPY deploy/docker-entrypoint.sh /usr/local/bin/tm-entrypoint
RUN chmod +x /usr/local/bin/tm-entrypoint && mkdir -p /data/storage
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=20s --timeout=5s --start-period=60s CMD node -e "fetch('http://localhost:'+(process.env.PORT||4000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["tm-entrypoint"]
