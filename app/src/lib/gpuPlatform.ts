import type {
  CoolingCapability,
  EastWestFabric,
  GpuRail,
  RackCooling,
  RackLine,
  RackQuantity,
  RackStandard,
  SiteGpuRail,
  SiteRackPlan,
} from '../types/models';

/** Families the site form offers. Order is the dropdown order. */
export const GPU_FAMILIES = ['H100', 'H200', 'B200', 'B300', 'GB300', 'Vera Rubin'] as const;

export const HGX_SITE_RAIL: SiteGpuRail = 'HGX / NVL8 rack server';
export const RACK_SITE_RAIL: SiteGpuRail = 'Rack Scale / NVL72';

/** GPUs on one HGX NVL8 node. NVL8 means 8. */
export const GPUS_PER_HGX_NODE = 8;
/** GPUs in one NVL72 rack. */
export const GPUS_PER_NVL72_RACK = 72;

export const RACK_STANDARDS: readonly RackStandard[] = ['19" rack', 'OCP v3 rack'];
export const RACK_COOLINGS: readonly RackCooling[] = ['liquid', 'hybrid', 'air'];
export const EAST_WEST_FABRICS = ['InfiniBand', 'RoCEv2'] as const;

const HGX_CANONICAL: GpuRail = 'Rack Server / HGX';
const RACK_CANONICAL: GpuRail = 'Rack Scale (NVL72)';

type FamilyKind = 'hgx' | 'rack';

const EXACT_KIND: Record<string, FamilyKind> = {
  h100: 'hgx',
  h200: 'hgx',
  b200: 'hgx',
  b300: 'hgx',
  gb300: 'rack',
  'vera rubin': 'rack',
};

export function familyKind(family: string): FamilyKind | null {
  const key = family.trim().toLowerCase();
  if (EXACT_KIND[key]) return EXACT_KIND[key];
  if (key.includes('vera rubin') || /\bgb300\b/.test(key)) return 'rack';
  if (/\b(h100|h200|b200|b300)\b/.test(key)) return 'hgx';
  return null;
}

export function kindFromRail(rail: string): FamilyKind | null {
  const key = rail.toLowerCase();
  if (key.includes('nvl72') || key.includes('rack scale')) return 'rack';
  if (key.includes('nvl8') || key.includes('hgx') || key.includes('rack server')) return 'hgx';
  return null;
}

/** Canonical SU rail for baseline checks. Family wins over a stored rail string. */
export function canonicalRailFor(family: string, storedRail: string): GpuRail | null {
  const kind = familyKind(family) ?? kindFromRail(storedRail);
  if (kind === 'hgx') return HGX_CANONICAL;
  if (kind === 'rack') return RACK_CANONICAL;
  return null;
}

/** Site rail shown next to the family. Family wins. */
export function siteRailFor(family: string, storedRail = ''): SiteGpuRail {
  const kind = familyKind(family) ?? kindFromRail(storedRail);
  return kind === 'rack' ? RACK_SITE_RAIL : HGX_SITE_RAIL;
}

export function siteRailForFamily(family: string): SiteGpuRail | null {
  const kind = familyKind(family);
  if (kind === 'hgx') return HGX_SITE_RAIL;
  if (kind === 'rack') return RACK_SITE_RAIL;
  return null;
}

/** GPUs per SU from the locked baseline table. Used only to read older records. */
export function baselineGpusPerSu(family: string): number | null {
  const key = family.trim().toLowerCase();
  if (key === 'h100' || key === 'h200' || key === 'b200') return 256;
  if (key === 'b300') return 576;
  if (key === 'gb300') return 1152;
  if (key === 'vera rubin') return 1008;
  if (key.includes('vera rubin')) return 1008;
  if (/\bgb300\b/.test(key)) return 1152;
  if (/\bb300\b/.test(key)) return 576;
  if (/\b(h100|h200|b200)\b/.test(key)) return 256;
  return null;
}

function asInt(value: unknown): number | null {
  if (typeof value === 'boolean') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return Math.trunc(n);
  }
  return null;
}

