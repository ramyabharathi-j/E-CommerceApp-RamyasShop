#!/usr/bin/env bash
# Writes a compressed dump of the production database to backups/ and keeps the newest 14.
#
#   bash deploy/backup-db.sh
#
# Daily at 03:00 with cron (crontab -e), adjusting the path to your clone:
#   0 3 * * * bash /home/ubuntu/ramyasshop/deploy/backup-db.sh >> /home/ubuntu/ramyasshop/backups/backup.log 2>&1
#
# Restore a dump (replaces the current data):
#   gunzip -c backups/<file>.sql.gz | docker compose -f docker-compose.prod.yml exec -T db psql -U shop -d shopdb
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p backups
FILE="backups/shopdb-$(date +%F-%H%M).sql.gz"
docker compose -f docker-compose.prod.yml exec -T db pg_dump -U shop --clean --if-exists shopdb | gzip > "$FILE"
echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1))"

ls -1t backups/shopdb-*.sql.gz | tail -n +15 | xargs -r rm --
