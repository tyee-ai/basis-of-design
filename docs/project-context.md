# Basis of Design — Project Context

Last updated: 2026-11-29 (America/Los_Angeles)

## Purpose

Basis of Design (BoD) documents detail a data center or cluster design. Scope covers:

- New / greenfield data centers or clusters
- Upgrades to an existing network, cluster, or data center

## BoD workflow (project)

Canonical flow (not a filled site instance). Diagram: [`docs/media/bod-module-flow.png`](media/bod-module-flow.png).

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

| Stage | What |
| --- | --- |
| **Inputs (modules)** | GPU Compute, CPU Compute, Storage, N-S Network (= Front-end / North-South), E-W Network (= East-West), Edge Network, Management Network, Control Plane (e.g. netris-class SDN — name only in site fills) |
| **Foundation BoD** | Site-wide roll-up (power, cooling, SU, rack-type matrix, interfaces) |
| **ARB** | Architecture Review Board gate before distribution |
| **Distribute to** | BoM, DCO, NViS, Internal |

## Document set

A BoD is typically a **foundation** document plus **modules**:

| Layer | Coverage | Template |
| --- | --- | --- |
| Foundation | Site-wide design basis | `00-foundation.md` |
| Network | Front-end (North-South), East-West, Management | `01-network.md` |
| Storage | Storage architecture | `02-storage.md` |
| CPU nodes | CPU compute | `03-cpu-nodes.md` |
| GPU nodes | GPU compute | `04-gpu-nodes.md` |
| Edge Network | Edge tier (stub) | `05-edge-network.md` |
| Control Plane | Network control plane / SDN (stub) | `06-control-plane.md` |

## Foundation document contents

The foundation BoD covers at least:

- **Power budget** for the data center
- **Cooling** — liquid, air, hybrid, or **RDHX** (identify liquid-to-air % when hybrid; RDHX vendor = Motivair currently)
- **Coolant** — e.g. PG25
- **CDU** — in-rack (Dell / Super Micro), end-of-row (Vertiv), or perimeter
- **GPU family**
- **Scalable Unit (SU) baselines** by rail — Rack Server / HGX and Rack Scale (NVL72); see template §1.1
- **Rack type summary matrix** — hall-level roll-up by rack role (GPU, East-West, Front-end, Storage, CPU, Edge, Controller, Management); see template §3 / `RACK_TYPE_BoD.docx`

## Scalable Unit (SU) baselines (canonical)

| Rail | Family | Per SU |
| --- | --- | --- |
| Rack Server / HGX | H100, H200, B200 | 32 nodes / 256 GPUs |
| Rack Server / HGX | B300 | 72 nodes / 576 GPUs |
| Rack Scale (NVL72) | GB300 | 16 racks / 1152 GPUs |
| Rack Scale (NVL72) | Vera Rubin | 14 racks / 1008 GPUs |

Encoded in [`bod-template/00-foundation.md`](bod-template/00-foundation.md) and [`bod-template/04-gpu-nodes.md`](bod-template/04-gpu-nodes.md).

## Canonical template

- [BoD template set](bod-template/README.md) — fill-in-the-blank foundation + modules (`00-foundation` through `06-control-plane`)

## Reference

- [BoD_HGX_B300_YVR1_Enhanced.docx](BoD_HGX_B300_YVR1_Enhanced.docx) — Vancouver (YVR1) upcoming DC build, HGX B300 (foundation / GPU depth)
- [CPU_Node_2.0_BoD_Module_template.docx](CPU_Node_2.0_BoD_Module_template.docx) — canonical source for the CPU Node 2.0 module (`bod-template/03-cpu-nodes.md`)
- [RACK_TYPE_BoD.docx](RACK_TYPE_BoD.docx) — rack type summary matrix structure (foundation §3); required BoD output
- [bod-module-flow.png](media/bod-module-flow.png) — Project BoD workflow diagram (modules → Foundation → ARB → distribute)
