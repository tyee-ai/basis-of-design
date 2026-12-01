#!/bin/sh
set -eu

# Prefer image-baked build stamp if compose did not pass BUILD_TIME
if [ -z "${BUILD_TIME:-}" ] && [ -f /opt/bod/BUILD_TIME ]; then
  BUILD_TIME="$(cat /opt/bod/BUILD_TIME)"
  export BUILD_TIME
fi

# Ensure access log path exists for the status helper
mkdir -p /var/log/nginx "${BOD_DATA_DIR:-/var/lib/bod}"
touch /var/log/nginx/bod_access.log
chown nginx:nginx /var/log/nginx/bod_access.log 2>/dev/null || true

# Background reachability helper (sessions + source IPs)
python3 /opt/bod/status_server.py &

exec /docker-entrypoint.sh nginx -g "daemon off;"
