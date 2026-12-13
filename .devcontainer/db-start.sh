#!/usr/bin/env bash
# Starts the dev container's own PostgreSQL 16 and makes sure the preview databases exist. Idempotent: safe on every start.
# Data lives in $PGDATA_DIR (default /workspaces/.trustmatch-pgdata). In Codespaces /workspaces survives stop/start
# AND "Rebuild Container", so demo data and anything you created stay. This script never drops or resets anything.
set -euo pipefail
PGDATA="${PGDATA_DIR:-/workspaces/.trustmatch-pgdata}"
BIN=/usr/lib/postgresql/16/bin
LOGF=/tmp/trustmatch-postgres.log
# The dev container user may sudo only as root (vscode ALL=(root) NOPASSWD), so switch to postgres via runuser.
if [ "$(id -u)" = 0 ]; then SUDO=; else SUDO=sudo; fi
as_pg() { $SUDO runuser -u postgres -- "$@"; }

$SUDO mkdir -p "$PGDATA" && $SUDO chown postgres:postgres "$PGDATA" && $SUDO chmod 700 "$PGDATA"
# The data directory is private to postgres (0700), so look inside it as postgres.
if ! as_pg test -s "$PGDATA/PG_VERSION"; then
  echo "• creating the local database cluster (one time)…"
  as_pg "$BIN/initdb" -D "$PGDATA" -U postgres --auth-local=trust --auth-host=scram-sha-256 -E UTF8 --locale=C.UTF-8 >/dev/null
  # Private to the container: listen on localhost only.
  echo "listen_addresses = 'localhost'" | as_pg tee -a "$PGDATA/postgresql.conf" >/dev/null
fi
$SUDO mkdir -p /var/run/postgresql && $SUDO chown postgres:postgres /var/run/postgresql
if ! as_pg "$BIN/pg_ctl" -D "$PGDATA" status >/dev/null 2>&1; then
  $SUDO rm -f "$PGDATA/postmaster.pid"   # left over only if the container was stopped hard; pg_ctl status said not running
  as_pg "$BIN/pg_ctl" -D "$PGDATA" -l "$LOGF" -w -t 60 start >/dev/null
fi
psql_pg() { as_pg psql -h /var/run/postgresql -U postgres -tAc "$1"; }
[ "$(psql_pg "select 1 from pg_roles where rolname='tm'")" = 1 ] || psql_pg "create role tm login password 'tm' createdb"
for db in trustmatch trustmatch_test; do
  [ "$(psql_pg "select 1 from pg_database where datname='$db'")" = 1 ] || psql_pg "create database $db owner tm"
done
echo "✓ PostgreSQL 16 running on localhost:5432 (data: $PGDATA)"
