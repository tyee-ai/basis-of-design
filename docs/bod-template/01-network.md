# BoD Module — Network

**Parent foundation:** [00-foundation.md](./00-foundation.md)  
**Site / project:** {{SITE_CODE}} / {{PROJECT_NAME}}  
**Status:** {{CHOICE: In scope \| Not in scope \| Draft}}

## Plane vocabulary (canonical)

Use these names in every BoD module. Synonyms in parentheses are equivalent; headings use the primary label.

| Primary label | Also known as | Role |
| --- | --- | --- |
| **Front-end (North-South)** | Front-end, North-South, N-S | Access to GPU, compute, and storage nodes. **Always Ethernet.** |
| **East-West** | E-W, scale-out (GPU fabric) | GPU-to-GPU communication. InfiniBand **or** Ethernet; Ethernet uses **RoCEv2**. |
| **Management** | OOB / control | All BMC / iDRAC / IPMI / iLO (and equivalent) ports, plus management ports on network devices. |

**Related workflow modules (separate files):** [Edge Network](./05-edge-network.md) · [Control Plane](./06-control-plane.md) — not the same as Front-end / East-West / Management planes above.

---

## 1. Scope and demarcation

| Item | This instance |
| --- | --- |
| Network demarc | {{NET_DEMARC}} → *meet-me, carrier handoff, or customer leaf uplink* |
| Owner — physical plant | {{NET_PLANT_OWNER}} |
| Owner — logical design | {{NET_LOGIC_OWNER}} |
| POD / SU boundary | {{POD_DEFINITION}} → *non-blocking domain; align SU size to foundation §1.1 baselines by GPU family / rail* |

---

## 2. Front-end (North-South)

Access plane to GPU, compute, and storage nodes. Always Ethernet.

| Item | This instance |
| --- | --- |
| Role | Access to nodes; user/API ingress, dataset ingest/serve, internet/peering, multi-site as applicable | {{FE_NS_ROLES}} |
| Technology / speed | Ethernet / {{FE_NS_SPEED}} → *Ethernet only* |
| Topology | {{FE_NS_TOPOLOGY}} → *e.g. border leaf, firewall pair, load balancers* |
| Edge / firewall | {{FE_NS_EDGE}} or `[TBD]` |
| Dual-home to storage | {{CHOICE: yes | no | selective}} → detail in [02-storage.md](./02-storage.md) |
| Public / private addressing | {{FE_NS_ADDRESSING}} |
| Bandwidth planning (aggregate) | {{FE_NS_BW_PLAN}} or `[TBD]` |
| Leaf / border SKUs | {{FE_NS_LEAF}} or `[TBD]` |
| Cabling / optics | {{FE_NS_OPTICS}} → *speed, MSA, length & color standards* |

---

## 3. East-West

GPU-to-GPU fabric. InfiniBand or Ethernet (RoCEv2 when Ethernet).

| Item | Standard / design rule | This instance |
| --- | --- | --- |
| Technology | InfiniBand **or** Ethernet with RoCEv2 | {{CHOICE: InfiniBand | Ethernet/RoCEv2 | Other}} → {{EW_TECH}} |
| Preferred rationale | Collectives / SHARP vs multi-tenant Ethernet | {{EW_RATIONALE}} |
| NIC per GPU node | {{EW_NICS_PER_NODE}} × {{EW_NIC_SPEED}} | |
| Ports per dense GPU rack (planning) | {{EW_PORTS_PER_RACK}} | |
| Topology | Rail-optimized, fat-tree, or other | {{EW_TOPOLOGY}} |
| Blocking factor within POD | {{EW_BLOCKING}} → *target non-blocking inside POD unless stated* |
| Congestion / lossless | Credit-based (IB) or RoCEv2 + PFC/ECN + fabric controls | {{EW_QOS}} |
| Cabling / optics | {{EW_OPTICS}} → *speed, MSA, length & color standards* |
| Leaf / spine SKUs | {{EW_LEAF}} / {{EW_SPINE}} or `[TBD]` |
| Oversubscription (if any) | {{EW_OVERSUB}} | |

