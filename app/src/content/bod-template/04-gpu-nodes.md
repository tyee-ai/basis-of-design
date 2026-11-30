# BoD Module — GPU Nodes

**Parent foundation:** [00-foundation.md](./00-foundation.md)  
**Related:** [01-network.md](./01-network.md), [02-storage.md](./02-storage.md)  
**Site / project:** {{SITE_CODE}} / {{PROJECT_NAME}}  
**Status:** {{CHOICE: In scope \| Not in scope \| Draft}}

---

## 1. Platform identity (GPU)

| Attribute | This instance |
| --- | --- |
| GPU family | {{GPU_FAMILY}} → *pick from SU baseline families in §1.1 / foundation §1.1* |
| GPU SKU | {{GPU_SKU}} → *e.g. B300* |
| GPU rail / form | {{CHOICE: Rack Server / HGX | Rack Scale (NVL72)}} → {{GPU_RAIL}} |
| GPUs per node | {{GPUS_PER_NODE}} → *HGX typical 8; NVL72 domain is rack-scale* |
| Form factor | {{CHOICE: SXM / NVLink board | PCIe | NVL72 rack-scale | other}} → {{GPU_FORM}} |
| HBM per GPU / per node | {{HBM_PER_GPU}} / {{HBM_PER_NODE}} |
| Scale-up interconnect | {{SCALEUP_INTERCONNECT}} → *e.g. NVLink 5; domain stops at node (HGX) or within NVL72 rack domain* |
| Scale-up bandwidth band | {{SCALEUP_BW}} → *e.g. TB/s per GPU* |
| Host CPUs (in GPU node) | {{GPU_HOST_CPU}} → *sockets / class; integrator BOM* |
| Host memory (min) | {{GPU_HOST_MEMORY}} → *e.g. minimum evenly populated* |
| Local NVMe | {{GPU_NVME}} → *boot + scratch* |
| East-West NICs | {{GPU_EW_NICS}} → *GPU-to-GPU; count × speed + DPU if any; IB or Ethernet/RoCEv2* |
| Front-end (North-South) NICs | {{GPU_FE_NS_NICS}} → *Ethernet access; count × speed* |
| Management / BMC | {{GPU_BMC}} → *BMC / Redfish; iDRAC / iLO / IPMI as examples* |
| Platform certification target | {{PLATFORM_CERT}} → *e.g. NVIDIA-Certified* |

### 1.1 Scalable Unit (SU) — this instance

Defaults come from the canonical baselines below (and foundation §1.1). Do not invent a different SU size unless foundation records an explicit override.

| Item | This instance |
| --- | --- |
| Rail | {{GPU_RAIL}} |
| Family | {{GPU_FAMILY}} |
| Baseline nodes per SU (HGX) | {{SU_NODES}} or N/A → *32 (H100/H200/B200) or 72 (B300)* |
| Baseline racks per SU (NVL72) | {{SU_RACKS}} or N/A → *16 (GB300) or 14 (Vera Rubin)* |
| Baseline GPUs per SU | {{SU_GPUS}} → *256 / 576 / 1152 / 1008 per family table* |
| SU count (this build) | {{SU_COUNT}} |
| Total nodes or racks (planning) | {{NODE_COUNT}} nodes or {{RACK_COUNT}} racks |
| Total GPUs (planning) | {{GPU_COUNT}} → *{{SU_COUNT}} × baseline GPUs/SU* |

### 1.2 SU baselines (canonical reference)

#### Rack Server / HGX

| Family | Nodes per SU | GPUs per SU |
| --- | --- | --- |
| H100, H200, B200 | 32 | 256 |
| B300 | 72 | 576 |

#### Rack Scale (NVL72)

| Family | Racks per SU | GPUs per SU |
| --- | --- | --- |
| GB300 | 16 | 1152 |
| Vera Rubin | 14 | 1008 |

---

## 2. Thermal and electrical bands

| Item | Liquid bin (if used) | Air bin (if used) |
| --- | --- | --- |
| Applies? | {{Y/N}} | {{Y/N}} |
| Per-GPU power band | {{GPU_W_LIQUID}} W | {{GPU_W_AIR}} W |
| Per-node thermal | {{NODE_KW_LIQUID}} kW | {{NODE_KW_AIR}} kW |
| Per-node EDP | {{NODE_KVA_LIQUID}} kVA | {{NODE_KVA_AIR}} kVA |
| Node U height | {{NODE_U_LIQUID}} U | {{NODE_U_AIR}} U |
| Nodes / GPUs per rack | {{NODES_RACK_LIQUID}} / {{GPUS_RACK_LIQUID}} | {{NODES_RACK_AIR}} / {{GPUS_RACK_AIR}} |
| Rack thermal planning | {{RACK_KW_LIQUID}} kW | {{RACK_KW_AIR}} kW |

**Cooling mode for this build:** {{CHOICE: liquid | air | hybrid | RDHX}}  
→ *RDHX vendor (when RDHX): Motivair (current project convention); CDU vendors by topology — in-rack Dell / Super Micro, end-of-row Vertiv — must match foundation §2.3*  

**Hybrid liquid-to-air %:** {{LIQUID_TO_AIR_PCT}} % liquid (or N/A) — must match foundation §2.3  
**Coolant / CDU:** {{COOLANT}} / {{CDU_TOPOLOGY}} — must match foundation  

