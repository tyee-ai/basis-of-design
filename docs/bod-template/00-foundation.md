# Platform Basis of Design — Foundation

**Primary platform:** {{PRIMARY_PLATFORM}}  
→ *e.g. NVIDIA HGX B300 8-GPU (SXM / NVLink 5)*  
**Cooling class:** {{CHOICE: liquid | air | hybrid | RDHX}}  
**East-West fabric (summary):** {{EW_SUMMARY}}  
→ *GPU-to-GPU; IB or Ethernet/RoCEv2 — detail in 01-network.md*  
**Front-end (North-South) (summary):** {{FE_NS_SUMMARY}}  
→ *Ethernet access to nodes — detail in 01-network.md*

---

## Document control

| Field | This instance |
| --- | --- |
| Customer / operator | {{CUSTOMER}} |
| Site / hall / suite | {{SITE_CODE}} / {{HALL_OR_SUITE}} |
| Project | {{PROJECT_NAME}} |
| Location | {{CITY_REGION_COUNTRY}} |
| Primary platform | {{PRIMARY_PLATFORM}} |
| GPU family | {{GPU_FAMILY}} |
| Integrator / OEM build | {{INTEGRATOR}} or `[TBD]` |
| Prepared by | {{PREPARED_BY}} |
| Issued to | {{ISSUED_TO}} |
| Revision / date | {{REVISION}} / {{ISSUE_DATE}} |
| Status | {{CHOICE: Planning template \| Quote pending \| Issued for design \| Issued for construction}} |

**Related modules**

- Network (Front-end / East-West / Management) → [01-network.md](./01-network.md)
- Storage → [02-storage.md](./02-storage.md)
- CPU nodes → [03-cpu-nodes.md](./03-cpu-nodes.md)
- GPU nodes → [04-gpu-nodes.md](./04-gpu-nodes.md)
- Edge Network → [05-edge-network.md](./05-edge-network.md) *(stub)*
- Control Plane → [06-control-plane.md](./06-control-plane.md) *(stub)*

---

## 1. Platform identity

| Attribute | This instance |
| --- | --- |
| Platform class | {{PLATFORM_CLASS}} → *e.g. 8-GPU HGX node; NVLink domain stops at the node* |
| GPU family | {{GPU_FAMILY}} → *e.g. Blackwell Ultra B300* |
| GPUs per node | {{GPUS_PER_NODE}} × {{GPU_SKU}} |
| HBM per GPU / per node | {{HBM_PER_GPU}} / {{HBM_PER_NODE}} |
| Host CPUs | {{HOST_CPU_CLASS}} → *e.g. 2 × Xeon 6 / EPYC 9005 class* |
| In-rack scale-up | {{SCALEUP_INTERCONNECT}} → *e.g. NVLink 5, bandwidth band; domain stops at node* |
| East-West NICs (typical) | {{EW_NICS}} → *GPU-to-GPU; count × speed; IB or Ethernet/RoCEv2* |
| Front-end (North-South) NICs | {{FE_NS_NICS}} → *Ethernet access; count × speed* |
| Thermal band (per node) | {{NODE_THERMAL_KW}} kW → *plate / derated if known* |
| Electrical band (per node) | {{NODE_EDP_KVA}} kVA → *size to EDP; no silent diversity* |
| Cooling | {{CHOICE: liquid | air | hybrid | RDHX}} — see §2.3 |
| Mechanical envelope | {{NODE_U_HEIGHT}} U · rack {{RACK_U}} U · depth {{RACK_DEPTH_MM}} mm · node mass {{NODE_MASS_KG}} kg |
| GPU rail / form | {{CHOICE: Rack Server / HGX | Rack Scale (NVL72)}} → {{GPU_RAIL}} |
| SU baseline (from §1.1) | {{SU_BASELINE}} → *nodes or racks + GPUs per SU for selected family* |
| SU count (this build) | {{SU_COUNT}} → *planning quantity; not a site invent of the baseline* |

### 1.1 Scalable Unit (SU) baselines (canonical)

Design baselines by GPU family and rail. Use these as fill-in defaults when sizing POD / SU boundaries; do **not** invent alternate SU sizes in a site copy unless the foundation explicitly overrides and records why.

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

→ *Detail and this-instance fill live in [04-gpu-nodes.md](./04-gpu-nodes.md). Network POD / SU boundary: [01-network.md](./01-network.md).*

---

## 2. Facility design basis (hall)

### 2.1 Demarcation

