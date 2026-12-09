# Basis of Design

Reusable **Basis of Design (BoD)** templates for greenfield data centers and cluster upgrades.

A BoD is a **Foundation** document plus **modules**. Fill the modules that apply, roll them into Foundation, pass **ARB**, then distribute to BoM, DCO, NViS, and Internal.

## How to use

1. Copy [`docs/bod-template/`](docs/bod-template/) to a site folder (e.g. `docs/bod-SITE_CODE/`).
2. Fill input modules (GPU, CPU, Storage, network planes, Edge, Control Plane), then roll up into `00-foundation.md`.
3. Mark unused modules `Status: Not in scope` rather than deleting them.
4. Keep open items in Foundation until the integrator quote lands.
5. After Foundation is ready: **ARB** review, then distribute.

Start here: **[docs/bod-template/README.md](docs/bod-template/README.md)**

## Workflow

```text
GPU Compute ─┐
CPU Compute ─┤
Storage ─────┤
N-S Network ─┼──► Foundation BoD ──► ARB ──► BoM / DCO / NViS / Internal
E-W Network ─┤
Edge Network ┤
Management ──┤
Control Plane┘
```

Diagram: [`docs/media/bod-module-flow.png`](docs/media/bod-module-flow.png)

## Document set

| Layer | File | Covers |
| --- | --- | --- |
| Foundation | [`00-foundation.md`](docs/bod-template/00-foundation.md) | Power, cooling / coolant / CDU, GPU family, SU baselines, rack type summary matrix |
| Network | [`01-network.md`](docs/bod-template/01-network.md) | Front-end (North-South), East-West, Management |
| Storage | [`02-storage.md`](docs/bod-template/02-storage.md) | Storage architecture and data paths |
| CPU nodes | [`03-cpu-nodes.md`](docs/bod-template/03-cpu-nodes.md) | CPU Node 2.0 compute |
| GPU nodes | [`04-gpu-nodes.md`](docs/bod-template/04-gpu-nodes.md) | GPU compute; SU sizing from canonical baselines |
| Edge Network | [`05-edge-network.md`](docs/bod-template/05-edge-network.md) | Stub |
| Control Plane | [`06-control-plane.md`](docs/bod-template/06-control-plane.md) | Stub |

## Network plane names (canonical)

| Primary label | Role |
| --- | --- |
| **Front-end (North-South)** | Ethernet access to GPU, compute, and storage nodes |
| **East-West** | GPU-to-GPU; InfiniBand or Ethernet with RoCEv2 |
| **Management** | BMC / iDRAC / IPMI / iLO (examples) and network-device management ports |

Use these labels in every module. Detail lives in [`01-network.md`](docs/bod-template/01-network.md).

## Scalable Unit (SU) baselines (canonical)

Do not invent site-specific SU sizes unless Foundation records an override.

### Rack Server / HGX

| Family | Nodes per SU | GPUs per SU |
| --- | --- | --- |
| H100, H200, B200 | 32 | 256 |
| B300 | 72 | 576 |

### Rack Scale (NVL72)

| Family | Racks per SU | GPUs per SU |
| --- | --- | --- |
| GB300 | 16 | 1152 |
| Vera Rubin | 14 | 1008 |

## ARB workflow

1. Complete applicable **input modules**.
2. Roll up into **Foundation BoD** (power, cooling, SU, rack type matrix, open items).
3. Submit to **ARB** (Architecture Review Board).
4. After approval, distribute to **BoM**, **DCO**, **NViS**, and **Internal**.

## Web app (local workspace)

A Vite + React + TypeScript UI under [`app/`](app/). Site BoDs are stored on the server (see Docker notes below). Templates and standards stay in this browser.

### Dev (Node on the host)

```bash
cd app
npm install
npm run dev
```

Open the printed local URL (typically `http://localhost:5173`).

### Docker / HTTPS (recommended for home LAN)

Multi-stage image builds the Vite app and serves it with **nginx over TLS**. Certificates are mounted from `./certs` (`tls.crt` + `tls.key`).

