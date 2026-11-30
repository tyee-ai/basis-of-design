# CPU Node 2.0 — Basis of Design Module

**Pluggable module for the foundational Basis of Design**

| | |
| --- | --- |
| **Parent foundation** | [00-foundation.md](./00-foundation.md) |
| **Related** | [01-network.md](./01-network.md), [02-storage.md](./02-storage.md) |
| **Site / project** | {{SITE_CODE}} / {{PROJECT_NAME}} |
| **Module status** | {{CHOICE: In scope \| Not in scope \| Draft}} |
| **Node tag** | CPU Node 2.0 |
| **Document status** | {{CHOICE: Draft for Integration \| Quote pending \| Issued for design}} |

Defines the design basis for the **CPU Node 2.0** compute tier — hardware configuration, rack density, power, networking, local storage, and management criteria specific to **CPU-centric** nodes.

GPU host CPUs that are part of an HGX / MGX / rack-scale GPU node are documented in [04-gpu-nodes.md](./04-gpu-nodes.md); this module is for CPU-centric racks/nodes only.

**Vendor-neutral BOM:** leave OEM / SKU names blank here. Put named platforms, NICs, and support SKUs only in the filled site instance (or cite the reference docx as an example, not as this site’s BOM).

**Plane names (canonical):** **Front-end (North-South)** · **East-West** · **Management** — match [01-network.md](./01-network.md). Do not use “back-end” as a plane label in BoD text; map any source “back-end / live migration” NIC role to **East-West**.

---

## 1. Purpose and scope

This module is intended to be inserted into the foundational Basis of Design and provides the hardware configuration, rack density, power, networking, and management criteria specific to the CPU nodes. The design supports general-purpose and virtualized workloads that require high core counts, large memory footprints, and dual high-speed network planes (Front-end and East-West), plus a dedicated Management plane.

| Item | This instance |
| --- | --- |
| Role / workloads | {{CPU_ROLE}} → *e.g. general-purpose, virtualized, k8s control, ETL, HPC support* |
| Cooling class | {{CHOICE: air | liquid | hybrid | RDHX}} → *align with foundation §2.3; CPU Node 2.0 baseline is typically air* |

---

## 2. Node specification (bill of materials summary)

Design basis quantity (planning): **{{CPU_NODE_COUNT}} nodes / {{CPU_RACK_COUNT}} racks**  
→ *e.g. sized for 32 nodes (2 racks); confirm against PO and SU max in §3.*

| Component | Specification (this instance) |
| --- | --- |
| Platform | {{CPU_PLATFORM}} → *OEM / ODM model, U height, generation* |
| Processor | {{CPU_PROCESSOR}} → *sockets × SKU class, cores/threads, base clock, cache, TDP, memory generation* |
| Memory | {{CPU_MEMORY}} → *DIMM count × capacity / rank / speed = total GB; NUMA notes* |
| Local storage | {{CPU_LOCAL_STORAGE}} → *data NVMe + boot media / controller; detail in §6* |
| Power supplies | {{CPU_PSU}} → *count, wattage, efficiency class, redundancy (e.g. 1+1), input voltage* |
| Front-end (North-South) NIC | {{CPU_FE_NS_NIC}} → *Ethernet only; ports × speed, form factor (OCP/PCIe), MSA* |
| East-West NIC(s) | {{CPU_EW_NICS}} → *high-BW inter-node / live migration on CPU nodes; ports × speed, form factor* |
| Management | {{CPU_BMC}} → *BMC / Redfish class and enterprise license tier (iDRAC / iLO / IPMI as examples only)* |
| Rails / chassis | {{CPU_RAILS_CHASSIS}} → *rail kit, bezel, airflow chassis option* |
| Support | {{CPU_SUPPORT}} → *entitlement length, response SLA, onsite vs depot* |

---

## 3. Rack density and physical layout