| Item | Requirement (this instance) |
| --- | --- |
| Electrical demarc | {{ELEC_DEMARC}} → *typical: load-side PDU output; who owns shop drawings / pairing / coordination study* |
| Mechanical demarc | {{MECH_DEMARC}} → *typical: isolation valves on facility water; who owns valve-to-manifold / CDU plumbing* |
| Network demarc | {{NET_DEMARC}} → *typical: meet-me / carrier handoff vs leaf uplink; detail in 01-network.md* |

### 2.2 Structural and freight

| Item | This instance |
| --- | --- |
| Governing floor load | {{FLOOR_LOAD}} or `[TBD]` → *raise-floor / slab check once wet rack weight quoted* |
| Governing crate / wet weight | {{WET_RACK_KG}} kg or `[TBD]` |
| Seismic / freight path | {{FREIGHT_PATH_NOTES}} → *dock, elevator, turning radius vs integrator crate* |

### 2.3 Cooling, coolant, and CDU

**Project cooling conventions (locked):** modes include liquid, air, hybrid, and **RDHX**. Current RDHX vendor = **Motivair**. CDU topology vendors: **in-rack** → Dell or Super Micro; **end-of-row** → Vertiv. Name the selected OEM only in this site instance (not in blank template copies of other modules).

| Item | This instance |
| --- | --- |
| Cooling mode | {{CHOICE: liquid | air | hybrid | RDHX}} |
| RDHX vendor (when RDHX) | {{RDHX_VENDOR}} → *canonical current: Motivair; else N/A* |
| Liquid-to-air split (hybrid only) | {{LIQUID_TO_AIR_PCT}} % liquid / {{AIR_PCT}} % air → *required when hybrid; else N/A* |
| Coolant | {{COOLANT}} → *e.g. PG25* |
| Coolant inlet / return band | {{COOLANT_INLET_C}} °C inlet · return ≤ {{COOLANT_RETURN_MAX_C}} °C |
| Filtration | {{FILTER_UM}} µm or N/A (air-only) |
| CDU topology | {{CHOICE: in-rack | end-of-row | perimeter | none (air-only)}} |
| CDU vendor (this instance) | {{CDU_VENDOR}} → *in-rack: Dell or Super Micro; end-of-row: Vertiv; else N/A* |
| CDU redundancy | {{CDU_REDUNDANCY}} → *e.g. N+1* |
| Planning liquid kW / rack | {{LIQUID_KW_PER_RACK}} kW or N/A |
| Planning flow | {{FLOW_LPM}} L/min at design inlet or `[TBD]` → *confirm vs CDU curve* |
| Air path (residual / air racks) | {{AIR_PATH_NOTES}} → *CRAC/CRAH, aisle strategy, inlet window; RDHX rear-door notes if used* |

### 2.4 Electrical / power budget (DC)

| Item | This instance |
| --- | --- |
| Site / hall power budget | {{SITE_POWER_MW}} MW (or {{SITE_POWER_KW}} kW) |
| IT load allocation (this build) | {{IT_LOAD_KW}} kW |
| Voltage class at rack | {{RACK_VOLTAGE}} → *e.g. 415 VAC 3-phase* |
| Planning thermal vs electrical | Thermal sized to TDP; electrical sized to EDP — **no silent diversity** |
| Planning rack power (dense GPU, if used) | {{GPU_RACK_KW}} kW / {{GPU_RACK_KVA}} kVA / {{GPU_RACK_LOAD_PCT}} % planning |
| UPS / distribution topology | {{UPS_TOPOLOGY}} → *e.g. 2N at rack PDU* |
| Diversity / derate rules | {{DIVERSITY_RULES}} → *state explicitly if any derate is allowed* |

### 2.5 Air and layout

| Item | This instance |
| --- | --- |
| Aisle strategy | {{CHOICE: hot aisle | cold aisle | containment other}} |
| Plant redundancy (air) | {{AIR_PLANT_REDUNDANCY}} → *e.g. N+1* |
| Residual air kW on liquid racks | {{RESIDUAL_AIR_KW}} kW or N/A |
| Rack pitch | {{RACK_PITCH_MM}} mm |
| Aisle clearances | {{AISLE_CLEARANCE}} → *e.g. front/rear ft or mm* |
| Rear clearance for DLC hoses | {{DLC_REAR_CLEARANCE_MM}} mm or N/A |

---

## 3. Rack type summary matrix

**Required BoD output.** Structure from `docs/RACK_TYPE_BoD.docx`. Fill every column that applies; mark unused types N/A. Module docs (GPU / CPU / network / storage) own node-level detail; this matrix is the hall-level rack roll-up.

