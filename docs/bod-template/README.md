# Basis of Design — Template Set

Reusable fill-in-the-blank BoD for greenfield or upgrade projects. Copy this folder (or individual files) per site/cluster; replace every `{{PLACEHOLDER}}` and resolve each `[TBD]`.

**Do not treat pre-filled guidance notes as site facts.** Guidance in *italics* or after `→` is instruction only.

## How to use

1. Copy `docs/bod-template/` to a site folder (e.g. `docs/bod-{{SITE_CODE}}/`).
2. Fill **input modules** that apply (GPU, CPU, Storage, network planes, Edge, Control Plane), then roll up into **00-foundation.md** — power, cooling (liquid / air / hybrid / **RDHX**), coolant, CDU (vendors by topology: in-rack Dell / Super Micro, end-of-row Vertiv; RDHX → Motivair), GPU family, SU baseline, and the **rack type summary matrix** (§3).
3. Mark unused modules `Status: Not in scope` rather than deleting them.
4. Keep open items in the foundation § Open items until the integrator quote lands.
5. After Foundation is ready: **ARB** review, then distribute to **BoM**, **DCO**, **NViS**, and **Internal**.

## BoD workflow

Project flow (diagram: [`../media/bod-module-flow.png`](../media/bod-module-flow.png)):

**Inputs** → **Foundation BoD** → **ARB** → **BoM / DCO / NViS / Internal**

| Workflow input | Template file |
| --- | --- |
| GPU Compute | [04-gpu-nodes.md](./04-gpu-nodes.md) |
| CPU Compute | [03-cpu-nodes.md](./03-cpu-nodes.md) |
| Storage | [02-storage.md](./02-storage.md) |
| N-S Network | [01-network.md](./01-network.md) § Front-end (North-South) |
| E-W Network | [01-network.md](./01-network.md) § East-West |
| Management Network | [01-network.md](./01-network.md) § Management |
| Edge Network | [05-edge-network.md](./05-edge-network.md) *(stub)* |
| Control Plane | [06-control-plane.md](./06-control-plane.md) *(stub)* |

## Document map

| File | Layer | Covers |
| --- | --- | --- |
| [00-foundation.md](./00-foundation.md) | Foundation | Site identity, power budget, cooling / coolant / CDU, GPU family, SU baselines, **rack type summary matrix**, facility interfaces, open items |
| [01-network.md](./01-network.md) | Module | Front-end (North-South), East-West, Management |
| [02-storage.md](./02-storage.md) | Module | Storage architecture and data paths |
| [03-cpu-nodes.md](./03-cpu-nodes.md) | Module | CPU Node 2.0 compute nodes and racks (source: CPU Node 2.0 BoD Module template) |
| [04-gpu-nodes.md](./04-gpu-nodes.md) | Module | GPU compute nodes and racks; SU sizing from canonical baselines |
| [05-edge-network.md](./05-edge-network.md) | Module (stub) | Edge Network — workflow input; depth TBD |
| [06-control-plane.md](./06-control-plane.md) | Module (stub) | Control Plane (SDN / fabric controller) — workflow input; depth TBD |

## Scalable Unit (SU) baselines (canonical)

Fill GPU / foundation SU fields from these defaults — do not invent site-specific SU sizes unless foundation records an override.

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

Authoritative copies also live in [00-foundation.md](./00-foundation.md) §1.1 and [04-gpu-nodes.md](./04-gpu-nodes.md) §1.2.

## Rack type summary matrix (required BoD output)

Every site BoD includes the **Rack Type Summary Matrix** in [00-foundation.md](./00-foundation.md) §3 (structure from `docs/RACK_TYPE_BoD.docx`):

| Columns | GPU (family) · East-West · Front-end (North-South) · Storage · CPU · Edge · Controller · Management · Total |
| Rows (summary) | Quantities (incl. phases) · nameplate / operational peak kW & kVA · PF · liquid/air load · supply air & ASHRAE · airflow · TCS flow · H×W×D · wet weight · voltage · whips · feed topology |
| Optional §3.1 | Switch airflow planning by inlet-to-exhaust rise |

Fill with site numbers; do not copy example site totals from the source docx into a blank template.

## Network plane names (canonical)

| Primary label | Role |
| --- | --- |
| **Front-end (North-South)** | Ethernet access to GPU, compute, and storage nodes |
| **East-West** | GPU-to-GPU; InfiniBand or Ethernet with RoCEv2 |
| **Management** | BMC / iDRAC / IPMI / iLO (examples) and network-device management ports |

Use these labels in every module. Detail and QoS live in [01-network.md](./01-network.md).

## Placeholder conventions

| Form | Meaning |
| --- | --- |
| `{{NAME}}` | Required fill-in (string, number, or choice) |
| `[TBD]` | Known gap; track until quote / survey |
| `{{CHOICE: a \| b \| c}}` | Pick one of the listed options |
| Guidance after `→` | How to fill; delete when filled |

## Reference

- Foundation / GPU depth patterned on the YVR1 HGX B300 example (`docs/BoD_HGX_B300_YVR1_Enhanced.docx`). This template is **generalized** — it is not a Vancouver site document.
- CPU module (`03-cpu-nodes.md`) patterned on the official **CPU Node 2.0 BoD Module** template (`docs/CPU_Node_2.0_BoD_Module_template.docx`).
- Rack type summary matrix patterned on `docs/RACK_TYPE_BoD.docx` (vendor-neutral fill-in; plane column names aligned to Front-end / East-West / Management).
- Workflow diagram: `docs/media/bod-module-flow.png` (modules → Foundation → ARB → BoM / DCO / NViS / Internal).
