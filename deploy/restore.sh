#!/bin/sh
# Puts a backup back. Everything that happened after it is lost. Use: sh deploy/restore.sh backups/2026-12-22-020000
set -eu
cd "$(dirname "$0")"
name="${1:-}"
[ -f "$name.sql.gz" ] && [ -f "$name.files.tar.gz" ] || { echo 'Use: sh deploy/restore.sh backups/2026-12-22-020000' >&2; exit 1; }
gzip -t "$name.sql.gz" "$name.files.tar.gz"

printf 'This replaces the whole database and all uploaded files. Type "replace" to go on: '
read -r answer
[ "$answer" = replace ] || { echo 'Nothing was changed.'; exit 1; }

docker compose stop web api
docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --user=root -e "DROP DATABASE pharmachoice; CREATE DATABASE pharmachoice CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"'
gzip -dc "$name.sql.gz" | docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql --user=pharmachoice pharmachoice'
# Waiting jobs and live positions belong to the replaced data. The database decides again what is due.
docker compose exec -T redis redis-cli FLUSHALL
docker compose run --rm --no-deps -T api sh -c 'find storage -mindepth 1 -delete && tar -C storage -xzf -' < "$name.files.tar.gz"
docker compose up -d
echo 'The backup is back.'
