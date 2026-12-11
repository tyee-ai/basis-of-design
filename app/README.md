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
- Certs volume: `./certs` → `/etc/nginx/certs` (`tls.crt`, `tls.key`)
- Site BoD volume: `./data` (or `BOD_DATA_HOST_PATH`) → `/var/lib/bod`. Records are in `./data/site-bods`. Kept across `docker compose up --force-recreate`

Open **`https://192.168.1.227:7443/`**.

- Sidebar footer: **Build date** (baked at image build)
- Nav **Reachability**: session count + source IPs (`/api/ping`, `/api/reachability`)

Override ports:

```bash
BOD_HTTPS_PORT=7443 BOD_HTTP_PORT=8080 docker compose up --build -d
```

Trusted LAN CA: `mkcert -install && ./scripts/generate-lan-certs.sh --mkcert 192.168.1.227 bod.local`

## Persistence

Site BoDs (including original Word `.docx` bytes, JSON imports, and Markdown imports) are stored by the API (`/api/site-bods`) under `BOD_DATA_DIR` (`/var/lib/bod` in Docker, host directory `./data`, files in `./data/site-bods`). See the repo README Docker notes.

Templates and standards stay in this browser (`localStorage` key `bod-app-store-v1`). On first load, if that key still has site BoDs and the server has none, the app uploads them once and then treats the server as the source of truth.

For `npm run dev`, run the API beside Vite so `/api` is proxied to it. Set the same auth variables compose uses (see the repo `.env.example`); the password itself is not a variable.

```bash
BOD_DATA_DIR=../data \
BOD_AUTH_USERNAME='replace-with-username' \
BOD_AUTH_PASSWORD_HASH='scrypt:16384:8:1:replace-with-salt:replace-with-hash' \
python3 status_server.py
```

## Feature map

| Feature | Path | Notes |
| --- | --- | --- |
| Templates | `/templates` | Seeded canonical set + add custom; open modules (CPU Node 2.0 at `/templates/tmpl-canonical/modules/cpu-nodes`) |
| Create / edit site BoD | `/sites/new`, `/sites/:id` | Requirements, SU sizing, N-S/E-W/management, CPU, storage, engineering checks, draft / issued / approved |
| Packages | `/sites/:id/facility` and `/network`, `/deployment`, `/procurement` | Generated from the saved site record. Download Markdown. Word files stay Word |
| Distribution report | `/sites/:id/distribution` | Full saved record for distribution. Empty fields omitted. Download a print-ready page or print to PDF. Only after the site is saved |
| BoD document | Saved site only | Word `.docx` in the YVR enhanced outline, from the saved site and its rack matrix. Same gate as the distribution report. Not offered on `/sites/new` |
| Add existing site BoD | `/sites/import` | Word (.docx) stored as original binary artifact (download as .docx; name/code from filename); JSON / Markdown import; or register identity + artifact |
| Standards & defaults | `/standards` → section pages | Network Plane Naming, SU Baseline, Data Center Cooling, Power, Equipment catalog, Workflow |
| Rack types matrix | `/rack-types?site=` | Foundation §3 columns by rack role |

The equipment catalog is stored on the server next to site BoDs (`equipment-catalog.json`). Approval needs a name and a time, and the server rejects it while validation failures remain. Pages and `/api` require the shared login (`BOD_AUTH_USERNAME` / `BOD_AUTH_PASSWORD_HASH`).

**Save to Google Drive**, on a saved site, the site list, and the distribution report, asks the person who clicks to sign in with Google, then uploads the Word BoD and the distribution report PDF to a `Basis of Design` folder in that account. Set `BOD_GOOGLE_CLIENT_ID` to the OAuth web client id (see the repo README). Until it is set, the button does not open Google.
