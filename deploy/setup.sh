#!/bin/sh
# Makes deploy/.env with new random secrets. Use: sh deploy/setup.sh your-domain.example
set -eu
cd "$(dirname "$0")"

domain="${1:-}"
case "$domain" in
  '' | *://* | */* | *' '*) echo 'Use: sh deploy/setup.sh your-domain.example   (without https://)' >&2; exit 1 ;;
esac
if [ -e .env ]; then
  echo 'deploy/.env exists already and was not changed. Edit it by hand, so that no secret is lost.' >&2
  exit 1
fi

umask 077 # only you can read the file
secret() { openssl rand -hex 32; }
sed -e "s|^SITE_DOMAIN=.*|SITE_DOMAIN=$domain|" \
  -e "s|^MYSQL_ROOT_PASSWORD=.*|MYSQL_ROOT_PASSWORD=$(secret)|" \
  -e "s|^MYSQL_PASSWORD=.*|MYSQL_PASSWORD=$(secret)|" \
  -e "s|^JWT_SECRET=.*|JWT_SECRET=$(secret)|" \
  -e "s|^OTP_SECRET=.*|OTP_SECRET=$(secret)|" \
  -e "s|^DATA_ENCRYPTION_KEY=.*|DATA_ENCRYPTION_KEY=$(secret)|" \
  -e "s|^QR_SECRETS=.*|QR_SECRETS=1:$(secret)|" .env.example > .env
echo "Made deploy/.env for https://$domain. Keep a copy of it in a safe place."