**Column vocabulary:** GPU dense · **East-West** · **Front-end (North-South)** · Storage · CPU · Edge · Controller · **Management** · Total  
→ *Plane names match [01-network.md](./01-network.md). “Edge” / “Controller” are optional facility roles; omit if N/A.*

| Parameter | GPU ({{GPU_FAMILY}}) | East-West | Front-end (North-South) | Storage | CPU | Edge | Controller | Management | Total |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Quantity (racks) | {{RT_GPU_QTY}} | {{RT_EW_QTY}} | {{RT_FE_QTY}} | {{RT_STOR_QTY}} | {{RT_CPU_QTY}} | {{RT_EDGE_QTY}} | {{RT_CTRL_QTY}} | {{RT_MGMT_QTY}} | {{RT_TOTAL_QTY}} |
| Phase 1 quantity | {{RT_GPU_P1}} | {{RT_EW_P1}} | {{RT_FE_P1}} | {{RT_STOR_P1}} | {{RT_CPU_P1}} | {{RT_EDGE_P1}} | {{RT_CTRL_P1}} | {{RT_MGMT_P1}} | {{RT_TOTAL_P1}} |
| Phase 2 quantity | {{RT_GPU_P2}} | {{RT_EW_P2}} | {{RT_FE_P2}} | {{RT_STOR_P2}} | {{RT_CPU_P2}} | {{RT_EDGE_P2}} | {{RT_CTRL_P2}} | {{RT_MGMT_P2}} | {{RT_TOTAL_P2}} |
| Phase 3 quantity | {{RT_GPU_P3}} | {{RT_EW_P3}} | {{RT_FE_P3}} | {{RT_STOR_P3}} | {{RT_CPU_P3}} | {{RT_EDGE_P3}} | {{RT_CTRL_P3}} | {{RT_MGMT_P3}} | {{RT_TOTAL_P3}} |
| Nameplate peak power (kW) | {{RT_GPU_NP_KW}} | {{RT_EW_NP_KW}} | {{RT_FE_NP_KW}} | {{RT_STOR_NP_KW}} | {{RT_CPU_NP_KW}} | {{RT_EDGE_NP_KW}} | {{RT_CTRL_NP_KW}} | {{RT_MGMT_NP_KW}} | {{RT_TOTAL_NP_KW}} |
| Nameplate peak power (kVA) | {{RT_GPU_NP_KVA}} | {{RT_EW_NP_KVA}} | {{RT_FE_NP_KVA}} | {{RT_STOR_NP_KVA}} | {{RT_CPU_NP_KVA}} | {{RT_EDGE_NP_KVA}} | {{RT_CTRL_NP_KVA}} | {{RT_MGMT_NP_KVA}} | {{RT_TOTAL_NP_KVA}} |
| Operational peak power (kW) | {{RT_GPU_OP_KW}} | {{RT_EW_OP_KW}} | {{RT_FE_OP_KW}} | {{RT_STOR_OP_KW}} | {{RT_CPU_OP_KW}} | {{RT_EDGE_OP_KW}} | {{RT_CTRL_OP_KW}} | {{RT_MGMT_OP_KW}} | {{RT_TOTAL_OP_KW}} |
| Operational peak basis | {{RT_OP_BASIS}} → *e.g. % of nameplate; state explicitly* | | | | | | | | |
| Power factor | {{RT_GPU_PF}} | {{RT_EW_PF}} | {{RT_FE_PF}} | {{RT_STOR_PF}} | {{RT_CPU_PF}} | {{RT_EDGE_PF}} | {{RT_CTRL_PF}} | {{RT_MGMT_PF}} | — |
| Liquid load (kW) | {{RT_GPU_LIQ_KW}} | {{RT_EW_LIQ_KW}} | {{RT_FE_LIQ_KW}} | {{RT_STOR_LIQ_KW}} | {{RT_CPU_LIQ_KW}} | {{RT_EDGE_LIQ_KW}} | {{RT_CTRL_LIQ_KW}} | {{RT_MGMT_LIQ_KW}} | {{RT_TOTAL_LIQ_KW}} |
| Air load (kW) | {{RT_GPU_AIR_KW}} | {{RT_EW_AIR_KW}} | {{RT_FE_AIR_KW}} | {{RT_STOR_AIR_KW}} | {{RT_CPU_AIR_KW}} | {{RT_EDGE_AIR_KW}} | {{RT_CTRL_AIR_KW}} | {{RT_MGMT_AIR_KW}} | {{RT_TOTAL_AIR_KW}} |
| Target supply air temperature | {{RT_SUPPLY_C}} °C | | | | | | | | |
| Maximum supply air temperature | {{RT_SUPPLY_MAX_C}} °C | | | | | | | | |
| ASHRAE air class | {{RT_ASHRAE}} → *e.g. A1 recommended; 18–27 °C* | | | | | | | | |
| Minimum airflow (CFM) | {{RT_GPU_CFM}} | {{RT_EW_CFM}} | {{RT_FE_CFM}} | {{RT_STOR_CFM}} | {{RT_CPU_CFM}} | {{RT_EDGE_CFM}} | {{RT_CTRL_CFM}} | {{RT_MGMT_CFM}} | {{RT_TOTAL_CFM}} |
| Airflow per kW air load (CFM/kW) | {{RT_GPU_CFM_KW}} | {{RT_EW_CFM_KW}} | {{RT_FE_CFM_KW}} | {{RT_STOR_CFM_KW}} | {{RT_CPU_CFM_KW}} | {{RT_EDGE_CFM_KW}} | {{RT_CTRL_CFM_KW}} | {{RT_MGMT_CFM_KW}} | {{RT_AVG_CFM_KW}} |
| TCS flow at design inlet (L/min) | {{RT_GPU_TCS_LPM}} | N/A or {{RT_EW_TCS_LPM}} | N/A | N/A | N/A | N/A | N/A | N/A | {{RT_TOTAL_TCS_LPM}} |
| Height (mm / in) | {{RT_H_MM}} / {{RT_H_IN}} | | | | | | | | |
| Width (mm / in) | {{RT_W_MM}} / {{RT_W_IN}} | | | | | | | | |
| Depth (mm / in) | {{RT_D_MM}} / {{RT_D_IN}} | | | | | | | | |
| Weight, wet (kg / lb) | {{RT_GPU_WET_KG}} / {{RT_GPU_WET_LB}} | {{RT_EW_WET}} | {{RT_FE_WET}} | {{RT_STOR_WET}} | {{RT_CPU_WET}} | {{RT_EDGE_WET}} | {{RT_CTRL_WET}} | {{RT_MGMT_WET}} | — |
| Voltage | {{RT_VOLTAGE}} → *e.g. 415 V, 3-phase* | | | | | | | | |
| Power whips | {{RT_GPU_WHIPS}} | {{RT_EW_WHIPS}} | {{RT_FE_WHIPS}} | {{RT_STOR_WHIPS}} | {{RT_CPU_WHIPS}} | {{RT_EDGE_WHIPS}} | {{RT_CTRL_WHIPS}} | {{RT_MGMT_WHIPS}} | {{RT_TOTAL_WHIPS}} |
| Feed topology | {{RT_GPU_FEED}} → *e.g. 4-to-make-3* | {{RT_EW_FEED}} → *typical 2N* | {{RT_FE_FEED}} | {{RT_STOR_FEED}} | {{RT_CPU_FEED}} | {{RT_EDGE_FEED}} | {{RT_CTRL_FEED}} | {{RT_MGMT_FEED}} | — |