→ *Size thermal to TDP, electrical to EDP; no silent diversity unless foundation explicitly allows.*

---

## 3. Mechanical

| Item | This instance |
| --- | --- |
| Rack type | {{GPU_RACK_STD}} → *U count, width × depth mm, OCP/EIA* |
| Node mass | {{NODE_MASS_KG}} kg |
| Populated wet rack mass | {{WET_RACK_KG}} kg or `[TBD]` |
| Governing payload / floor | {{FLOOR_PAYLOAD}} or `[TBD]` |
| Quick disconnects (DLC) | {{QDS}} → *e.g. UQD or equivalent* or N/A |
| Rear hose clearance | {{DLC_REAR_CLEARANCE_MM}} mm or N/A |

---

## 4. Rack type — GPU dense

| Parameter | This instance |
| --- | --- |
| Quantity (SUs / nodes or racks / GPUs) | {{SU_COUNT}} SUs / {{NODE_COUNT}} nodes or {{RACK_COUNT}} racks / {{GPU_COUNT}} GPUs → *from §1.1 baseline* |
| TDP kW planning | {{GPU_TDP_KW}} |
| Derated kW | {{GPU_DERATED_KW}} |
| EDP kVA | {{GPU_EDP_KVA}} |
| Liquid kW | {{GPU_LIQUID_KW}} or N/A |
| East-West (GPU-to-GPU) | {{GPU_EW}} |
| Front-end (North-South) uplink | {{GPU_FE_NS}} |
| Feed redundancy | {{GPU_FEED}} → *typical 2N at rack PDU* |
| Node PSU redundancy | {{NODE_PSU_REDUNDANCY}} → *e.g. N+N or 5+5 / 6+6* |
| Voltage | {{GPU_VOLTAGE}} |
| Planning load % | {{GPU_RACK_LOAD_PCT}} % |

Rack pitch, wet weight, floor loading, whips, TCS connections, and flow: confirm at quote — track in foundation open items.

---

## 5. Compute / software standards

| Component | Baseline / standard | This instance | Owner |
| --- | --- | --- | --- |
| GPU firmware / VBIOS | Vendor published for {{GPU_SKU}} | {{GPU_FW}} or `[TBD]` | Integrator + {{PREPARED_BY}} |
| Host OS / CUDA / driver | {{GPU_SW_STACK}} | Version lock: {{GPU_SW_VERSION}} | Internal |
| BIOS / UEFI | Power, memory, PCIe per vendor RA | {{GPU_BIOS}} | Integrator |
| Precision / workload | {{GPU_PRECISION}} → *e.g. FP8/FP4 primary; BF16 supported* | Workload-dependent | Internal |
| Cluster orchestration | {{GPU_ORCH}} | | Internal |

---

## 6. Cooling / power interface (GPU racks)

Align with foundation; repeat only what the GPU rack owns.

| Item | Spec | Value | Status |
| --- | --- | --- | --- |
| Coolant | {{COOLANT}} | Inlet {{COOLANT_INLET_C}} °C · return ≤ {{COOLANT_RETURN_MAX_C}} °C · {{FILTER_UM}} µm | `[TBD]` / Confirmed |
| CDU | {{CDU_TOPOLOGY}} {{CDU_REDUNDANCY}} | {{LIQUID_KW_PER_RACK}} kW planning liquid | `[TBD]` |
| PDU / power shelves | {{GPU_VOLTAGE}}; monitoring capable | {{PDU_AMPS}} A class or `[TBD]` | `[TBD]` |
| Redundancy | 2N at rack PDU; node PSU as above | As stated | |

---

## 7. Open items (GPU)

| ID | Item | Owner | Status |
| --- | --- | --- | --- |
| GPU-OI-01 | Integrator BOM (node, shelf, CDU option) | {{OWNER}} | `[TBD]` |
| GPU-OI-02 | Liquid vs air bin lock and rack density | {{OWNER}} | `[TBD]` |
| GPU-OI-03 | Wet weight / floor / freight path | {{OWNER}} | `[TBD]` |
| GPU-OI-04 | Certification evidence | {{OWNER}} | `[TBD]` |
| GPU-OI-05 | {{GPU_OPEN_05}} | {{OWNER}} | `[TBD]` |

---

## 8. Acceptance hooks

| Test | Pass criteria | Owner | Status |
| --- | --- | --- | --- |
| Power / thermal burn-in | Within TDP/EDP and coolant bands | {{OWNER}} | `[TBD]` |
| Scale-up fabric health | NVLink (or equiv.) domain OK | {{OWNER}} | `[TBD]` |
| East-West collectives sample | {{GPU_ACCEPT_NCCL}} | {{OWNER}} | `[TBD]` |
| Front-end (North-South) attach | Ethernet access links per design | {{OWNER}} | `[TBD]` |
| Management / BMC reachability | OOB endpoints reachable on Management plane | {{OWNER}} | `[TBD]` |
| Failure injection | Node/NIC/PSU as per plan | {{OWNER}} | `[TBD]` |

---

## Appendix — Bookend numbers

Treat any OEM marketing or prior-site figures as **planning bookends** until the integrator quote lands. Do not copy site-specific quantities from other BoDs into this file without re-validation.