| Parameter | This instance |
| --- | --- |
| Rack type | {{CPU_RACK_TYPE}} → *e.g. OCP Open Rack V3 (ORv3) / EIA 19 in; OU or U count* |
| External dimensions | {{CPU_RACK_DIMS}} → *W × D × H mm; note heat-capture or rear-door / RDHX depth if used* |
| Usable height | {{CPU_USABLE_HEIGHT}} → *OU and/or RU usable; gear width constraints (ORV3 vs 19 in)* |
| Optional taller config | {{CPU_TALLER_CONFIG}} or N/A → *alternate OU/U and height if offered* |
| Density / SU layout | {{CPU_DENSITY}} → *flexible; constraint is splitting A/B switches between two racks; sprinkles of N servers/rack allowed; Gen2-class CPU SU max (e.g. 64 nodes) then new switch set* |
| CPU SU max (nodes) | {{CPU_SU_MAX_NODES}} → *e.g. 64; after which procure a new set of leafs* |
| Form factor | {{CPU_FORM}} → *e.g. 1U; each node occupies 1U* |
| Nodes per rack (planning) | {{CPU_NODES_PER_RACK}} |
| Ordering / PO quantity | {{CPU_PO_QTY}} → *current PO qty; design may be flexible beyond a fixed count* |

---

## 4. Power and cooling basis

Each node is equipped per the PSU row in §2. Actual sustained power draw is confirmed during commissioning and burn-in; use the values below for facility planning.

| Item | This instance |
| --- | --- |
| Nameplate / PSU capacity per node | {{CPU_PSU_W}} W (redundant) |
| CPU TDP | {{CPU_TDP_W}} W → *per socket or aggregate as stated in §2* |
| Design power envelope per node | {{CPU_NODE_ENVELOPE_W}} → *typical sustained band with headroom to PSU limit* |
| Per-rack IT load (planning) | {{CPU_RACK_KW}} kW → *nodes × envelope, plus redundancy* |
| Cooling | {{CPU_COOLING}} → *e.g. standard DC air cooling; high-performance fans; liquid / RDHX only if foundation §2.3 requires* |
| PDU / busway / diversity | {{CPU_PDU_BUSWAY}} or `[TBD]` → *confirm circuit sizes and diversity factor once measured profiles exist* |

**Open item (power):** Confirm exact rack PDU / busway circuit sizes and diversity factor with facilities once measured power profiles are available — track in §9.

---

## 5. Networking basis

Plane names match [01-network.md](./01-network.md): **Front-end (North-South)**, **East-West**, **Management**.

On CPU nodes, **East-West** carries high-bandwidth inter-node and live-migration traffic (GPU-to-GPU East-West detail lives in the network and GPU modules). Source materials that say “back-end / live migration” map to **East-West** here.

### 5.1 Front-end (North-South)

Always Ethernet. Access / primary data and service path.

| Item | This instance |
| --- | --- |
| NIC / ports | {{CPU_FE_NS_PORTS}} → *Ethernet ports × speed; align with §2 Front-end NIC* |
| Uplink target | {{CPU_FE_NS_UPLINK}} → *leaf SKU class, speed, breakout / cabling notes (vendor-neutral)* |
| Purpose | {{CPU_FE_NS_PURPOSE}} → *e.g. primary data / service access; fiber type* |

### 5.2 East-West

High-bandwidth inter-node and live migration on CPU nodes (not GPU collectives).

| Item | This instance |
| --- | --- |
| Connections per node | {{CPU_EW_PORTS}} → *count × ports × speed; align with §2 East-West NIC(s)* |
| Uplink target | {{CPU_EW_UPLINK}} → *leaf SKU class and speed (vendor-neutral)* |
| Purpose | {{CPU_EW_PURPOSE}} → *e.g. high-bandwidth inter-node traffic and live migration* |
| Technology | {{CHOICE: Ethernet/RoCEv2 | InfiniBand | Other}} → {{CPU_EW_TECH}} |

### 5.3 Management

BMC / iDRAC / IPMI / iLO (and equivalents) on a dedicated out-of-band plane.

| Item | This instance |
| --- | --- |
| BMC / OOB | {{CPU_MGMT_BMC}} → *BMC / Redfish over dedicated GbE (or site standard); iDRAC / iLO / IPMI as examples* |
| Plane | Dedicated **Management** plane (separate from Front-end and East-West) |
| Notes | {{CPU_MGMT_NOTES}} or `[TBD]` |

---

## 6. Storage configuration

Local (node-attached) storage only. Shared / cluster storage lives in [02-storage.md](./02-storage.md).

| Item | This instance |
| --- | --- |
| Boot | {{CPU_BOOT}} → *boot controller / media, capacity, RAID level* |
| Local data | {{CPU_DATA_NVME}} → *count × capacity, endurance class, form factor; HW RAID vs software/hypervisor* |
| Controller | {{CPU_STOR_CTRL}} → *controller class / RAID mode for NVMe or HBA path* |

