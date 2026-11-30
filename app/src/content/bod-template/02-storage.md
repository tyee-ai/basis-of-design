# BoD Module — Storage

**Parent foundation:** [00-foundation.md](./00-foundation.md)  
**Related:** [01-network.md](./01-network.md) (attach fabrics), [04-gpu-nodes.md](./04-gpu-nodes.md) (local scratch)  
**Site / project:** {{SITE_CODE}} / {{PROJECT_NAME}}  
**Status:** {{CHOICE: In scope \| Not in scope \| Draft}}

---

## 1. Scope

| Item | This instance |
| --- | --- |
| Storage roles in scope | {{STOR_ROLES}} → *checkpoint, dataset, object, block, scratch, backup* |
| Primary attach model | {{CHOICE: dual-home (East-West + Front-end) | East-West only | Front-end (North-South) only | other}} → {{STOR_ATT}} |
| Owner — platform | {{STOR_PLATFORM_OWNER}} |
| Owner — capacity planning | {{STOR_CAPACITY_OWNER}} |

**Design rule:** Prefer not to share the lossless collective leaf with checkpoint incast; if shared, QoS mapping is mandatory (see network module).

---

## 2. Data path standards

| Path | Fabric | Protocol / technology | Isolation rule | This instance |
| --- | --- | --- | --- | --- |
| Checkpoint / shuffle | East-West (preferred) | Parallel FS or high-perf object | Separate from pure collective leaf if possible | {{STOR_CHECKPOINT}} |
| Dataset ingest / serve | Front-end (North-South) or dual-home | S3-compatible or equivalent | Front-end preferred for user/API traffic | {{STOR_DATASET}} |
| Local scratch | Node NVMe | Direct | Not for durable checkpoint | {{STOR_SCRATCH}} |
| Multi-site / DR object | Front-end (North-South) | S3/R2-compatible or other | {{STOR_MULTISITE_RULE}} | {{STOR_MULTISITE}} |
| Block (if any) | {{STOR_BLOCK_FABRIC}} | {{STOR_BLOCK_PROTO}} | {{STOR_BLOCK_ISO}} | {{STOR_BLOCK}} |

---

## 3. Capacity and performance (planning)

| Tier | Usable capacity | Performance target | Media / system | Notes |
| --- | --- | --- | --- | --- |
| Checkpoint / parallel | {{CAP_CHECKPOINT}} | {{PERF_CHECKPOINT}} | {{SYS_CHECKPOINT}} | |
| Dataset / object | {{CAP_DATASET}} | {{PERF_DATASET}} | {{SYS_DATASET}} | |
| Scratch (per node or shared) | {{CAP_SCRATCH}} | {{PERF_SCRATCH}} | {{SYS_SCRATCH}} | |
| Backup / archive | {{CAP_BACKUP}} | {{PERF_BACKUP}} | {{SYS_BACKUP}} | or N/A |

Growth / headroom: {{STOR_GROWTH}} → *e.g. % free at day-1, expansion increments*

---

## 4. Controllers, media, and racks

| Item | This instance |
| --- | --- |
| Vendor / product family | {{STOR_VENDOR}} or `[TBD]` |
| Controllers / nodes | {{STOR_CONTROLLERS}} |
| Media mix | {{STOR_MEDIA}} → *NVMe, HDD, tape, cloud tier* |
| Protection | {{STOR_PROTECTION}} → *erasure coding, replication factor* |
| Rack count (planning) | {{STOR_RACK_COUNT}} |
| TDP kW / EDP kVA per rack | {{STOR_TDP_KW}} / {{STOR_EDP_KVA}} |
| Liquid kW | N/A or {{STOR_LIQUID_KW}} |
| Feed redundancy | {{STOR_FEED}} → *typical 2N at rack PDU* |

---

## 5. Namespace, tenancy, and durability

| Item | This instance |
| --- | --- |
| Namespace model | {{STOR_NAMESPACE}} → *global, per-tenant, per-project* |
| Multi-tenancy | {{STOR_TENANCY}} |
| Durability / retention | {{STOR_DURABILITY}} |
| Encryption | {{STOR_ENCRYPTION}} → *at rest / in transit* |
| Identity integration | {{STOR_IAM}} → *align with mgmt LDAP roles* |

---

## 6. Open items (storage)

| ID | Item | Owner | Status |
| --- | --- | --- | --- |
| STOR-OI-01 | Attach model lock (dual-home vs single) | {{OWNER}} | `[TBD]` |
| STOR-OI-02 | Checkpoint vs collective leaf isolation | {{OWNER}} | `[TBD]` |
| STOR-OI-03 | Day-1 capacity and performance targets | {{OWNER}} | `[TBD]` |
| STOR-OI-04 | {{STOR_OPEN_04}} | {{OWNER}} | `[TBD]` |

---

## 7. Acceptance hooks

| Test | Pass criteria | Owner | Status |
| --- | --- | --- | --- |
| Checkpoint write/read bandwidth | {{STOR_ACCEPT_CKPT}} | {{OWNER}} | `[TBD]` |
| Dataset ingest path | {{STOR_ACCEPT_INGEST}} | {{OWNER}} | `[TBD]` |
| Failure / rebuild behavior | {{STOR_ACCEPT_FAIL}} | {{OWNER}} | `[TBD]` |
| Isolation from East-West collectives | Confirmed under load | {{OWNER}} | `[TBD]` |
