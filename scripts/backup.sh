#!/usr/bin/env bash
# Encrypted logical backup of the database (pg_dump custom format → AES-256 with a passphrase).
# The passphrase comes from BACKUP_PASSPHRASE (a secret, never in Git). Output: backups/<db>-<UTC timestamp>.dump.enc
# plus a .sha256 checksum. Read-only for the source database.
# Usage: DATABASE_URL=... BACKUP_PASSPHRASE=... bash scripts/backup.sh [out-dir]
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is required (secret)}"
OUT="${1:-backups}"
mkdir -p "$OUT"
DB_NAME="${DATABASE_URL##*/}"; DB_NAME="${DB_NAME%%\?*}"
FILE="$OUT/${DB_NAME}-$(date -u +%Y%m%dT%H%M%SZ).dump.enc"
pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -out "$FILE"
sha256sum "$FILE" > "$FILE.sha256"
echo "$FILE"
