#!/bin/bash
# Runs once while the image is built: makes the secrets, the database and the demo accounts.
set -euo pipefail

secret() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
database_password="$(secret)"
umask 077
cat > /srv/data/showcase.env <<END
DEMO_MODE=true
SHOWCASE_MODE=true
LOG_LEVEL=warn
TRUST_PROXY_HOPS=1
DB_HOST=127.0.0.1
DB_USER=pharmachoice
DB_NAME=pharmachoice
DB_POOL_SIZE=6
DB_PASSWORD=$database_password
REDIS_URL=redis://127.0.0.1:6379
JWT_SECRET=$(secret)
OTP_SECRET=$(secret)
DATA_ENCRYPTION_KEY=$(secret)
QR_SECRETS=1:$(secret)
END

mysqld --initialize-insecure
mysqld --log-error-verbosity=1 &
for _ in $(seq 120); do mysqladmin --socket=/tmp/mysql.sock -u root ping >/dev/null 2>&1 && break; sleep 0.5; done
mysql --socket=/tmp/mysql.sock -u root <<END
CREATE DATABASE pharmachoice;
CREATE USER pharmachoice@'127.0.0.1' IDENTIFIED BY '$database_password';
GRANT ALL ON pharmachoice.* TO pharmachoice@'127.0.0.1';
ALTER USER root@localhost IDENTIFIED BY '$(secret)';
END

cd /app/backend
set -a; . /srv/data/showcase.env; set +a
export CORS_ORIGINS=http://localhost
MYSQL_PWD="$database_password" mysql -h 127.0.0.1 -u pharmachoice -e 'SELECT 1' >/dev/null # see start.sh
node dist/database/cli.js migrate
node dist/database/cli.js seed
node dist/database/accounts.cli.js demo

# Runs the API once. That also saves its compiled code, so that the start on a slow host takes less time.
/opt/redis/lib/ld-musl-*.so.1 --library-path /opt/redis/lib:/opt/redis/usr-lib /opt/redis/redis-server --bind 127.0.0.1 --save '' --loglevel warning &
PORT=4000 node dist/server.js &
api=$!
for _ in $(seq 60); do (exec 3<>/dev/tcp/127.0.0.1/4000) 2>/dev/null && break; sleep 0.5; done
PORT=4000 node dist/database/showcase.cli.js
kill "$api"
wait "$api"

kill $(jobs -p)
wait
