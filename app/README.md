# Basis of Design — workspace app

Local-first UI for BoD templates, site/cluster instances, project standards, and the rack-type matrix.

## Run

```bash
npm install
npm run dev
```

Build: `npm run build` · Preview: `npm run preview`

## Persistence

Data lives in `localStorage` key `bod-app-store-v1` via `src/storage/repository.ts`. Domain types in `src/types/models.ts` are shaped so a REST/API backend can replace the repository later.

## Feature map

| Feature | Path | Notes |
| --- | --- | --- |
| Templates | `/templates` | Seeded canonical set + add custom |
| Create / edit site BoD | `/sites/new`, `/sites/:id` | Location, power, GPU, SUs, N-S/E-W, CPU, storage |
| Standards & defaults | `/standards` | Planes, SU baselines, coolant/CDU |
| Rack types matrix | `/rack-types?site=` | Foundation §3 columns by rack role |

Out of scope: auth, multi-user sync, ARB automation.
