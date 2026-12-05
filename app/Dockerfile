# Multi-stage: build Vite app, serve with nginx + TLS + tiny reachability helper.
FROM node:22-alpine AS build
WORKDIR /app

ARG BUILD_TIME=
ENV BUILD_TIME=$BUILD_TIME

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# Bake build timestamp into the client bundle (defaults to build-time UTC ISO)
RUN BUILD_TIME="${BUILD_TIME:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}" \
  && echo "BUILD_TIME=$BUILD_TIME" \
  && echo -n "$BUILD_TIME" > /tmp/BUILD_TIME \
  && BUILD_TIME="$BUILD_TIME" npm run build

FROM nginx:1.27-alpine AS runtime
RUN apk add --no-cache python3 \
  && mkdir -p /opt/bod /var/log/nginx /etc/nginx/certs

ARG BUILD_TIME=
COPY --from=build /tmp/BUILD_TIME /opt/bod/BUILD_TIME
# Prefer explicit build-arg; otherwise keep the stamp written during the Node build
RUN if [ -n "$BUILD_TIME" ]; then echo -n "$BUILD_TIME" > /opt/bod/BUILD_TIME; fi
ENV BUILD_TIME=
ENV BOD_HTTPS_PORT=7443
ENV BOD_STATUS_HOST=127.0.0.1
ENV BOD_STATUS_PORT=8090
ENV BOD_ACCESS_LOG=/var/log/nginx/bod_access.log
ENV BOD_DATA_DIR=/var/lib/bod

# Official image runs envsubst on /etc/nginx/templates/*.template → conf.d/
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
COPY status_server.py /opt/bod/status_server.py
COPY auth.py /opt/bod/auth.py
COPY site_bod_store.py /opt/bod/site_bod_store.py
COPY docker-entrypoint.sh /opt/bod/docker-entrypoint.sh
RUN chmod +x /opt/bod/docker-entrypoint.sh /opt/bod/status_server.py

EXPOSE 80 443
ENTRYPOINT ["/opt/bod/docker-entrypoint.sh"]
