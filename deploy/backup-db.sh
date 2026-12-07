#!/usr/bin/env bash
# Safe online SQLite backup (WAL-safe). Keeps the last 14 backups in data/backups/.
# Example daily 4am cron (crontab -e):
#   0 4 * * * /home/pi/workout_app/deploy/backup-db.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DB_FILE="${DB_PATH:-$APP_DIR/data/liftlog.db}"
BACKUP_DIR="$APP_DIR/data/backups"
STAMP="$(date +%Y-%m-%d)"
DEST="$BACKUP_DIR/liftlog-$STAMP.db"

mkdir -p "$BACKUP_DIR"

if [ ! -f "$DB_FILE" ]; then
  echo "Database not found at $DB_FILE"
  exit 1
fi

node -e "
import('better-sqlite3').then(async ({ default: Database }) => {
  const db = new Database(process.argv[1], { readonly: true });
  await db.backup(process.argv[2]);
  db.close();
  console.log('Backed up to', process.argv[2]);
});
" "$DB_FILE" "$DEST"

# Prune backups older than 14 days
find "$BACKUP_DIR" -name 'liftlog-*.db' -mtime +14 -delete
