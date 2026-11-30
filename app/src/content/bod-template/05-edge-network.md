# BoD Module — Edge Network

**Parent foundation:** [00-foundation.md](./00-foundation.md)  
**Related:** [01-network.md](./01-network.md) (Front-end / East-West / Management planes)  
**Site / project:** {{SITE_CODE}} / {{PROJECT_NAME}}  
**Status:** {{CHOICE: In scope \| Not in scope \| Draft}}

**Stub.** Workflow input module for **Edge Network** — distinct from Front-end (North-South), East-West, and Management. Expand depth when edge design standards land; mark `Not in scope` if the site has no edge tier.

---

## 1. Purpose and scope

| Item | This instance |
| --- | --- |
| Edge role | {{EDGE_ROLE}} → *e.g. internet/peering edge, CDN handoff, multi-site WAN, security edge* |
| Demarc vs Front-end (North-South) | {{EDGE_VS_FE}} → *what lives in edge vs FE access fabric* |
| Owner — physical / logical | {{EDGE_PLANT_OWNER}} / {{EDGE_LOGIC_OWNER}} |

---

## 2. Design basis (placeholders)

| Item | This instance |
| --- | --- |
| Technology / speed | {{EDGE_TECH}} / {{EDGE_SPEED}} → *Ethernet* |
| Topology | {{EDGE_TOPOLOGY}} → *e.g. border pair, firewall, load balancer* |
| Rack count (planning) | {{EDGE_RACK_COUNT}} → *align with foundation §3 Edge column* |
| Power / cooling band | {{EDGE_KW}} kW / {{EDGE_KVA}} kVA or `[TBD]` |
| Attach to Front-end / Management | {{EDGE_ATTACH}} |

---

## 3. Open items (edge)

| ID | Item | Owner | Status |
| --- | --- | --- | --- |
| EDGE-OI-01 | Edge vs Front-end demarc lock | {{OWNER}} | `[TBD]` |
| EDGE-OI-02 | Edge rack BOM / power confirm | {{OWNER}} | `[TBD]` |
| EDGE-OI-03 | {{EDGE_OPEN_03}} | {{OWNER}} | `[TBD]` |
