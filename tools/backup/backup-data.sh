#!/usr/bin/env bash
# Encrypted backup of the local data directory.
# Usage:
#   BACKUP_PASSPHRASE='...' npm run backup
#   BACKUP_DIR=/path/to/backups BACKUP_PASSPHRASE='...' npm run backup
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." >/dev/null 2>&1 && pwd -P)"
DATA_DIR="${DATA_DIR:-$ROOT/data}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"

if [[ ! -d "$DATA_DIR" ]]; then
  echo "Data directory not found: $DATA_DIR" >&2
  exit 1
fi
if [[ -z "${BACKUP_PASSPHRASE:-}" ]]; then
  echo "Set BACKUP_PASSPHRASE before running the backup." >&2
  exit 2
fi
if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required." >&2
  exit 3
fi

umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
PLAIN="$BACKUP_DIR/ev-garage-$TIMESTAMP.tar.gz"
ENCRYPTED="$PLAIN.enc"

cleanup() {
  rm -f "$PLAIN"
}
trap cleanup EXIT

DATA_PARENT="$(cd -- "$(dirname -- "$DATA_DIR")" >/dev/null 2>&1 && pwd -P)"
DATA_NAME="$(basename -- "$DATA_DIR")"
tar -czf "$PLAIN" \
  -C "$DATA_PARENT" \
  --exclude='*.tmp' \
  "$DATA_NAME"

openssl enc -aes-256-cbc -pbkdf2 -salt \
  -in "$PLAIN" \
  -out "$ENCRYPTED" \
  -pass env:BACKUP_PASSPHRASE

chmod 600 "$ENCRYPTED"
echo "Encrypted backup written: $ENCRYPTED"
echo "Decrypt with:"
echo "  openssl enc -d -aes-256-cbc -pbkdf2 -in \"$ENCRYPTED\" -out ev-garage.tar.gz -pass env:BACKUP_PASSPHRASE"