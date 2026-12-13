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
# pg_dump must be the server's major version or newer (an older pg_dump refuses a newer server; QA 10/11).
SERVER_MAJOR=$(psql "$DATABASE_URL" -Atc "SHOW server_version_num" | cut -c1-2)
DUMP_MAJOR=$(pg_dump --version | grep -oE '[0-9]+' | head -1)
if [ "$DUMP_MAJOR" -lt "$SERVER_MAJOR" ]; then
  echo "✘ pg_dump $DUMP_MAJOR is older than the database server ($SERVER_MAJOR). Install postgresql-client-$SERVER_MAJOR, or run:" >&2
  echo "  docker run --rm -e DATABASE_URL -v \"\$PWD:/out\" postgres:$SERVER_MAJOR pg_dump --format=custom --no-owner --no-privileges --file=/out/backup.dump \"\$DATABASE_URL\"" >&2
  exit 1
fi
trap 'rm -f "$FILE" "$FILE.sha256"' ERR   # never leave a partial or unverified backup behind
pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -out "$FILE"
# Verify: the encrypted file decrypts and is a complete, readable pg_dump archive.
CHECK=$(mktemp); trap 'rm -f "$FILE" "$FILE.sha256" "$CHECK"' ERR
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$FILE" -out "$CHECK"
pg_restore --list "$CHECK" | grep -q 'TABLE DATA' ; rm -f "$CHECK"
sha256sum "$FILE" > "$FILE.sha256"
trap - ERR
echo "$FILE"