```bash
# 1) Generate LAN certs (Drew's host example: 192.168.1.227)
chmod +x scripts/generate-lan-certs.sh
./scripts/generate-lan-certs.sh 192.168.1.227 bod.local

# Trusted local CA (optional, no browser warning):
# mkcert -install && ./scripts/generate-lan-certs.sh --mkcert 192.168.1.227 bod.local

# 2) Build and run — HTTPS on host port 7443 (override with BOD_HTTPS_PORT)
docker compose up --build -d
# optional: BOD_HTTPS_PORT=7443 BOD_HTTP_PORT=8080 docker compose up --build -d
```

Open **`https://192.168.1.227:7443/`**. HTTP on host `:8080` redirects to HTTPS `:7443`. Details: [`certs/README.md`](certs/README.md), [`.env.example`](.env.example).

Sidebar footer shows the **build date**. **Reachability** (nav) lists browser sessions and source IPs for LAN debugging (`/api/reachability`).

### Site BoD storage

Site BoDs — created in the app, or imported from JSON, Markdown, or Word — are stored on the server, not in the browser. Word `.docx` files are kept as the original bytes (they are not converted to JSON or Markdown).

Host path: **`./data`** (override with `BOD_DATA_HOST_PATH`), mounted at **`/var/lib/bod`** in the container. Site BoD files are written to **`./data/site-bods`**. `docker compose up --force-recreate` recreates the container and leaves this directory in place, so site BoDs are not wiped. Delete `./data` only when you mean to remove them.

Inside the mount:

| Path | Contents |
| --- | --- |
| `site-bods/index.json` | List order |
| `site-bods/<id>/record.json` | Site BoD fields (no `.docx` payload) |
| `site-bods/<id>/artifact` | Original Word `.docx` bytes, when the site has one |
| `site-bods/<id>/rack.json` | Rack-type matrix for that site |
| `equipment-catalog.json` | Vendor-neutral equipment catalog (part numbers for the procurement package) |
| `auth-session-secret` | Cookie signing key created on first start when `BOD_AUTH_SESSION_SECRET` is unset. Not a site BoD |
| `auth-session-epoch` | Logout counter. Not a site BoD |

The first time a browser loads the app, if that browser still has site BoDs under `localStorage` key `bod-app-store-v1` and the server has none, those records are uploaded once. After that the server is the list every browser sees. Templates and standards stay in the browser.

### Save to Google Drive

On a saved site, the site list, and the distribution report, **Save to Google Drive** uploads two files into a `Basis of Design` folder in the Google account of the person who clicks the button:

- the Word Basis of Design (`*-basis-of-design.docx`)
- the distribution report PDF (`*-distribution-report.pdf`)

The files come from the site BoD stored on the server. Use **Save changes** first when the form has edits that are not stored yet.

Google asks that person to choose an account and sign in before anything is uploaded. A browser that is already signed in to Google shows the account chooser; otherwise Google asks for that account's password. The app only receives permission for files it creates (`drive.file`). It does not see the rest of their Drive, and it does not store the access token. Saving the same names again updates those files in that account's folder.

This stays off until the server has a Google OAuth client id:

1. In Google Cloud Console, configure an OAuth consent screen. If the app is in testing, add each Google account that will save files as a test user.
2. Create an OAuth client of type **Web application**.
3. Under **Authorized JavaScript origins**, add this site's origin, including the port (for example `https://192.168.1.227:7443`). No redirect URI is used.
4. Enable the Google Drive API for the project.
5. Set `BOD_GOOGLE_CLIENT_ID` to that client id (it ends in `.apps.googleusercontent.com`).

The id is public. Do not put a client secret in the app or in git. Until the variable is set, the button explains that and does not open Google.

Share the `Basis of Design` folder from Google Drive with anyone else who needs the files, including whoever runs production. Production still reads its own data directory for the live site list. The Drive folder is the copy of the Word BoD and the distribution report.

### Login

Every page, and every API route that reads or writes site BoDs or the equipment catalog, requires the single shared account. There is no signup and no password reset. **Log out** in the sidebar returns to the sign-in page.

