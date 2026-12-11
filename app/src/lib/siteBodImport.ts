import { readSiteCoolingFields } from '../data/cooling';
import { blankEdgeNetwork, blankNetris, blankSiteBod } from '../data/seed';
import { migrateSubnetVlans } from './subnetVlans';
import { migrateTransceivers } from './transceivers';
import { migrateSitePlatform } from './gpuPlatform';
import { httpUrlField } from './httpUrl';
import { migrateStatus } from './revision';
import type {
  CduTopology,
  CoolingMode,
  CpuPlan,
  EdgeNetworkPlan,
  EdgeScope,
  NetrisDeployment,
  NetrisPlan,
  NetworkSwitchPlan,
  RackTypeMatrix,
  SiteBod,
  StoragePlan,
} from '../types/models';
import { EDGE_SCOPES, NETRIS_DEPLOYMENTS, OEM_ODM_OPTIONS, PROJECT_TYPES, TARGET_USES } from '../types/models';

const COOLING_MODES: CoolingMode[] = ['liquid', 'air', 'hybrid', 'rdhx'];
const CDU_TOPOLOGIES: CduTopology[] = [
  'in-rack',
  'end-of-row',
  'perimeter',
  'none (air-only)',
];
export interface ParsedSiteImport {
  site: Omit<SiteBod, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdAt?: string;
    updatedAt?: string;
  };
  rackMatrix?: RackTypeMatrix;
  /** Original id from file, if any — for overwrite matching */
  sourceId?: string;
  sourceSiteCode?: string;
}

