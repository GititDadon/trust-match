#!/usr/bin/env bash
# Restores an encrypted backup into a NEW, EMPTY database. Refuses to overwrite an existing database.
# Usage: ADMIN_URL=postgresql://user:pass@host:5432/postgres BACKUP_PASSPHRASE=... bash scripts/restore.sh <file.dump.enc> <target_db>
set -euo pipefail
FILE="${1:?backup file}"; TARGET="${2:?target database name}"
: "${ADMIN_URL:?ADMIN_URL (connection to the postgres maintenance DB) is required}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is required}"
[[ "$TARGET" =~ ^[a-z0-9_]+$ ]] || { echo "invalid database name" >&2; exit 2; }
if [ -f "$FILE.sha256" ]; then sha256sum -c --quiet "$FILE.sha256"; fi
EXISTS=$(psql "$ADMIN_URL" -Atc "SELECT 1 FROM pg_database WHERE datname='${TARGET}'")
[ -z "$EXISTS" ] || { echo "database ${TARGET} already exists — refusing to overwrite" >&2; exit 3; }
psql "$ADMIN_URL" -qc "CREATE DATABASE ${TARGET}"
TARGET_URL="${ADMIN_URL%/*}/${TARGET}"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$FILE" \
  | pg_restore --no-owner --no-privileges --exit-on-error --dbname="$TARGET_URL"
echo "$TARGET_URL"