function hasKey(raw: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(raw, key);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function matchFabric(value: unknown): EastWestFabric | null {
  if (typeof value !== 'string') return null;
  const key = value.toLowerCase();
  const roce = key.includes('roce');
  const ib = key.includes('infiniband');
  if (roce && ib) return null;
  if (roce) return 'RoCEv2';
  if (ib) return 'InfiniBand';
  return null;
}

export function migrateEastWestFabric(raw: object): EastWestFabric {
  const record = raw as { eastWestFabric?: unknown; eastWest?: unknown };
  if (hasKey(raw, 'eastWestFabric')) {
    if (record.eastWestFabric === 'InfiniBand' || record.eastWestFabric === 'RoCEv2') {
      return record.eastWestFabric;
    }
    return '';
  }
  const eastWest =
    record.eastWest && typeof record.eastWest === 'object'
      ? (record.eastWest as Record<string, unknown>)
      : {};
  for (const key of ['type', 'notes', 'technology']) {
    const found = matchFabric(eastWest[key]);
    if (found) return found;
  }
  return '';
}

function rackStandard(value: unknown): RackStandard {
  if (value === '19" rack' || value === 'OCP v3 rack') return value;
  return '';
}

function rackCooling(value: unknown): RackCooling | null {
  if (value === 'liquid' || value === 'hybrid' || value === 'air') return value;
  return null;
}

function lineCooling(value: unknown): CoolingCapability {
  if (value === 'liquid' || value === 'liquid/air' || value === 'air') return value;
  return '';
}

function rackQuantity(value: unknown): RackQuantity {
  if (typeof value === 'string' && value.trim().toLowerCase() === 'n/a') return 'N/A';
  const quantity = asInt(value);
  if (quantity != null && quantity >= 0) return quantity;
  return 0;
}

function rackLine(value: unknown): RackLine {
  const row = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    notApplicable: row.notApplicable === true,
    quantity: rackQuantity(row.quantity),
    standard: rackStandard(row.standard),
    cooling: lineCooling(row.cooling),
  };
}

const RACK_LINES = [
  'gpu',
  'cpu',
  'storage',
  'edge',
  'demarc',
  'eastWestNetwork',
  'northSouthNetwork',
  'expansion',
] as const;

export function emptyRackPlan(cooling: RackCooling = ''): SiteRackPlan {
  const line = (): RackLine => ({
    notApplicable: false,
    quantity: 0,
    standard: '',
    cooling: '',
  });
  return {
    gpu: line(),
    cpu: line(),
    storage: line(),
    edge: line(),
    demarc: line(),
    eastWestNetwork: line(),
    northSouthNetwork: line(),
    expansion: line(),
    cooling,
  };
}

/** Older records keep opening. Cooling copies liquid / hybrid / air when that was already set. */
export function migrateRacks(raw: object): SiteRackPlan {
  const record = raw as { racks?: unknown; coolingMode?: unknown };
  const racks =
    record.racks && typeof record.racks === 'object'
      ? (record.racks as Record<string, unknown>)
      : null;
  const fromRacks = racks ? rackCooling(racks.cooling) : null;
  const fromSite = rackCooling(record.coolingMode);
  const cooling = fromRacks ?? fromSite ?? '';
  const plan = emptyRackPlan(cooling);
  if (!racks) return plan;
  for (const key of RACK_LINES) {
    plan[key] = rackLine(racks[key]);
  }
  return plan;
}

export interface MigratedPlatform {
  gpuRail: SiteGpuRail;
  hgxNodeCount: number | null;
  nvl72RackCount: number | null;
  gpuCount: number | null;
  gpuCountKept: boolean;
  eastWestFabric: EastWestFabric;
  racks: SiteRackPlan;
}

/**
 * Fill site-platform fields.
 * A stored GPU count that divides evenly by 8 (HGX) or 72 (Rack Scale) becomes
 * a node or rack count. Any other stored count stays visible. Records are not dropped.
 * When the count was never stored, the old SU × baseline figure is that stored count.
 */