The server compares the password to a scrypt hash (`BOD_AUTH_PASSWORD_HASH`). The password is not in the client bundle. `docker compose` sets `BOD_AUTH_USERNAME` (default `!nfr4`) and the hash so that account works without an extra env file. Override either value from an untracked `.env`. Names and placeholders are in [`.env.example`](.env.example). Generate a replacement hash with `python3 scripts/hash-auth-password.py` (the password is read from stdin).

If `BOD_AUTH_SESSION_SECRET` is unset, the server creates `auth-session-secret` in the data directory. Log out clears the cookie and bumps `auth-session-epoch` in that same directory so a copied cookie stops working. Existing files under `site-bods/` and `equipment-catalog.json` are left in place.

Equivalent without compose:

```bash
docker build -t bod-workspace:local ./app
docker run --rm -e BOD_HTTPS_PORT=7443 \
  -e BOD_AUTH_USERNAME -e BOD_AUTH_PASSWORD_HASH \
  -p 8080:80 -p 7443:443 \
  -v "$(pwd)/certs:/etc/nginx/certs:ro" \
  -v "$(pwd)/data:/var/lib/bod" \
  bod-workspace:local
```

`docker compose up` already passes those two variables. A raw `docker run` needs them in the shell. Do not put the password on the command line if it would land in shell history; export the hash instead.

| Area | Route | What it does |
| --- | --- | --- |
| Overview | `/` | Workspace home + recent site BoDs |
| Templates | `/templates` | Browse / select / add BoD templates (seeded from `docs/bod-template`) |
| Site BoDs | `/sites`, `/sites/new`, `/sites/import` | Requirements (site, platform, capacity, SLA, brief), engineering checks, and revision (draft / issued / approved). Stored on the server under `./data/site-bods` |
| Packages | `/sites/:id/facility`, `/network`, `/deployment`, `/procurement` | Facility, network, deployment, and procurement packages generated from the saved site. Each page can download Markdown. Word `.docx` files are not converted |
| Distribution report | `/sites/:id/distribution` | One full-data report of the saved site record, for distribution. Empty fields are omitted. Download the print-ready page or print it to PDF. Offered only after the site BoD is saved. Word `.docx` files are not converted |
| Google Drive | Saved site, site list, and the distribution report | **Save to Google Drive** asks the person who clicks to sign in with Google, then saves the Word BoD and the distribution report PDF to that account |
| BoD document | Saved site only (`/sites/:id`, the site list, and the distribution report) | Downloads a Word `.docx` in the YVR enhanced outline. Fills mapped create-form and Rack Types slots. Template prose stays. Not offered on `/sites/new`. The distribution report stays |
| Standards | `/standards/...` | Network Plane Naming, SU Baseline by GPU Family, Data Center Cooling, Power, Equipment catalog, Workflow |
| Rack types | `/rack-types` | Rack-type summary matrix per site (foundation §3) |

The equipment catalog is `./data/equipment-catalog.json` (same host directory as the site BoDs), so a container recreate keeps it. Approval records a name and a time and is refused while validation failures remain. Opening the app requires the shared login above.

## Repo layout

```text
README.md                 # this file
docker-compose.yml        # HTTPS nginx container for the BoD app
certs/                    # Mounted TLS material (generate locally; not committed)
scripts/generate-lan-certs.sh
app/                      # BoD workspace web app (Vite + React + TypeScript)
docs/bod-template/        # fill-in-the-blank template set (00–06 + README)
docs/project-context.md   # project purpose and conventions
docs/media/               # workflow diagram
docs/*.docx               # reference sources (YVR1 example, CPU Node 2.0, rack matrix)
```

## Reference materials

- [`docs/project-context.md`](docs/project-context.md) — purpose, workflow, conventions
- [`docs/BoD_HGX_B300_YVR1_Enhanced.docx`](docs/BoD_HGX_B300_YVR1_Enhanced.docx) — structure/depth example (YVR1 HGX B300); not a blank template
- [`docs/CPU_Node_2.0_BoD_Module_template.docx`](docs/CPU_Node_2.0_BoD_Module_template.docx) — source for the CPU module
- [`docs/RACK_TYPE_BoD.docx`](docs/RACK_TYPE_BoD.docx) — rack type summary matrix structure (Foundation §3)

Templates are **vendor-neutral**. OEM names belong only in filled site instances.