**Isolation rule:** Do not share the lossless East-West collective leaf with checkpoint incast unless explicitly designed and QoS-mapped — see [02-storage.md](./02-storage.md).

---

## 4. Management

BMC / iDRAC / IPMI / iLO (and equivalents) plus management ports on network devices. Keep separate from data planes.

| Item | This instance |
| --- | --- |
| Node OOB endpoints | BMC / iDRAC / IPMI / iLO / Redfish (as applicable) | {{MGMT_OOB}} |
| Network-device mgmt ports | {{MGMT_DEVICE_PORTS}} → *dedicated mgmt Ethernet on switches / appliances* |
| Fabric manager | UFM (IB) / Spectrum-X equiv. / other | {{MGMT_FABRIC}} |
| Management network | Separate from Front-end and East-West data planes | {{MGMT_NET}} → *e.g. 1 GbE + BMC VLAN* |
| Identity / access | LDAP or equivalent; role tiers | {{MGMT_IAM}} → *RO / RW / Admin* |
| Telemetry | GPU, NIC, fabric, power, thermal | {{MGMT_TELEMETRY}} |
| Orchestration hook | {{MGMT_ORCH}} → *K8s, Base Command, etc.* |
| Logging / retention | {{MGMT_LOGGING}} | |

---

## 5. QoS and traffic classes

Map classes explicitly so collectives, checkpoint, storage, and management do not interfere.

| Class | Traffic | Marking / queue | Notes |
| --- | --- | --- | --- |
| Collectives | East-West all-reduce / SHARP | {{QOS_COLLECTIVE}} | Protect latency |
| Checkpoint / shuffle | East-West storage path | {{QOS_CHECKPOINT}} | Isolate from collectives |
| Dataset / API | Front-end (North-South) | {{QOS_FE_NS}} | |
| Management | Management plane | {{QOS_MGMT}} | Never on lossless data leaf |

---

## 6. Physical / rack planning (network)

| Parameter | East-West leaf/spine | Front-end (North-South) / border | Management |
| --- | --- | --- | --- |
| TDP kW planning | {{EW_TDP_KW}} | {{FE_NS_TDP_KW}} | {{MGMT_TDP_KW}} |
| EDP kVA | {{EW_EDP_KVA}} | {{FE_NS_EDP_KVA}} | {{MGMT_EDP_KVA}} |
| Liquid kW (if any) | {{EW_LIQUID_KW}} | {{FE_NS_LIQUID_KW}} | N/A |
| Feed redundancy | {{EW_FEED}} | {{FE_NS_FEED}} | {{MGMT_FEED}} |
| Rack count (planning) | {{EW_RACK_COUNT}} | {{FE_NS_RACK_COUNT}} | {{MGMT_RACK_COUNT}} |

---

## 7. Open items (network)

| ID | Item | Owner | Status |
| --- | --- | --- | --- |
| NET-OI-01 | East-West technology lock (IB vs Ethernet/RoCEv2) | {{OWNER}} | `[TBD]` |
| NET-OI-02 | Leaf/spine BOM and optics lengths | {{OWNER}} | `[TBD]` |
| NET-OI-03 | QoS class mapping signed off | {{OWNER}} | `[TBD]` |
| NET-OI-04 | {{NET_OPEN_04}} | {{OWNER}} | `[TBD]` |

---

## 8. Acceptance hooks

| Test | Pass criteria | Owner | Status |
| --- | --- | --- | --- |
| Fabric bring-up / topology validation | {{NET_ACCEPT_TOPO}} | {{OWNER}} | `[TBD]` |
| East-West collective performance sample | {{NET_ACCEPT_NCCL}} → *e.g. NCCL all-reduce* | {{OWNER}} | `[TBD]` |
| Failover / link failure injection | {{NET_ACCEPT_FAIL}} | {{OWNER}} | `[TBD]` |
| Management isolation verified | No data-plane dependency | {{OWNER}} | `[TBD]` |
