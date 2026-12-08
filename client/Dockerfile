FROM node:24.23.0-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS build
WORKDIR /app/client

COPY client/package.json client/package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund

COPY client/index.html client/tsconfig*.json client/vite.config.ts ./
COPY client/src ./src
COPY shared/types/api.d.ts ../shared/types/api.d.ts
RUN npm run build

FROM nginx:stable-alpine AS runtime
ENV PORT=80 CAMPUSHUB_API_UPSTREAM=pending NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    NGINX_ENVSUBST_FILTER="^(PORT|CAMPUSHUB_API_UPSTREAM|NGINX_LOCAL_RESOLVERS)$"
COPY --chmod=755 client/19-campus-upstream.envsh /docker-entrypoint.d/
COPY client/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/client/dist /usr/share/nginx/html
EXPOSE 80
