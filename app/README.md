# Basis of Design — workspace app

Local-first UI for BoD templates, site/cluster instances, project standards, and the rack-type matrix.

## Run (dev)

```bash
npm install
npm run dev
```

Build: `npm run build` · Preview: `npm run preview`

## Run in Docker (HTTPS)

From the **repo root** (not `app/`):

```bash
./scripts/generate-lan-certs.sh 192.168.1.227 bod.local
docker compose up --build -d
```

- Image: multi-stage `app/Dockerfile` (Vite build → **nginx** TLS)
- Host ports (compose env): `BOD_HTTPS_PORT` default **7443**, `BOD_HTTP_PORT` default **8080**
- Inside the container nginx listens on 443/80; HTTP redirects to `https://$host:$BOD_HTTPS_PORT`
- Certs volume: `./certs` → `/etc/nginx/certs` (`tls.crt`, `tls.key`) — **no `dist` bind-mount** (UI is baked into the image)

Open **`https://192.168.1.227:7443/`** (not HTTP alone — `:8080` / custom `BOD_HTTP_PORT` like `8088` is redirect-only).

- Sidebar footer: **Build date** (baked at image build)
- Nav **Reachability**: session count + source IPs (`/api/ping`, `/api/reachability`)

Override ports:

```bash
BOD_HTTPS_PORT=7443 BOD_HTTP_PORT=8080 docker compose up --build -d
```

After pulling UI changes, prefer a **no-cache** rebuild so Docker does not keep a stale `bod-workspace:local` layer:

```bash
./scripts/docker-rebuild.sh
```

Trusted LAN CA: `mkcert -install && ./scripts/generate-lan-certs.sh --mkcert 192.168.1.227 bod.local`

## Persistence

Data lives in `localStorage` key `bod-app-store-v1` via `src/storage/repository.ts`. Domain types in `src/types/models.ts` are shaped so a REST/API backend can replace the repository later.

## Feature map

| Feature | Path | Notes |
| --- | --- | --- |
| Templates | `/templates` | Seeded canonical set + add custom; open modules (CPU Node 2.0 at `/templates/tmpl-canonical/modules/cpu-nodes`) |
| Create / edit site BoD | `/sites/new`, `/sites/:id` | Location, power, GPU, SUs, N-S/E-W, CPU, storage; export JSON from edit |
| Add existing site BoD | `/sites/import` | Word (.docx) stored as original binary artifact (download as .docx; name/code from filename); JSON / Markdown import; or register identity + artifact |
| Standards & defaults | `/standards` → section pages | Network Plane Naming, SU Baseline by GPU Family, Data Center Cooling, Power, Workflow |
| Rack types matrix | `/rack-types?site=` | Foundation §3 columns by rack role |

Out of scope: auth, multi-user sync, ARB automation.
