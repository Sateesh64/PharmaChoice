# The free public showcase: website, API, MySQL and Redis in one container with an invented database inside.
# Every start begins again with that database. Never use it for real customers: deploy/compose.yml is for a real server.
# Build from the project's main folder: docker build -f deploy/showcase/Dockerfile -t pharmachoice-showcase .

FROM node:24-slim AS build
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY e2e/package.json e2e/
RUN npm ci
COPY backend backend
COPY frontend frontend
ENV VITE_API_ORIGIN=same-origin VITE_SHOWCASE=true
RUN npm run build -w backend && npm run build -w frontend \
  && npm run --silent headers -w frontend | sed -E 's/^([^:]+): (.*)$/\1 "\2"/' > headers.caddy \
  && grep -q '^Content-Security-Policy ' headers.caddy

# bcrypt brings its own binaries, so these packages also work on the system of the MySQL image.
FROM node:24-slim AS packages
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY e2e/package.json e2e/
RUN npm ci --omit=dev -w backend

FROM redis:8-alpine AS redis
FROM caddy:2-alpine AS caddy

FROM mysql:8.4
COPY --from=packages /usr/local/bin/node /usr/local/bin/node
COPY --from=caddy /usr/bin/caddy /usr/local/bin/caddy
# This Redis was built for another system, so it brings its own libraries.
COPY --from=redis /usr/local/bin/redis-server /opt/redis/redis-server
COPY --from=redis /lib /opt/redis/lib
COPY --from=redis /usr/lib /opt/redis/usr-lib
COPY --from=packages /app/node_modules /app/node_modules
COPY --from=build /app/backend/package.json /app/backend/openapi.yaml /app/backend/
COPY --from=build /app/backend/migrations /app/backend/migrations
COPY --from=build /app/backend/seeds /app/backend/seeds
COPY --from=build /app/backend/dist /app/backend/dist
COPY --from=build /app/headers.caddy /etc/caddy/headers.caddy
COPY --from=build /app/frontend/dist /srv/website
COPY deploy/showcase/Caddyfile /etc/caddy/Caddyfile
COPY deploy/showcase/my.cnf /etc/my.cnf
COPY deploy/showcase/start.sh deploy/showcase/prepare.sh /app/showcase/
RUN mkdir -p /srv/data /app/backend/storage && chown -R mysql:mysql /srv/data /app/backend/storage
USER mysql
ENV HOME=/tmp NODE_ENV=production NODE_COMPILE_CACHE=/srv/data/node-cache
# Makes the tables, the demo accounts and a few finished orders now, so that a start takes less time.
RUN bash /app/showcase/prepare.sh
EXPOSE 10000
ENTRYPOINT ["bash", "/app/showcase/start.sh"]
