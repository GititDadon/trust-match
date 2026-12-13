# Trust Match – Codespaces / Dev Container image: ONE container with Node 22 + pnpm + PostgreSQL 16.
# No Docker Compose and no second container, so there is no service to wait for and nothing to wire between containers.
# Ubuntu 24.04 ships PostgreSQL 16 in its own archive (same major version as production and the test suite).
FROM node:22-bookworm-slim AS node

FROM mcr.microsoft.com/devcontainers/base:ubuntu-24.04
# Node.js 22 (official build, glibc) copied from the official image – no download script at build time.
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -sf ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -sf ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && ln -sf ../lib/node_modules/corepack/dist/corepack.js /usr/local/bin/corepack \
 && corepack enable --install-directory /usr/local/bin \
 && export DEBIAN_FRONTEND=noninteractive \
 && apt-get update \
 && apt-get install -y --no-install-recommends postgresql-16 postgresql-client-16 \
 && rm -rf /var/lib/apt/lists/* \
 && node --version && psql --version
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    DATABASE_URL=postgresql://tm:tm@localhost:5432/trustmatch \
    TEST_DATABASE_URL=postgresql://tm:tm@localhost:5432/trustmatch_test \
    PGDATA_DIR=/workspaces/.trustmatch-pgdata
COPY db-start.sh /usr/local/bin/trustmatch-db-start
RUN chmod 755 /usr/local/bin/trustmatch-db-start
