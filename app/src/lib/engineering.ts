import { defaultCatalog } from '../data/catalog';
import { defaultStandards } from '../data/seed';
import { canonicalRailFor, gpuMath } from './gpuPlatform';
import type {
  CatalogItem,
  CatalogQuantitySource,
  NetworkSwitchPlan,
  ProjectStandards,
  SiteBod,
  SuBaseline,
  ValidationFailure,
} from '../types/models';

const GPU_COUNT_COMMENT = 'Enter Node counts for HGX or NVL72.';
const GPU_FAMILY_ERROR =
  'GPU family must match HGX (H100, H200, B200, B300) or NVL72 (GB300, Vera Rubin).';

function gpuFamilyMatches(family: string): boolean {
  const key = family.trim().toLowerCase();
  return (
    key === 'h100' ||
    key === 'h200' ||
    key === 'b200' ||
    key === 'b300' ||
    key === 'gb300' ||
    key === 'vera rubin'
  );
}

/** Derived from the site fields. Not stored on the record. */
export type CheckStatus = 'pass' | 'fail' | 'incomplete';

/** Labels shown on the site BoD form. Keep the hyphen and spacing. */
export const CHECK_STATUS_LABEL: Record<CheckStatus, string> = {
  pass: 'pass',
  fail: 'fail',
  incomplete: 'failed - incomplete',
};

