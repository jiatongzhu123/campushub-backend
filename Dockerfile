FROM node:24.23.0-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS node-base

FROM node-base AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    MONGOMS_DISABLE_POSTINSTALL=1 npm ci --include=dev --no-audit --no-fund

COPY tsconfig.json tsconfig.docker.json ./
COPY src ./src
COPY shared ./shared
RUN npm run build -- --project tsconfig.docker.json

FROM node-base AS runtime
ENV NODE_ENV=production PORT=5000
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --no-audit --no-fund
COPY --from=build /app/dist ./dist

USER node
EXPOSE 5000
CMD ["node", "dist/app.js"]
