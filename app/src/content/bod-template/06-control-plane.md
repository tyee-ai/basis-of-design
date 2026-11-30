# BoD Module — Control Plane

**Parent foundation:** [00-foundation.md](./00-foundation.md)  
**Related:** [01-network.md](./01-network.md), [05-edge-network.md](./05-edge-network.md)  
**Site / project:** {{SITE_CODE}} / {{PROJECT_NAME}}  
**Status:** {{CHOICE: In scope \| Not in scope \| Draft}}

**Stub.** Workflow input module for the **network control plane** (SDN / fabric controller / policy). Distinct from the Management plane (BMC / device OOB). Product examples (e.g. netris) belong only in filled site instances — keep this template vendor-neutral.

---

## 1. Purpose and scope

| Item | This instance |
| --- | --- |
| Control-plane role | {{CP_ROLE}} → *e.g. underlay/overlay intent, fabric provisioning, policy, telemetry northbound* |
| Demarc vs Management plane | {{CP_VS_MGMT}} → *controller APIs vs BMC / device mgmt ports* |
| Demarc vs data planes | {{CP_VS_DATA}} → *no East-West / Front-end data path dependency for control HA unless designed* |
| Owner | {{CP_OWNER}} |

---

## 2. Design basis (placeholders)

| Item | This instance |
| --- | --- |
| Platform / product class | {{CP_PLATFORM}} → *SDN / fabric controller class; name only when filling a site* |
| Deployment model | {{CHOICE: HA cluster | appliance pair | cloud-hosted | other}} → {{CP_DEPLOY}} |
| Controllers / nodes (planning) | {{CP_NODE_COUNT}} |
| Rack / host placement | {{CP_PLACEMENT}} → *align with foundation §3 Controller column if used* |
| Southbound / northbound interfaces | {{CP_SB_NB}} |
| Identity / RBAC | {{CP_IAM}} → *align with Management IAM where shared* |
| HA / failure domain | {{CP_HA}} |

---

## 3. Open items (control plane)

| ID | Item | Owner | Status |
| --- | --- | --- | --- |
| CP-OI-01 | Control-plane product / version lock | {{OWNER}} | `[TBD]` |
| CP-OI-02 | HA topology and failure domains | {{OWNER}} | `[TBD]` |
| CP-OI-03 | {{CP_OPEN_03}} | {{OWNER}} | `[TBD]` |
