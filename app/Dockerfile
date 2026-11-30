# Multi-stage: build Vite app, serve static assets with nginx + TLS.
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM nginx:1.27-alpine AS runtime
# Official image runs envsubst on /etc/nginx/templates/*.template → conf.d/
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

# Certs are mounted at runtime: /etc/nginx/certs/tls.crt + tls.key
RUN mkdir -p /etc/nginx/certs

# Default for envsubst if compose/env omits it
ENV BOD_HTTPS_PORT=7443

EXPOSE 80 443
CMD ["nginx", "-g", "daemon off;"]