export interface DesignCheck {
  id: string;
  rule: string;
  status: CheckStatus;
  /** True only for pass. Fail and failed - incomplete both block approval. */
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

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function planeCount(plan: NetworkSwitchPlan | undefined, key: keyof NetworkSwitchPlan): number {
  if (!plan) return 0;
  return count(plan[key]);
}

/** Canonical baselines from the documented table. Edits on the standards page do not change this. */
export function canonicalBaselines(): SuBaseline[] {
  return defaultStandards().suBaselines;
}

export function matchCanonical(family: string, rail: string): SuBaseline | undefined {
  const fam = family.toLowerCase().split('/')[0].trim();
  if (!fam) return undefined;
  const canon = canonicalRailFor(family, rail);
  const all = canonicalBaselines();
  return (
    (canon
      ? all.find((b) => b.rail === canon && b.family.toLowerCase().includes(fam))
      : undefined) ?? all.find((b) => b.family.toLowerCase().includes(fam))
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
  const math = gpuMath({
    gpuFamily: site.gpuFamily,
    gpuRail: site.gpuRail,
    hgxNodeCount: typeof site.hgxNodeCount === 'number' ? site.hgxNodeCount : null,
    nvl72RackCount: typeof site.nvl72RackCount === 'number' ? site.nvl72RackCount : null,
    gpuCount: typeof site.gpuCount === 'number' ? site.gpuCount : null,
    gpuCountKept: site.gpuCountKept === true,
  });
  const gpuCount = math.gpuCount;
  const gpuNodes = math.gpuNodes;
  const gpuRacks = math.gpuRacks;
  let basisNote = math.basisNote;
  if (!math.kept && gpuCount == null && (site.suBaselineOverride ?? '').trim() && !baseline) {
    basisNote =
      'A foundation override is recorded. Enter an HGX node count or an NVL72 rack count. GPU count is nodes × 8 or racks × 72.';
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
  status: CheckStatus,
  detail: string,
): DesignCheck {
  return { id, rule, status, passed: status === 'pass', detail };
}

/**
 * 0 is the unset number on this form (a cleared input is stored as 0).
 * A negative value, or a positive value under the minimum, does not match.
 */
function countStatus(value: number, minimum: number): CheckStatus {
  if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) return 'incomplete';
  if (value < minimum) return 'fail';
  return 'pass';
}

/** Greater than zero. 0 is unset; a negative budget does not match. */
function positiveStatus(value: number): CheckStatus {
  if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) return 'incomplete';
  if (value < 0) return 'fail';
  return 'pass';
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
  const siteCode = text(site.siteCode);
  const location = text(site.location);
  const gpuFamily = text(site.gpuFamily);
  const sla = text(site.sla);
  const coolant = text(site.coolant);
  const cpuNodes = count(site.cpu?.nodeCount);
  const cpuRacks = count(site.cpu?.rackCount);
  const storageNodes = count(site.storage?.nodeCount);
  const storageRacks = count(site.storage?.rackCount);
  const storagePb = count(site.storage?.capacityPb);
  const coolingNeedsFluid =
    site.coolingMode === 'liquid' ||
    site.coolingMode === 'hybrid' ||
    site.coolingMode === 'rdhx';
  const drift = standardsDrift(standards);
  const parts = (catalog.length ? catalog : defaultCatalog()).filter((item) =>
    item.partNumber.trim(),
  );

  const siteCodePresent = Boolean(siteCode.trim());
  const locationPresent = Boolean(location.trim());
  const siteStatus: CheckStatus =
    siteCodePresent && locationPresent
      ? 'pass'
      : siteCodePresent || locationPresent
        ? 'fail'
        : 'incomplete';
  const familyPresent = Boolean(gpuFamily.trim());
  const familyOk = gpuFamilyMatches(gpuFamily);
  const gpuKnown = design.gpuCount != null && design.gpuCount > 0;
  const gpuStatus: CheckStatus = !familyPresent
    ? 'incomplete'
    : !familyOk || (design.gpuCount != null && design.gpuCount <= 0)
      ? 'fail'
      : gpuKnown
        ? 'pass'
        : 'incomplete';
  const gpuDetail = !familyOk
    ? GPU_FAMILY_ERROR
    : gpuKnown
      ? `${design.gpuCount} GPUs. ${GPU_COUNT_COMMENT}`
      : GPU_COUNT_COMMENT;
  const override = (site.suBaselineOverride ?? '').trim();
  const baselineStatus: CheckStatus = design.baseline
    ? 'pass'
    : override
      ? 'pass'
      : familyPresent
        ? 'fail'
        : 'incomplete';
  const cduValue = text(site.cduTopology).trim();
  const cduNone = site.cduTopology === 'none (air-only)';
  const cduStatus: CheckStatus = !cduValue
    ? 'incomplete'
    : coolingNeedsFluid && cduNone
      ? 'fail'
      : 'pass';
  const cduDetail = !cduValue
    ? 'Select a CDU topology.'
    : !coolingNeedsFluid && cduNone
      ? 'Air cooling does not require a CDU.'
      : coolingNeedsFluid && cduNone
        ? 'CDU topology is required for liquid, hybrid, and RDHX.'
        : cduValue;
  const powerStatus = positiveStatus(site.powerBudgetMw);
  const suStatus = countStatus(site.suCount, 1);
  const storagePbStatus: CheckStatus =
    storageNodes <= 0 ? 'pass' : storagePb > 0 ? 'pass' : storagePb < 0 ? 'fail' : 'incomplete';
  const cpuRackStatus: CheckStatus =
    cpuNodes <= 0 ? 'pass' : cpuRacks >= 1 ? 'pass' : cpuRacks < 0 ? 'fail' : 'incomplete';
  const storageRackStatus: CheckStatus =
    storageNodes <= 0
      ? 'pass'
      : storageRacks >= 1
        ? 'pass'
        : storageRacks < 0
          ? 'fail'
          : 'incomplete';
  const nsStatus = countStatus(design.nsLeaf, 1);
  const ewStatus = countStatus(design.ewLeaf, 1);
  const mgmtStatus = countStatus(design.mgmtLeaf, 1);

  const checks: DesignCheck[] = [
    check(
      'site',
      'Site',
      siteStatus,
      siteStatus === 'pass'
        ? `${siteCode.trim()} · ${location.trim()}`
        : 'Site code and location are both required.',
    ),
    check(
      'platform',
      'Platform',
      familyPresent && site.gpuRail ? 'pass' : 'incomplete',
      familyPresent
        ? `${gpuFamily.trim()} · ${site.gpuRail}`
        : 'GPU family and rail are required.',
    ),
    check(
      'capacity-power',
      'Capacity — power',
      powerStatus,
      powerStatus === 'pass'
        ? `${site.powerBudgetMw} MW (${design.powerKw} kW)`
        : 'Power budget must be greater than 0 MW.',
    ),
    check(
      'capacity-storage',
      'Total storage (PB)',
      storagePbStatus,
      storageNodes <= 0
        ? 'No storage nodes, so total storage is not required.'
        : storagePbStatus === 'pass'
          ? `${storagePb} PB`
          : 'Total storage in PB is required when storage nodes are set.',
    ),
    check(
      'sla',
      'SLA',
      sla.trim() ? 'pass' : 'incomplete',
      sla.trim() ? sla.trim() : 'SLA is required.',
    ),
    check(
      'su-count',
      'SU count',
      suStatus,
      suStatus === 'pass' ? `${site.suCount} SU` : 'SU count must be at least 1.',
    ),
    check(
      'su-baseline',
      'Canonical SU baseline',
      baselineStatus,
      design.baseline
        ? baselineText(design.baseline)
        : override
          ? 'Foundation override recorded. No SU size was invented.'
          : 'Choose a documented GPU family or record a foundation override. SU sizes are not invented.',
    ),
    check('gpu-count', 'GPU count', gpuStatus, gpuDetail),
    check(
      'su-standards',
      'Standards match the canonical SU table',
      drift == null ? 'pass' : 'fail',
      drift ?? 'SU baselines match the documented sizes.',
    ),
    check(
      'coolant',
      'Coolant',
      !coolingNeedsFluid ? 'pass' : coolant.trim() ? 'pass' : 'incomplete',
      !coolingNeedsFluid
        ? 'Air cooling does not require a coolant.'
        : coolant.trim()
          ? coolant.trim()
          : 'Coolant is required for liquid, hybrid, and RDHX.',
    ),
    check('cdu', 'CDU', cduStatus, cduDetail),
    check(
      'ns-leaf',
      'North-South connectivity',
      nsStatus,
      nsStatus === 'pass'
        ? `${design.nsLeaf} leaf switches`
        : 'North-South leaf count must be at least 1.',
    ),
    check(
      'ew-leaf',
      'East-West connectivity',
      ewStatus,
      ewStatus === 'pass'
        ? `${design.ewLeaf} leaf switches`
        : 'East-West leaf count must be at least 1.',
    ),
    check(
      'mgmt-leaf',
      'Management connectivity',
      mgmtStatus,
      mgmtStatus === 'pass'
        ? `${design.mgmtLeaf} leaf switches`
        : 'Management leaf count must be at least 1.',
    ),
    check(
      'cpu-racks',
      'CPU racks',
      cpuRackStatus,
      cpuNodes <= 0
        ? 'No CPU nodes.'
        : cpuRackStatus === 'pass'
          ? `${cpuRacks} racks for ${cpuNodes} nodes`
          : 'CPU racks are required when CPU nodes are set.',
    ),
    check(
      'storage-racks',
      'Storage racks',
      storageRackStatus,
      storageNodes <= 0
        ? 'No storage nodes.'
        : storageRackStatus === 'pass'
          ? `${storageRacks} racks for ${storageNodes} nodes`
          : 'Storage racks are required when storage nodes are set.',
    ),
    check(
      'catalog',
      'Equipment catalog',
      parts.length > 0 ? 'pass' : 'incomplete',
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
