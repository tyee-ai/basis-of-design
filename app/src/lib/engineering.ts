import { defaultCatalog } from '../data/catalog';
import { defaultStandards } from '../data/seed';
import type {
  CatalogItem,
  CatalogQuantitySource,
  GpuRail,
  NetworkSwitchPlan,
  ProjectStandards,
  SiteBod,
  SuBaseline,
  ValidationFailure,
} from '../types/models';

export interface DesignCheck {
  id: string;
  rule: string;
  passed: boolean;
  detail: string;
}

export interface DesignNumbers {
  baseline: SuBaseline | null;
  /** Null when this family has no canonical SU size. Never invented. */
  gpuCount: number | null;
  gpuNodes: number | null;
  gpuRacks: number | null;
  basisNote: string;
  powerKw: number;
  nsLeaf: number;
  nsSpine: number;
  nsSuperSpine: number;
  ewLeaf: number;
  ewSpine: number;
  ewSuperSpine: number;
  mgmtLeaf: number;
  mgmtSpine: number;
  mgmtSuperSpine: number;
  /** One per SU when cooling uses a CDU. Zero for air-only. */
  cduCount: number;
  /** GPU racks when the baseline counts them, plus CPU and storage racks. */
  knownRacks: number;
  gpuRacksKnown: boolean;
  leafCables: number;
}

