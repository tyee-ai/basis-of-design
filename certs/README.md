# TLS certificates (LAN HTTPS)

The compose stack mounts this directory read-only at `/etc/nginx/certs` inside the container. nginx expects:

| File | Purpose |
| --- | --- |
| `tls.crt` | Certificate (PEM) |
| `tls.key` | Private key (PEM) |

These files are **gitignored**. Generate them on the host before `docker compose up`.

## Quick start (self-signed openssl)

From the repo root, include your LAN IP and any local hostname:

```bash
chmod +x scripts/generate-lan-certs.sh
./scripts/generate-lan-certs.sh 192.168.1.227 bod.local
```

Example host: `192.168.1.227` (adjust if your LAN address differs).

## Trusted LAN certs (mkcert)

Avoid browser warnings by installing a local CA:

```bash
# https://github.com/FiloSottile/mkcert
mkcert -install
./scripts/generate-lan-certs.sh --mkcert 192.168.1.227 bod.local
```

Trust the CA on each client device that should open the app without warnings.

## Manual openssl (equivalent)

```bash
mkdir -p certs
openssl req -x509 -nodes -newkey rsa:2048 \
  -keyout certs/tls.key -out certs/tls.crt -days 825 \
  -subj "/CN=bod.local" \
  -addext "subjectAltName=DNS:localhost,DNS:bod.local,IP:127.0.0.1,IP:192.168.1.227"
```

## Run with HTTPS

```bash
docker compose up --build -d
```

Open **`https://192.168.1.227:7443/`** (default `BOD_HTTPS_PORT=7443`). Host HTTP `:8080` redirects to HTTPS `:7443`.