export interface ParseImportResult {
  items: ParsedSiteImport[];
  warnings: string[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asString(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return fallback;
}

function asNumber(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function asSwitchPlan(v: unknown, fallback: NetworkSwitchPlan): NetworkSwitchPlan {
  if (!isRecord(v)) return { ...fallback };
  // Legacy exports used a single `count` — map into leafCount when role counts absent.
  const legacyCount = asNumber(v.count, fallback.leafCount);
  return {
    leafCount: asNumber(v.leafCount, legacyCount),
    spineCount: asNumber(v.spineCount, fallback.spineCount),
    superSpineCount: asNumber(v.superSpineCount, fallback.superSpineCount),
    manufacturer: asString(v.manufacturer, fallback.manufacturer),
    model: asString(v.model, fallback.model),
    type: asString(v.type, fallback.type),
    notes: asString(v.notes, fallback.notes),
  };
}

function asOptionalCount(value: unknown): number | null {
  if (typeof value === 'boolean' || typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return value;
}

function asCpu(v: unknown, fallback: CpuPlan): CpuPlan {
  if (!isRecord(v)) return { ...fallback };
  return {
    notApplicable: v.notApplicable === true,
    nodeCount: asNumber(v.nodeCount, fallback.nodeCount),
    rackCount: asNumber(v.rackCount, fallback.rackCount),
    vendor: asString(v.vendor, fallback.vendor),
    currentStandardVersion: asString(
      v.currentStandardVersion,
      fallback.currentStandardVersion,
    ),
    notes: asString(v.notes, fallback.notes),
  };
}

function asListed<T extends string>(v: unknown, allowed: readonly T[]): T | '' {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : '';
}

function asEdgeNetwork(v: unknown, fallback: EdgeNetworkPlan): EdgeNetworkPlan {
  if (!isRecord(v)) return { ...fallback };
  const blank = blankEdgeNetwork();
  return {
    scope: asListed<EdgeScope>(v.scope, EDGE_SCOPES),
    role: asString(v.role, fallback.role || blank.role),
    technology: asString(v.technology, fallback.technology),
    topology: asString(v.topology, fallback.topology),
    rackCount: asNumber(v.rackCount, fallback.rackCount),
    notes: asString(v.notes, fallback.notes),
  };
}

function asNetris(v: unknown, fallback: NetrisPlan): NetrisPlan {
  if (!isRecord(v)) return { ...fallback };
  return {
    scope: asListed<EdgeScope>(v.scope, EDGE_SCOPES),
    version: asString(v.version, fallback.version),
    deployment: asListed<NetrisDeployment>(v.deployment, NETRIS_DEPLOYMENTS),
    controllerCount: asNumber(v.controllerCount, fallback.controllerCount),
    softgateCount: asOptionalCount(v.softgateCount),
    placement: asString(v.placement, fallback.placement),
    notes: asString(v.notes, fallback.notes),
  };
}

function asStorage(v: unknown, fallback: StoragePlan): StoragePlan {
  if (!isRecord(v)) return { ...fallback };
  return {
    notApplicable: v.notApplicable === true,
    nodeCount: asNumber(v.nodeCount, fallback.nodeCount),
    capacityPb: asNumber(v.capacityPb, fallback.capacityPb),
    rackCount: asNumber(v.rackCount, fallback.rackCount),
    vendor: asString(v.vendor, fallback.vendor),
    currentStandardVersion: asString(
      v.currentStandardVersion,
      fallback.currentStandardVersion,
    ),
    notes: asString(v.notes, fallback.notes),
  };
}

function pickEnum<T extends string>(
  v: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) {
    return v as T;
  }
  return fallback;
}

/** Normalize one object into a SiteBod-shaped record (missing fields filled). */
export function normalizeSiteBod(
  raw: unknown,
  defaultTemplateId: string,
): ParsedSiteImport {
  const base = blankSiteBod(defaultTemplateId);
  if (!isRecord(raw)) {
    return { site: base };
  }

  const site: ParsedSiteImport['site'] = {
    templateId: asString(raw.templateId, defaultTemplateId) || defaultTemplateId,
    name: asString(raw.name, base.name),
    preparedBy: asString(raw.preparedBy, ''),
    loginUser: asString(raw.loginUser, ''),
    projectType: asListed(raw.projectType, PROJECT_TYPES),
    projectDetail: asString(raw.projectDetail, ''),
    targetUse: asListed(raw.targetUse, TARGET_USES),
    rackElevation: httpUrlField(raw.rackElevation),
    rackLayout: httpUrlField(raw.rackLayout),
    p2pMatrix: httpUrlField(raw.p2pMatrix),
    siteCode: asString(raw.siteCode, base.siteCode),
    location: asString(raw.location, base.location),
    powerBudgetMw: asNumber(raw.powerBudgetMw, base.powerBudgetMw),
    coolingCapability: pickEnum(
      raw.coolingCapability,
      ['liquid', 'liquid/air', 'air'] as const,
      '',
    ),
    gpuFamily: asString(raw.gpuFamily, base.gpuFamily) || base.gpuFamily,
    oemOdm: asListed(raw.oemOdm, OEM_ODM_OPTIONS),
    gpuRail: base.gpuRail,
    hgxNodeCount: base.hgxNodeCount,
    nvl72RackCount: base.nvl72RackCount,
    gpuCount: base.gpuCount,
    gpuCountKept: base.gpuCountKept,
    eastWestFabric: base.eastWestFabric,
    racks: base.racks,
    suCount: asNumber(raw.suCount, base.suCount),
    suBaselineOverride: asString(
      raw.suBaselineOverride,
      base.suBaselineOverride ?? '',
    ),
    northSouth: asSwitchPlan(raw.northSouth, base.northSouth),
    eastWest: asSwitchPlan(raw.eastWest, base.eastWest),
    management: asSwitchPlan(raw.management, base.management),
    transceivers: migrateTransceivers(raw.transceivers),
    subnetVlans: migrateSubnetVlans(raw.subnetVlans, {
      ipSubnet: raw.ipSubnet,
      vlan: raw.vlan,
    }),
    cpu: asCpu(raw.cpu, base.cpu),
    storage: asStorage(raw.storage, base.storage),
    edgeNetwork: asEdgeNetwork(raw.edgeNetwork, blankEdgeNetwork()),
    netris: asNetris(raw.netris, blankNetris()),
    coolingMode: pickEnum(raw.coolingMode, COOLING_MODES, base.coolingMode),
    coolant: asString(raw.coolant, base.coolant) || base.coolant,
    cduTopology: pickEnum(raw.cduTopology, CDU_TOPOLOGIES, base.cduTopology),
    ...readSiteCoolingFields(raw),
    status: (() => {
      const status = migrateStatus(raw.status);
      const approvedBy = asString(raw.approvedBy, '').trim();
      const approvedAt = asString(raw.approvedAt, '').trim();
      if (status === 'approved' && (!approvedBy || !approvedAt)) return 'issued';
      return status;
    })(),
    approvedBy: asString(raw.approvedBy, ''),
    approvedAt: asString(raw.approvedAt, ''),
    issuedAt: asString(raw.issuedAt, ''),
    sla: asString(raw.sla, ''),
    validation: base.validation,
    notes: asString(raw.notes, base.notes),
    artifactLink: asString(raw.artifactLink, ''),
    artifactFileName: asString(raw.artifactFileName, ''),
    artifactBody: asString(raw.artifactBody, ''),
    artifactBinaryBase64: asString(raw.artifactBinaryBase64, ''),
    artifactMimeType: asString(raw.artifactMimeType, ''),
  };

  const platform = migrateSitePlatform({
    ...raw,
    gpuFamily: site.gpuFamily,
    suCount: site.suCount,
    coolingMode: site.coolingMode,
    eastWest: raw.eastWest,
  });
  site.gpuRail = platform.gpuRail;
  site.hgxNodeCount = platform.hgxNodeCount;
  site.nvl72RackCount = platform.nvl72RackCount;
  site.gpuCount = platform.gpuCount;
  site.gpuCountKept = platform.gpuCountKept;
  site.eastWestFabric = platform.eastWestFabric;
  site.racks = platform.racks;

  if (typeof raw.id === 'string' && raw.id) {
    site.id = raw.id;
  }
  if (typeof raw.createdAt === 'string') site.createdAt = raw.createdAt;
  if (typeof raw.updatedAt === 'string') site.updatedAt = raw.updatedAt;

  let rackMatrix: RackTypeMatrix | undefined;
  if (isRecord(raw.rackMatrix)) {
    rackMatrix = raw.rackMatrix as unknown as RackTypeMatrix;
  }

  return {
    site,
    rackMatrix,
    sourceId: typeof raw.id === 'string' ? raw.id : undefined,
    sourceSiteCode: site.siteCode || undefined,
  };
}

/**
 * Parse JSON text into one or more site imports.
 * Accepts:
 * - a SiteBod object
 * - { siteBod | site, rackMatrix? }
 * - { siteBods: SiteBod[] }
 * - AppStore-like { version, siteBods, rackMatrices? }
 * - SiteBod[]
 */
export function parseSiteBodImportJson(
  text: string,
  defaultTemplateId: string,
): ParseImportResult {
  const warnings: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON — paste or upload a SiteBoD / store export.');
  }

  const items: ParsedSiteImport[] = [];

  if (Array.isArray(parsed)) {
    for (const row of parsed) {
      items.push(normalizeSiteBod(row, defaultTemplateId));
    }
  } else if (isRecord(parsed)) {
    if (Array.isArray(parsed.siteBods)) {
      const matrices = Array.isArray(parsed.rackMatrices)
        ? (parsed.rackMatrices as RackTypeMatrix[])
        : [];
      for (const row of parsed.siteBods) {
        const item = normalizeSiteBod(row, defaultTemplateId);
        if (item.sourceId) {
          const match = matrices.find((m) => m.siteBodId === item.sourceId);
          if (match) item.rackMatrix = match;
        }
        items.push(item);
      }
      if (parsed.version != null && parsed.version !== 1) {
        warnings.push(
          `Store version ${String(parsed.version)} — imported siteBods only.`,
        );
      }
    } else if (isRecord(parsed.siteBod) || isRecord(parsed.site)) {
      const body = (parsed.siteBod ?? parsed.site) as Record<string, unknown>;
      const item = normalizeSiteBod(body, defaultTemplateId);
      if (isRecord(parsed.rackMatrix)) {
        item.rackMatrix = parsed.rackMatrix as unknown as RackTypeMatrix;
      }
      items.push(item);
    } else if (
      typeof parsed.name === 'string' ||
      typeof parsed.siteCode === 'string' ||
      typeof parsed.templateId === 'string'
    ) {
      items.push(normalizeSiteBod(parsed, defaultTemplateId));
    } else {
      throw new Error(
        'Unrecognized JSON shape. Expected a SiteBoD, { siteBod }, { siteBods }, or an array.',
      );
    }
  } else {
    throw new Error('JSON root must be an object or array.');
  }

  if (items.length === 0) {
    throw new Error('No site BoD records found in the JSON.');
  }

  for (const item of items) {
    if (!item.site.name && !item.site.siteCode) {
      warnings.push('A record is missing both name and siteCode.');
    }
    if (
      item.site.templateId &&
      item.site.templateId !== defaultTemplateId &&
      !item.site.templateId.startsWith('tmpl-')
    ) {
      // soft note only
    }
  }

  return { items, warnings };
}

export { scrapeIdentityFromMarkdown } from './siteBodDocument';

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