export interface Evaluation {
  checks: DesignCheck[];
  failures: ValidationFailure[];
  design: DesignNumbers;
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function planeCount(plan: NetworkSwitchPlan | undefined, key: keyof NetworkSwitchPlan): number {
  if (!plan) return 0;
  return count(plan[key]);
}

/** Canonical baselines from the documented table. Edits on the standards page do not change this. */
export function canonicalBaselines(): SuBaseline[] {
  return defaultStandards().suBaselines;
}

export function matchCanonical(family: string, rail: GpuRail): SuBaseline | undefined {
  const fam = family.toLowerCase().split('/')[0].trim();
  if (!fam) return undefined;
  const all = canonicalBaselines();
  return (
    all.find((b) => b.rail === rail && b.family.toLowerCase().includes(fam)) ??
    all.find((b) => b.family.toLowerCase().includes(fam))
  );
}

function usesCdu(site: Pick<SiteBod, 'coolingMode' | 'cduTopology'>): boolean {
  return (
    (site.coolingMode === 'liquid' ||
      site.coolingMode === 'hybrid' ||
      site.coolingMode === 'rdhx') &&
    site.cduTopology !== 'none (air-only)'
  );
}

function baselineText(row: SuBaseline): string {
  const size =
    row.nodesPerSu != null
      ? `${row.nodesPerSu} nodes / ${row.gpusPerSu} GPUs`
      : `${row.racksPerSu ?? 0} racks / ${row.gpusPerSu} GPUs`;
  return `${row.family} (${row.rail}): ${size}`;
}

export function deriveDesign(site: SiteBod): DesignNumbers {
  const baseline = matchCanonical(site.gpuFamily, site.gpuRail) ?? null;
  const su = count(site.suCount);
  const gpuCount = baseline ? su * baseline.gpusPerSu : null;
  const gpuNodes = baseline?.nodesPerSu != null ? su * baseline.nodesPerSu : null;
  const gpuRacks = baseline?.racksPerSu != null ? su * baseline.racksPerSu : null;
  let basisNote: string;
  if (baseline) {
    basisNote =
      baseline.nodesPerSu != null
        ? `${su} SU × ${baseline.gpusPerSu} GPUs and ${baseline.nodesPerSu} nodes per SU (${baseline.family}). Rack count is not part of this baseline.`
        : `${su} SU × ${baseline.gpusPerSu} GPUs and ${baseline.racksPerSu} racks per SU (${baseline.family}).`;
  } else if ((site.suBaselineOverride ?? '').trim()) {
    basisNote =
      'A foundation override is recorded. GPU count stays blank because this family has no canonical SU size.';
  } else {
    basisNote = 'No canonical SU baseline matches this GPU family and rail.';
  }

  const nsLeaf = planeCount(site.northSouth, 'leafCount');
  const ewLeaf = planeCount(site.eastWest, 'leafCount');
  const mgmtLeaf = planeCount(site.management, 'leafCount');
  const gpuRacksKnown = gpuRacks != null;
  const knownRacks = (gpuRacks ?? 0) + count(site.cpu.rackCount) + count(site.storage.rackCount);

  return {
    baseline,
    gpuCount,
    gpuNodes,
    gpuRacks,
    basisNote,
    powerKw: count(site.powerBudgetMw) * 1000,
    nsLeaf,
    nsSpine: planeCount(site.northSouth, 'spineCount'),
    nsSuperSpine: planeCount(site.northSouth, 'superSpineCount'),
    ewLeaf,
    ewSpine: planeCount(site.eastWest, 'spineCount'),
    ewSuperSpine: planeCount(site.eastWest, 'superSpineCount'),
    mgmtLeaf,
    mgmtSpine: planeCount(site.management, 'spineCount'),
    mgmtSuperSpine: planeCount(site.management, 'superSpineCount'),
    cduCount: usesCdu(site) ? su : 0,
    knownRacks,
    gpuRacksKnown,
    leafCables: 2 * (nsLeaf + ewLeaf + mgmtLeaf),
  };
}

export function quantityFor(
  source: CatalogQuantitySource,
  design: DesignNumbers,
  site: SiteBod,
): number | null {
  switch (source) {
    case 'gpuNodes':
      return design.gpuNodes;
    case 'gpuRacks':
      return design.gpuRacks;
    case 'cpuNodes':
      return count(site.cpu.nodeCount);
    case 'cpuRacks':
      return count(site.cpu.rackCount);
    case 'storageNodes':
      return count(site.storage.nodeCount);
    case 'storageRacks':
      return count(site.storage.rackCount);
    case 'nsLeaf':
      return design.nsLeaf;
    case 'nsSpine':
      return design.nsSpine;
    case 'nsSuperSpine':
      return design.nsSuperSpine;
    case 'ewLeaf':
      return design.ewLeaf;
    case 'ewSpine':
      return design.ewSpine;
    case 'ewSuperSpine':
      return design.ewSuperSpine;
    case 'mgmtLeaf':
      return design.mgmtLeaf;
    case 'mgmtSpine':
      return design.mgmtSpine;
    case 'mgmtSuperSpine':
      return design.mgmtSuperSpine;
    case 'cdu':
      return design.cduCount;
    case 'knownRacks':
      return design.knownRacks;
    case 'leafCables':
      return design.leafCables;
    default:
      return null;
  }
}

function standardsDrift(standards: ProjectStandards): string | null {
  const canonical = canonicalBaselines();
  for (const row of standards.suBaselines) {
    const canon = canonical.find((c) => c.family === row.family && c.rail === row.rail);
    if (!canon) continue;
    if (
      canon.gpusPerSu !== row.gpusPerSu ||
      canon.nodesPerSu !== row.nodesPerSu ||
      canon.racksPerSu !== row.racksPerSu
    ) {
      return `${baselineText(row)} does not match the canonical ${baselineText(canon)}.`;
    }
  }
  return null;
}

function check(
  id: string,
  rule: string,
  passed: boolean,
  detail: string,
): DesignCheck {
  return { id, rule, passed, detail };
}

/**
 * Design rules from the current standards, the canonical SU table, and the
 * equipment catalog. SU sizes come only from the documented baselines.
 */
export function evaluateSite(
  site: SiteBod,
  standards: ProjectStandards,
  catalog: CatalogItem[],
): Evaluation {
  const design = deriveDesign(site);
  const coolingNeedsFluid =
    site.coolingMode === 'liquid' ||
    site.coolingMode === 'hybrid' ||
    site.coolingMode === 'rdhx';
  const drift = standardsDrift(standards);
  const parts = (catalog.length ? catalog : defaultCatalog()).filter((item) =>
    item.partNumber.trim(),
  );

  const checks: DesignCheck[] = [
    check(
      'site',
      'Site',
      Boolean(site.siteCode.trim() && site.location.trim()),
      site.siteCode.trim() && site.location.trim()
        ? `${site.siteCode.trim()} · ${site.location.trim()}`
        : 'Site code and location are both required.',
    ),
    check(
      'platform',
      'Platform',
      Boolean(site.gpuFamily.trim() && site.gpuRail),
      site.gpuFamily.trim()
        ? `${site.gpuFamily.trim()} · ${site.gpuRail}`
        : 'GPU family and rail are required.',
    ),
    check(
      'capacity-power',
      'Capacity — power',
      site.powerBudgetMw > 0,
      site.powerBudgetMw > 0
        ? `${site.powerBudgetMw} MW (${design.powerKw} kW)`
        : 'Power budget must be greater than 0 MW.',
    ),
    check(
      'capacity-storage',
      'Capacity — storage',
      site.storage.nodeCount <= 0 || site.storage.capacityPb > 0,
      site.storage.nodeCount <= 0
        ? 'No storage nodes, so storage capacity is not required.'
        : site.storage.capacityPb > 0
          ? `${site.storage.capacityPb} PB`
          : 'Storage capacity is required when storage nodes are set.',
    ),
    check(
      'sla',
      'SLA',
      Boolean(site.sla.trim()),
      site.sla.trim() ? site.sla.trim() : 'SLA is required.',
    ),
    check(
      'su-count',
      'SU count',
      site.suCount >= 1,
      site.suCount >= 1 ? `${site.suCount} SU` : 'SU count must be at least 1.',
    ),
    check(
      'su-baseline',
      'Canonical SU baseline',
      Boolean(design.baseline) || Boolean((site.suBaselineOverride ?? '').trim()),
      design.baseline
        ? baselineText(design.baseline)
        : (site.suBaselineOverride ?? '').trim()
          ? 'Foundation override recorded. No SU size was invented.'
          : 'Choose a documented GPU family or record a foundation override. SU sizes are not invented.',
    ),
    check(
      'gpu-count',
      'GPU count',
      design.gpuCount != null ? design.gpuCount > 0 : Boolean((site.suBaselineOverride ?? '').trim()),
      design.gpuCount != null
        ? `${design.gpuCount} GPUs. ${design.basisNote}`
        : (site.suBaselineOverride ?? '').trim()
          ? design.basisNote
          : design.basisNote,
    ),
    check(
      'su-standards',
      'Standards match the canonical SU table',
      drift == null,
      drift ?? 'SU baselines match the documented sizes.',
    ),
    check(
      'coolant',
      'Coolant',
      !coolingNeedsFluid || Boolean(site.coolant.trim()),
      !coolingNeedsFluid
        ? 'Air cooling does not require a coolant.'
        : site.coolant.trim()
          ? site.coolant.trim()
          : 'Coolant is required for liquid, hybrid, and RDHX.',
    ),
    check(
      'cdu',
      'CDU',
      !coolingNeedsFluid || site.cduTopology !== 'none (air-only)',
      !coolingNeedsFluid
        ? 'Air cooling does not require a CDU.'
        : site.cduTopology !== 'none (air-only)'
          ? site.cduTopology
          : 'CDU topology is required for liquid, hybrid, and RDHX.',
    ),
    check(
      'ns-leaf',
      'North-South connectivity',
      design.nsLeaf >= 1,
      design.nsLeaf >= 1
        ? `${design.nsLeaf} leaf switches`
        : 'North-South leaf count must be at least 1.',
    ),
    check(
      'ew-leaf',
      'East-West connectivity',
      design.ewLeaf >= 1,
      design.ewLeaf >= 1
        ? `${design.ewLeaf} leaf switches`
        : 'East-West leaf count must be at least 1.',
    ),
    check(
      'mgmt-leaf',
      'Management connectivity',
      design.mgmtLeaf >= 1,
      design.mgmtLeaf >= 1
        ? `${design.mgmtLeaf} leaf switches`
        : 'Management leaf count must be at least 1.',
    ),
    check(
      'cpu-racks',
      'CPU racks',
      site.cpu.nodeCount <= 0 || site.cpu.rackCount >= 1,
      site.cpu.nodeCount <= 0
        ? 'No CPU nodes.'
        : site.cpu.rackCount >= 1
          ? `${site.cpu.rackCount} racks for ${site.cpu.nodeCount} nodes`
          : 'CPU racks are required when CPU nodes are set.',
    ),
    check(
      'storage-racks',
      'Storage racks',
      site.storage.nodeCount <= 0 || site.storage.rackCount >= 1,
      site.storage.nodeCount <= 0
        ? 'No storage nodes.'
        : site.storage.rackCount >= 1
          ? `${site.storage.rackCount} racks for ${site.storage.nodeCount} nodes`
          : 'Storage racks are required when storage nodes are set.',
    ),
    check(
      'catalog',
      'Equipment catalog',
      parts.length > 0,
      parts.length > 0
        ? `${parts.length} part numbers`
        : 'The equipment catalog needs at least one part number.',
    ),
  ];

  const failures: ValidationFailure[] = checks
    .filter((c) => !c.passed)
    .map((c) => ({ id: c.id, rule: c.rule, detail: c.detail }));

  return { checks, failures, design };
}