export function migrateSitePlatform(raw: object): MigratedPlatform {
  const record = raw as Record<string, unknown>;
  const family = text(record.gpuFamily);
  const storedRail = text(record.gpuRail);
  const kind = familyKind(family) ?? kindFromRail(storedRail);
  const gpuRail = siteRailFor(family, storedRail);
  const eastWestFabric = migrateEastWestFabric(raw);
  const racks = migrateRacks(raw);

  const newSchema =
    hasKey(raw, 'hgxNodeCount') || hasKey(raw, 'nvl72RackCount') || hasKey(raw, 'gpuCountKept');
  const keptFlag = record.gpuCountKept === true;
  const nodes = asInt(record.hgxNodeCount);
  const rackCount = asInt(record.nvl72RackCount);

  if (newSchema) {
    if (kind === 'hgx' && nodes != null && !keptFlag) {
      return {
        gpuRail,
        hgxNodeCount: nodes,
        nvl72RackCount: rackCount ?? 0,
        gpuCount: nodes * GPUS_PER_HGX_NODE,
        gpuCountKept: false,
        eastWestFabric,
        racks,
      };
    }
    if (kind === 'rack' && rackCount != null && !keptFlag) {
      return {
        gpuRail,
        hgxNodeCount: nodes ?? 0,
        nvl72RackCount: rackCount,
        gpuCount: rackCount * GPUS_PER_NVL72_RACK,
        gpuCountKept: false,
        eastWestFabric,
        racks,
      };
    }
    if (keptFlag) {
      const gpuCount = asInt(record.gpuCount);
      return {
        gpuRail,
        hgxNodeCount: null,
        nvl72RackCount: null,
        gpuCount,
        gpuCountKept: gpuCount != null,
        eastWestFabric,
        racks,
      };
    }
    return {
      gpuRail,
      hgxNodeCount: nodes,
      nvl72RackCount: rackCount,
      gpuCount: null,
      gpuCountKept: false,
      eastWestFabric,
      racks,
    };
  }

  let stored = asInt(record.gpuCount);
  if (stored == null) {
    const perSu = baselineGpusPerSu(family);
    const su = asInt(record.suCount);
    if (perSu != null && su != null) stored = su * perSu;
  }

  if (stored == null) {
    return {
      gpuRail,
      hgxNodeCount: null,
      nvl72RackCount: null,
      gpuCount: null,
      gpuCountKept: false,
      eastWestFabric,
      racks,
    };
  }

  if (kind === 'hgx' && stored >= 0 && stored % GPUS_PER_HGX_NODE === 0) {
    return {
      gpuRail,
      hgxNodeCount: stored / GPUS_PER_HGX_NODE,
      nvl72RackCount: 0,
      gpuCount: stored,
      gpuCountKept: false,
      eastWestFabric,
      racks,
    };
  }
  if (kind === 'rack' && stored >= 0 && stored % GPUS_PER_NVL72_RACK === 0) {
    return {
      gpuRail,
      hgxNodeCount: 0,
      nvl72RackCount: stored / GPUS_PER_NVL72_RACK,
      gpuCount: stored,
      gpuCountKept: false,
      eastWestFabric,
      racks,
    };
  }
  return {
    gpuRail,
    hgxNodeCount: null,
    nvl72RackCount: null,
    gpuCount: stored,
    gpuCountKept: true,
    eastWestFabric,
    racks,
  };
}

export interface GpuMath {
  gpuCount: number | null;
  gpuNodes: number | null;
  gpuRacks: number | null;
  kept: boolean;
  basisNote: string;
}

/** Live GPU math from the site fields. Does not invent an SU size. */
export function gpuMath(site: {
  gpuFamily: string;
  gpuRail: string;
  hgxNodeCount: number | null;
  nvl72RackCount: number | null;
  gpuCount: number | null;
  gpuCountKept: boolean;
}): GpuMath {
  const kind = familyKind(site.gpuFamily) ?? kindFromRail(site.gpuRail);
  if (site.gpuCountKept && site.gpuCount != null) {
    const divisor = kind === 'rack' ? GPUS_PER_NVL72_RACK : GPUS_PER_HGX_NODE;
    return {
      gpuCount: site.gpuCount,
      gpuNodes: null,
      gpuRacks: null,
      kept: true,
      basisNote: `Saved GPU count kept (${site.gpuCount}). It does not divide evenly by ${divisor} for this family.`,
    };
  }
  if (kind === 'rack') {
    if (site.nvl72RackCount == null) {
      return {
        gpuCount: null,
        gpuNodes: null,
        gpuRacks: null,
        kept: false,
        basisNote: 'Enter an NVL72 rack count. GPU count = racks × 72.',
      };
    }
    const gpuCount = site.nvl72RackCount * GPUS_PER_NVL72_RACK;
    return {
      gpuCount,
      gpuNodes: null,
      gpuRacks: site.nvl72RackCount,
      kept: false,
      basisNote: `${site.nvl72RackCount} NVL72 racks × 72 GPUs = ${gpuCount} GPUs.`,
    };
  }
  if (site.hgxNodeCount == null) {
    return {
      gpuCount: null,
      gpuNodes: null,
      gpuRacks: null,
      kept: false,
      basisNote: 'Enter an HGX node count. GPU count = nodes × 8.',
    };
  }
  const gpuCount = site.hgxNodeCount * GPUS_PER_HGX_NODE;
  return {
    gpuCount,
    gpuNodes: site.hgxNodeCount,
    gpuRacks: null,
    kept: false,
    basisNote: `${site.hgxNodeCount} HGX nodes × 8 GPUs = ${gpuCount} GPUs.`,
  };
}