→ *Rows that are uniform across types (supply air, ASHRAE, envelope mm) may be filled once and copied. Confirm peak kW/kVA, wet weight, and airflow with the integrator before locking floor load.*

### 3.1 Switch airflow planning (optional)

Heat-balance estimates for leaf/spine planning — not a substitute for OEM maximum heat-load ratings. Sea-level air density assumed unless noted.

| Allowable inlet-to-exhaust rise | Airflow per East-West leaf (planning) | Airflow per Front-end leaf (planning) |
| --- | --- | --- |
| 10 °C / 18 °F | {{EW_LEAF_CFM_10}} CFM | {{FE_LEAF_CFM_10}} CFM |
| 15 °C / 27 °F | {{EW_LEAF_CFM_15}} CFM | {{FE_LEAF_CFM_15}} CFM |
| 20 °C / 36 °F | {{EW_LEAF_CFM_20}} CFM | {{FE_LEAF_CFM_20}} CFM |

| Item | This instance |
| --- | --- |
| East-West leaf heat load basis | {{EW_LEAF_KW}} kW → *typical or max as stated* |
| Front-end leaf heat load basis | {{FE_LEAF_KW}} kW |
| Planning headroom | {{LEAF_CFM_HEADROOM_PCT}} % → *e.g. +20% at 10 °C rise* |
| Notes | {{LEAF_AIRFLOW_NOTES}} or `[TBD]` |

---

