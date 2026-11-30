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
./scripts/generate-lan-certs.sh 192.168.1.50 bod.local
```

Replace `192.168.1.50` with the host’s LAN address (`ip addr` / `ipconfig`).

## Trusted LAN certs (mkcert)

Avoid browser warnings by installing a local CA:

```bash
# https://github.com/FiloSottile/mkcert
mkcert -install
./scripts/generate-lan-certs.sh --mkcert 192.168.1.50 bod.local
```

Trust the CA on each client device that should open the app without warnings.

## Manual openssl (equivalent)

```bash
mkdir -p certs
openssl req -x509 -nodes -newkey rsa:2048 \
  -keyout certs/tls.key -out certs/tls.crt -days 825 \
  -subj "/CN=bod.local" \
  -addext "subjectAltName=DNS:localhost,DNS:bod.local,IP:127.0.0.1,IP:192.168.1.50"
```

## Run with HTTPS

```bash
docker compose up --build -d
```

Then open `https://<lan-ip>/` or `https://localhost/`. Port 80 redirects to HTTPS.