---

## 7. Management and support

| Item | This instance |
| --- | --- |
| BMC / enterprise suite | {{CPU_MGMT_SUITE}} → *BMC class + OEM/ODM enterprise management license tier* |
| Connectivity / onboarding clients | {{CPU_MGMT_CLIENTS}} → *vendor remote-connect / secure-onboarding settings, or N/A* |
| Support entitlement | {{CPU_SUPPORT_ENTITLEMENT}} → *months, SLA (e.g. NBD onsite), coverage scope* |
| Install model | {{CHOICE: customer install | field deployment | hybrid}} → {{CPU_INSTALL}} |

---

## 8. Assumptions and dependencies

| ID | Assumption / dependency | Status |
| --- | --- | --- |
| CPU-AD-01 | {{CPU_RACK_TYPE}} racks available and compatible with {{CPU_FORM}} servers and specified rails | `[TBD]` |
| CPU-AD-02 | Front-end ({{CPU_FE_NS_UPLINK}}) and East-West ({{CPU_EW_UPLINK}}) switch infrastructure nominally provided by foundational network design; normalize ownership of nodes, switches, transceivers, fiber, breakout cassettes, and cable trays across iterations | `[TBD]` |
| CPU-AD-03 | Management network available for all BMC / OOB connections | `[TBD]` |
| CPU-AD-04 | Facility power and cooling can support the planned rack densities | `[TBD]` |
| CPU-AD-05 | Hypervisor / OS and local storage software config defined in software BoD (or ops runbook) — not locked solely in this hardware module | `[TBD]` |
| CPU-AD-06 | {{CPU_AD_06}} → *e.g. design-decision collaborators / peer-review path for this site* | `[TBD]` |

---

## 9. Open items

| ID | Item | Owner | Status |
| --- | --- | --- | --- |
| CPU-OI-01 | Finalize measured power profiles for PDU and cooling sizing | {{OWNER}} | `[TBD]` |
| CPU-OI-02 | Normalize switch, transceiver, and fiber ownership between CPU rack BUY orders and foundational network design | {{OWNER}} | `[TBD]` |
| CPU-OI-03 | Determine future scale point at which CPU (or storage) leafs warrant their own spine layers | {{OWNER}} | `[TBD]` |
| CPU-OI-04 | Confirm exact port mapping of Front-end and East-West adapters to fabric | {{OWNER}} | `[TBD]` |
| CPU-OI-05 | Validate rack U / OU allocation and cable management at planned nodes-per-rack | {{OWNER}} | `[TBD]` |
| CPU-OI-06 | Final BOM lock (CPU, memory, NVMe, NIC, PSU, rails) — OEM names belong in the site fill only | {{OWNER}} | `[TBD]` |
| CPU-OI-07 | {{CPU_OPEN_07}} | {{OWNER}} | `[TBD]` |

---

## 10. Integration points with foundational BoD

This module is designed to be inserted as a self-contained section. Cross-reference:

| Foundational topic | Pointer |
| --- | --- |
| Facility power / cooling | [00-foundation.md](./00-foundation.md) §2 |
| Rack standards / rack-type matrix | [00-foundation.md](./00-foundation.md) §3 |
| Network fabric (Front-end / East-West / Management) | [01-network.md](./01-network.md) |
| Shared storage | [02-storage.md](./02-storage.md) |
| GPU nodes (host CPUs inside HGX / MGX / NVL) | [04-gpu-nodes.md](./04-gpu-nodes.md) |
| Security / management architecture | {{CPU_SEC_MGMT_PTR}} → *foundation or ops BoD section* |

---

## 11. Acceptance hooks

| Test | Pass criteria | Owner | Status |
| --- | --- | --- | --- |
| Power / thermal soak | Within §4 design envelope and foundation bands | {{OWNER}} | `[TBD]` |
| Network attach | Front-end (North-South), East-West, and Management links + failover per §5 | {{OWNER}} | `[TBD]` |
| Local storage | Boot media and data NVMe present per §6 | {{OWNER}} | `[TBD]` |
| BMC / golden config | Management suite and BIOS/OS match documented config | {{OWNER}} | `[TBD]` |
