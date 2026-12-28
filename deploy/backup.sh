#!/bin/sh
# Saves the database and the uploaded files in deploy/backups, and deletes backups older than 14 days.
# Copy them to another place too: a backup on the same server is lost together with it.
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p backups
name="backups/$(date +%Y-%m-%d-%H%M%S)"

# --single-transaction reads one moment in time without stopping the website.
docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump --user=pharmachoice --single-transaction --no-tablespaces --set-gtid-purged=OFF pharmachoice' > "$name.sql.part"
tail -n 1 "$name.sql.part" | grep -q 'Dump completed' # an incomplete copy must never look like a backup
gzip -c "$name.sql.part" > "$name.sql.gz"
rm "$name.sql.part"
docker compose exec -T api tar -C /app/backend/storage -czf - . > "$name.files.tar.gz.part"
mv "$name.files.tar.gz.part" "$name.files.tar.gz"

find backups -name '*.gz' -mtime +14 -delete
echo "Saved $name.sql.gz and $name.files.tar.gz"