## 4. Deployment schedule (placeholders)

| Milestone | Target | Owner | Notes |
| --- | --- | --- | --- |
| Design freeze | {{MS_DESIGN_FREEZE}} | {{OWNER_DESIGN}} | |
| Integrator quote lock | {{MS_QUOTE}} | {{OWNER_QUOTE}} | |
| Facility ready (power / TCS) | {{MS_FACILITY}} | {{OWNER_FACILITY}} | |
| Rack land / install | {{MS_INSTALL}} | {{OWNER_INSTALL}} | |
| Acceptance / burn-in | {{MS_ACCEPT}} | {{OWNER_ACCEPT}} | |

---

## 5. Open items

Track until quote or survey closes each item. Add rows as needed.

| ID | Item | Blocking? | Owner | Status |
| --- | --- | --- | --- | --- |
| OI-01 | Wet rack weight vs floor load (§3 matrix) | {{Y/N}} | {{OWNER}} | `[TBD]` |
| OI-02 | CDU topology and flow curve | {{Y/N}} | {{OWNER}} | `[TBD]` |
| OI-03 | East-West technology lock (IB vs Ethernet/RoCEv2) | {{Y/N}} | {{OWNER}} | `[TBD]` |
| OI-04 | Storage attach model | {{Y/N}} | {{OWNER}} | `[TBD]` |
| OI-05 | Node / rack BOM from integrator | {{Y/N}} | {{OWNER}} | `[TBD]` |
| OI-06 | Rack-type matrix peak kW/kVA / airflow / whip counts confirmed | {{Y/N}} | {{OWNER}} | `[TBD]` |
| OI-07 | {{OPEN_ITEM_07}} | {{Y/N}} | {{OWNER}} | `[TBD]` |

---

## 6. Technology standards summary (foundation view)

Shared with the operator for interface awareness. Module docs own detail.

| Domain | Standard / baseline | This instance | Notes |
| --- | --- | --- | --- |
| GPU family / platform | {{GPU_FAMILY}} | {{PLATFORM_CERT}} → *e.g. NVIDIA-Certified* | |
| GPU rail / SU baseline | {{GPU_RAIL}} / {{SU_BASELINE}} | See §1.1 | Canonical; do not invent SU size |
| Scale-up | {{SCALEUP_INTERCONNECT}} | | Domain stops at node (HGX) or NVL72 rack domain |
| East-West fabric | {{EW_TECH}} | See 01-network.md | GPU-to-GPU; IB or Ethernet/RoCEv2 |
| Front-end (North-South) | {{FE_NS_TECH}} | See 01-network.md | Ethernet access to nodes |
| Cooling mode | {{CHOICE: liquid | air | hybrid | RDHX}} | {{COOLING_INSTANCE}} | RDHX vendor → Motivair (current) when RDHX |
| Cooling fluid | {{COOLANT}} | {{COOLANT_BAND_SUMMARY}} | DLC / liquid path when liquid, hybrid, or RDHX as applicable |
| CDU | {{CDU_TOPOLOGY}} / {{CDU_VENDOR}} | {{CDU_REDUNDANCY}} | in-rack: Dell / Super Micro; end-of-row: Vertiv |
| Host CPUs | {{HOST_CPU_CLASS}} | Integrator BOM | |
| Storage attach | {{STOR_ATT}} | See 02-storage.md | |
| Management | {{MGMT_STACK}} | See 01-network.md | BMC / iDRAC / IPMI / iLO + device mgmt |

---

## 7. Compliance and acceptance (foundation checklist)

| Category | Standard / approach | Evidence required | Status |
| --- | --- | --- | --- |
| Thermal (air path) | {{THERMAL_STD}} → *e.g. ASHRAE TC 9.9 inlet windows* | Integrator + site | `[TBD]` |
| Platform certification | {{PLATFORM_CERT}} | Quote / certificate | `[TBD]` |
| Cabling | {{CABLING_STD}} | Site survey | `[TBD]` |
| Validation | {{ACCEPTANCE_TESTS}} → *e.g. NCCL all-reduce, power/thermal burn-in, failure injection* | Test plan | `[TBD]` |
| Floor / seismic | Local code + wet-weight check | Structural calc | `[TBD]` |

---

## Appendix — Planning caveats

- Pre-filled example numbers from OEM marketing or prior sites are **bookends only** until the integrator quote lands.
- Integrator variance is real (shelf count, cabinet width, in-rack vs remote CDU, exact TDP/EDP).
- Do not invent site-specific facts in this template copy; leave blanks and open items.
