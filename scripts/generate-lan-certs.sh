#!/usr/bin/env bash
# Generate TLS certs for home-LAN HTTPS (openssl self-signed or mkcert).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CERT_DIR="${CERT_DIR:-$ROOT/certs}"
DAYS="${DAYS:-825}"
CN="${CN:-bod.local}"

mkdir -p "$CERT_DIR"

usage() {
  cat <<EOF
Usage: $(basename "$0") [--mkcert] [extra SAN hostnames/IPs...]

Writes:
  $CERT_DIR/tls.crt
  $CERT_DIR/tls.key

Examples:
  $(basename "$0")
  $(basename "$0") 192.168.1.227 bod.home
  $(basename "$0") --mkcert 192.168.1.227

Env:
  CERT_DIR   Output directory (default: repo certs/)
  CN         Common Name (default: bod.local)
  DAYS       Validity days for openssl (default: 825)
EOF
}

USE_MKCERT=0
SAN_EXTRAS=()
for arg in "$@"; do
  case "$arg" in
    -h|--help) usage; exit 0 ;;
    --mkcert) USE_MKCERT=1 ;;
    *) SAN_EXTRAS+=("$arg") ;;
  esac
done

if [[ "$USE_MKCERT" -eq 1 ]]; then
  if ! command -v mkcert >/dev/null 2>&1; then
    echo "mkcert not found. Install from https://github.com/FiloSottile/mkcert" >&2
    echo "Then run: mkcert -install && $0 --mkcert ..." >&2
    exit 1
  fi
  NAMES=("localhost" "127.0.0.1" "::1" "$CN" "${SAN_EXTRAS[@]}")
  echo "Generating trusted LAN cert with mkcert for: ${NAMES[*]}"
  mkcert -cert-file "$CERT_DIR/tls.crt" -key-file "$CERT_DIR/tls.key" "${NAMES[@]}"
  echo "Wrote $CERT_DIR/tls.crt and $CERT_DIR/tls.key"
  exit 0
fi

# openssl self-signed with SAN
SAN_DNS=("localhost" "$CN")
SAN_IP=("127.0.0.1")
for extra in "${SAN_EXTRAS[@]+"${SAN_EXTRAS[@]}"}"; do
  if [[ "$extra" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || [[ "$extra" == *:* ]]; then
    SAN_IP+=("$extra")
  else
    SAN_DNS+=("$extra")
  fi
done

SAN_LINES=()
i=1
for d in "${SAN_DNS[@]}"; do
  SAN_LINES+=("DNS.$i = $d")
  i=$((i + 1))
done
i=1
for ip in "${SAN_IP[@]}"; do
  SAN_LINES+=("IP.$i = $ip")
  i=$((i + 1))
done

CONF="$(mktemp)"
trap 'rm -f "$CONF"' EXIT
cat >"$CONF" <<EOF
[req]
default_bits = 2048
prompt = no
default_md = sha256
distinguished_name = dn
x509_extensions = v3_req

[dn]
CN = $CN
O = Basis of Design (LAN)
OU = Local Dev

[v3_req]
subjectAltName = @alt_names
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth

[alt_names]
$(printf '%s\n' "${SAN_LINES[@]}")
EOF

echo "Generating self-signed cert (openssl) CN=$CN SAN=${SAN_DNS[*]} ${SAN_IP[*]}"
openssl req -x509 -nodes -newkey rsa:2048 \
  -keyout "$CERT_DIR/tls.key" \
  -out "$CERT_DIR/tls.crt" \
  -days "$DAYS" \
  -config "$CONF"

chmod 644 "$CERT_DIR/tls.crt"
chmod 600 "$CERT_DIR/tls.key"
echo "Wrote $CERT_DIR/tls.crt and $CERT_DIR/tls.key"
echo "Browsers will warn on self-signed certs unless you trust the cert or use --mkcert."
