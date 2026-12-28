# Two images from one file: "api" and "web". Build from the project's main folder; compose.yml does this for you.

FROM node:24-slim AS packages
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY e2e/package.json e2e/
RUN npm ci

FROM packages AS build-api
COPY backend backend
RUN npm run build -w backend

FROM packages AS build-web
COPY frontend frontend
# These become part of the website, where everyone can read them. Never pass a secret here.
ARG VITE_API_ORIGIN
ARG VITE_FILE_ORIGIN
ARG VITE_GOOGLE_MAPS_KEY
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_SENDER_ID
ARG VITE_FIREBASE_APP_ID
ARG VITE_FIREBASE_VAPID_KEY
RUN npm run build -w frontend \
  && npm run --silent headers -w frontend | sed -E 's/^([^:]+): (.*)$/\1 "\2"/' > /app/headers.caddy \
  && grep -q '^Content-Security-Policy ' /app/headers.caddy

# Only what the API needs to run, without development tools.
FROM node:24-slim AS api
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY e2e/package.json e2e/
RUN npm ci --omit=dev -w backend && npm cache clean --force
COPY backend/openapi.yaml backend/
COPY backend/migrations backend/migrations
COPY backend/seeds backend/seeds
COPY --from=build-api /app/backend/dist backend/dist
WORKDIR /app/backend
RUN mkdir storage && chown node:node storage
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]

FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build-web /app/headers.caddy /etc/caddy/headers.caddy
COPY --from=build-web /app/frontend/dist /srv
