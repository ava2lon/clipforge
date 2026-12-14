#!/usr/bin/env bash
# ClipForge database backup (Phase 11 runbook section 4).
# Usage: DATABASE_URL=postgres://... ./scripts/backup_supabase.sh [backup-dir]
# Requires pg_dump (PostgreSQL client tools). Writes a custom-format dump
# plus a SHA-256 checksum, then prunes local dumps older than
# BACKUP_RETENTION_DAYS (default 14). Never commit the output.
set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  echo "error: DATABASE_URL is not set. Refusing to guess a target database." >&2
  echo "Use the Supabase connection string from Project Settings > Database." >&2
  exit 1
fi

if ! command -v pg_dump >/dev/null 2>&1; then
  echo "error: pg_dump not found. Install postgresql-client tools first." >&2
  exit 1
fi

BACKUP_DIR="${1:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
mkdir -p "$BACKUP_DIR"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/clipforge-$STAMP.dump"

echo "Dumping database to $OUT ..."
pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" --file="$OUT"

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$OUT" > "$OUT.sha256"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$OUT" > "$OUT.sha256"
fi

echo "Checksum:"
cat "$OUT.sha256" 2>/dev/null || echo "(no sha256 tool available)"

find "$BACKUP_DIR" -name 'clipforge-*.dump' -type f -mtime "+$RETENTION_DAYS" -print -delete || true
find "$BACKUP_DIR" -name 'clipforge-*.dump.sha256' -type f -mtime "+$RETENTION_DAYS" -print -delete || true

echo "Backup complete: $OUT"
echo "Next: copy $OUT* to encrypted off-host storage, then run the restore drill (runbook section 4)."
