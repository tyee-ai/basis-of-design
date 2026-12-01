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

A Vite + React + TypeScript UI under [`app/`](app/) for managing BoD work locally (localStorage persistence; models ready for a future API).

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

Open **`https://192.168.1.227:7443/`**. HTTP on host `:8080` (or `BOD_HTTP_PORT`, e.g. `8088`) only **redirects** to HTTPS — use the **HTTPS** URL to judge the UI. Details: [`certs/README.md`](certs/README.md), [`.env.example`](.env.example).

Sidebar footer shows the **build date**. **Reachability** (nav) lists browser sessions and source IPs for LAN debugging (`/api/reachability`).

#### Force clean rebuild (after `git pull`)

`docker compose up --build` often **reuses cached layers** and can leave an old container serving a pre-PR image. After pulling new UI (e.g. PR #4 import + Data Center Cooling), force a no-cache rebuild:

```bash
git fetch origin main && git checkout main && git pull --ff-only origin main
git log -1 --oneline   # expect Merge pull request #4 … (or later)
# confirm sources: ls app/src/pages/ImportSiteBod.tsx

chmod +x scripts/docker-rebuild.sh
./scripts/docker-rebuild.sh
# equivalent:
#   export BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
#   docker compose build --no-cache --pull
#   docker compose up -d --force-recreate --remove-orphans
```

**Verify:** footer Build date ≈ `BUILD_TIME`; Reachability `buildTime` matches; **Standards → Data Center Cooling**; **Site BoDs → Add existing** (`/sites/import`). No service worker in this app — if hard reload still shows old UI, the container image is stale (use the sequence above).

Equivalent without compose:

```bash
docker build -t bod-workspace:local ./app
docker run --rm -e BOD_HTTPS_PORT=7443 \
  -p 8080:80 -p 7443:443 \
  -v "$(pwd)/certs:/etc/nginx/certs:ro" \
  bod-workspace:local
```

| Area | Route | What it does |
| --- | --- | --- |
| Overview | `/` | Workspace home + recent site BoDs |
| Templates | `/templates` | Browse / select / add BoD templates (seeded from `docs/bod-template`) |
| Site BoDs | `/sites`, `/sites/new`, `/sites/import` | Create, edit, or **add existing** site BoDs (JSON / Markdown / Word import, or register + artifact) |
| Standards | `/standards/...` | Separate pages: Network Plane Naming, SU Baseline by GPU Family, Data Center Cooling, Power, Workflow |
| Rack types | `/rack-types` | Rack-type summary matrix per site (foundation §3) |

Auth, multi-user sync, and ARB automation are out of scope for v1 (stub labels only).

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
