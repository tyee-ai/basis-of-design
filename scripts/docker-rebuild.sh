#!/usr/bin/env bash
# Force a clean Docker rebuild of the BoD workspace app (busts layer cache).
# Run from any cwd; uses the repo root that contains this script.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "==> Repo: $ROOT"
echo "==> Branch / tip:"
git rev-parse --abbrev-ref HEAD
git log -1 --oneline

if [[ ! -f app/src/pages/ImportSiteBod.tsx ]]; then
  echo "ERROR: app/src/pages/ImportSiteBod.tsx missing — pull main (PR #4) before rebuilding." >&2
  exit 1
fi
if ! grep -q 'Data Center Cooling' app/src/pages/Standards.tsx; then
  echo "ERROR: Standards.tsx missing 'Data Center Cooling' — checkout a tip that includes PR #4." >&2
  exit 1
fi

# Fresh stamp so footer + /api/reachability prove this rebuild (also changes build ARG)
export BUILD_TIME="${BUILD_TIME:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}"
echo "==> BUILD_TIME=$BUILD_TIME"

if [[ -f .env ]]; then
  echo "==> Host ports from .env (HTTP redirects to HTTPS):"
  grep -E '^BOD_(HTTP|HTTPS)_PORT=' .env || true
fi
echo "    Defaults: HTTP ${BOD_HTTP_PORT:-8080} → HTTPS ${BOD_HTTPS_PORT:-7443}"
echo "    Open the UI on HTTPS, e.g. https://192.168.1.227:${BOD_HTTPS_PORT:-7443}/"
echo "    Do not judge the deploy by HTTP :${BOD_HTTP_PORT:-8080} alone (redirect only)."

echo "==> docker compose build --no-cache --pull"
docker compose build --no-cache --pull

echo "==> docker compose up -d --force-recreate --remove-orphans"
docker compose up -d --force-recreate --remove-orphans

echo "==> Container status"
docker compose ps

echo "==> Image-baked BUILD_TIME"
docker compose exec -T bod-app cat /opt/bod/BUILD_TIME
echo

HTTPS_PORT="${BOD_HTTPS_PORT:-}"
if [[ -z "$HTTPS_PORT" && -f .env ]]; then
  HTTPS_PORT="$(grep -E '^BOD_HTTPS_PORT=' .env | tail -1 | cut -d= -f2- | tr -d '\r' || true)"
fi
HTTPS_PORT="${HTTPS_PORT:-7443}"

echo "==> /api/ping (HTTPS :${HTTPS_PORT})"
curl -skS "https://127.0.0.1:${HTTPS_PORT}/api/ping" || {
  echo "WARN: curl to https://127.0.0.1:${HTTPS_PORT}/api/ping failed — check certs + port mapping." >&2
}

echo
echo "Done. Verify in the browser:"
echo "  1) https://192.168.1.227:${HTTPS_PORT}/  — sidebar footer Build date ≈ $BUILD_TIME"
echo "  2) Reachability — buildTime matches"
echo "  3) Standards → heading Data Center Cooling"
echo "  4) Site BoDs → Add existing → /sites/import"
