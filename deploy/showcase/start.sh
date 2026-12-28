#!/bin/bash
# Starts MySQL, Redis, the API and the web server. If one of them stops, the container stops, and the host starts it again.
set -euo pipefail

site_port="${PORT:-10000}"
# Render sets RENDER_EXTERNAL_URL. Elsewhere, set SITE_URL.
site_url="${SITE_URL:-${RENDER_EXTERNAL_URL:-http://localhost:$site_port}}"
set -a
. /srv/data/showcase.env
set +a

/opt/redis/lib/ld-musl-*.so.1 --library-path /opt/redis/lib:/opt/redis/usr-lib /opt/redis/redis-server \
  --bind 127.0.0.1 --save '' --appendonly no --maxmemory 40mb --maxmemory-policy noeviction --loglevel warning &
mysqld --log-error-verbosity=1 &

wait_for() { # wait_for <name> <command...>
  local name="$1"; shift
  for _ in $(seq 600); do
    if "$@" >/dev/null 2>&1; then return; fi
    sleep 0.5
  done
  echo "$name did not start" >&2
  exit 1
}
can_connect() { (exec 3<>"/dev/tcp/127.0.0.1/$1"); }
# Signing in once over TLS also lets MySQL remember the password check. Without it, the API is refused.
export MYSQL_PWD="$DB_PASSWORD"
wait_for MySQL mysql -h 127.0.0.1 -u pharmachoice -e 'SELECT 1' pharmachoice
wait_for Redis can_connect 6379

cd /app/backend
PORT=4000 CORS_ORIGINS="$site_url" PUBLIC_API_ORIGIN="$site_url" PUBLIC_WEB_ORIGIN="$site_url" \
  node --max-old-space-size=176 dist/server.js &
wait_for "The API" can_connect 4000

PORT="$site_port" caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
echo "The showcase is ready at $site_url"

trap 'kill $(jobs -p) 2>/dev/null; wait; exit 0' TERM INT
wait -n
echo 'A part of the showcase stopped' >&2
kill $(jobs -p) 2>/dev/null || true
exit 1
