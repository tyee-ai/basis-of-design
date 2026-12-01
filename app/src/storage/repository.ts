import {
  blankNetworkSwitchPlan,
  CANONICAL_MODULES,
  createSeedStore,
  defaultStandards,
  emptyRackMatrix,
} from '../data/seed';
import type {
  AppStore,
  BodTemplate,
  FeedSide,
  NetworkSwitchPlan,
  ProjectStandards,
  RackPowerStandard,
  RackTypeMatrix,
  SiteBod,
} from '../types/models';
import { RACK_ROLES } from '../types/models';

const STORAGE_KEY = 'bod-app-store-v1';

/** Legacy single-count plan → leaf/spine/super-spine counts. */
function migrateSwitchPlan(raw: unknown): NetworkSwitchPlan {
  const blank = blankNetworkSwitchPlan();
  if (!raw || typeof raw !== 'object') return blank;
  const r = raw as Record<string, unknown>;
  const asCount = (v: unknown, fallback = 0): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  const legacyCount = asCount(r.count, 0);
  return {
    leafCount: asCount(r.leafCount, legacyCount),
    spineCount: asCount(r.spineCount, 0),
    superSpineCount: asCount(r.superSpineCount, 0),
    manufacturer:
      typeof r.manufacturer === 'string' ? r.manufacturer : blank.manufacturer,
    model: typeof r.model === 'string' ? r.model : blank.model,
    type: typeof r.type === 'string' ? r.type : blank.type,
    notes: typeof r.notes === 'string' ? r.notes : blank.notes,
  };
}

function textField(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Top / bottom, or blank when an older store has no side yet. */
function feedSideField(value: unknown): FeedSide {
  if (typeof value !== 'string') return '';
  const side = value.trim().toLowerCase();
  if (side === 'top' || side === 'bottom') return side;
  return '';
}

/**
 * Missing power table (older stores) gets the five placeholder rows.
 * A saved array is kept. Whip length and connector types added after the
 * first Power section default to empty strings when those keys are absent.
 */
function migratePowerRacks(
  raw: unknown,
  seeded: RackPowerStandard[],
): RackPowerStandard[] {
  if (!Array.isArray(raw)) return seeded.map((row) => ({ ...row }));
  return raw.map((item) => {
    const row =
      item && typeof item === 'object'
        ? (item as Record<string, unknown>)
        : {};
    return {
      rackType: textField(row.rackType),
      voltage: textField(row.voltage),
      amps: textField(row.amps),
      whipLength: textField(row.whipLength),
      pdu: textField(row.pdu),
      pduConnectorType: textField(row.pduConnectorType),
      powerShelf: textField(row.powerShelf),
      powerShelfConnectorType: textField(row.powerShelfConnectorType),
    };
  });
}

function migrateStandards(standards: ProjectStandards): ProjectStandards {
  const seeded = defaultStandards();
  const coolingSeed = seeded.cooling;
  const plane = standards.planeNaming ?? seeded.planeNaming;
  const legacyFrontEnd =
    plane.frontEnd === 'Front-end (North-South)' ||
    plane.frontEnd === 'Front-end' ||
    plane.frontEnd === 'Front End' ||
    plane.frontEnd === 'Front-end (N-S)';
  return {
    ...standards,
    planeNaming: {
      ...seeded.planeNaming,
      ...plane,
      frontEnd: legacyFrontEnd ? seeded.planeNaming.frontEnd : plane.frontEnd,
    },
    rackRoles: RACK_ROLES.map((r) => r.label),
    cooling: {
      ...coolingSeed,
      ...standards.cooling,
      cduVendors: standards.cooling.cduVendors?.length
        ? standards.cooling.cduVendors
        : coolingSeed.cduVendors,
      rdhxVendor: standards.cooling.rdhxVendor || coolingSeed.rdhxVendor,
      // Older stores omit hose / feed fields. Blank them; do not replace vendors.
      cduConnectorValveType: textField(standards.cooling.cduConnectorValveType),
      cduHoseLength: textField(standards.cooling.cduHoseLength),
      cduHoseDiameter: textField(standards.cooling.cduHoseDiameter),
      cduConnection: feedSideField(standards.cooling.cduConnection),
      rdhxConnectorType: textField(standards.cooling.rdhxConnectorType),
      rdhxLiquidFeed: feedSideField(standards.cooling.rdhxLiquidFeed),
      rdhxPowerFeed: feedSideField(standards.cooling.rdhxPowerFeed),
    },
    powerRacks: migratePowerRacks(standards.powerRacks, seeded.powerRacks),
  };
}

/** Keep seeded template module labels/descriptions current (e.g. CPU Node 2.0). */
function migrateTemplates(templates: BodTemplate[]): BodTemplate[] {
  return templates.map((t) => {
    if (!t.seeded) return t;
    return {
      ...t,
      modules: CANONICAL_MODULES,
      description:
        'Vendor-neutral fill-in-the-blank foundation + modules (00–06), seeded from docs/bod-template. Open modules (including CPU Node 2.0) from the template detail page.',
    };
  });
}

function migrateSiteBods(siteBods: SiteBod[]): SiteBod[] {
  return siteBods.map((s) => ({
    ...s,
    northSouth: migrateSwitchPlan(s.northSouth),
    eastWest: migrateSwitchPlan(s.eastWest),
    artifactLink: s.artifactLink ?? '',
    artifactFileName: s.artifactFileName ?? '',
    artifactBody: s.artifactBody ?? '',
    artifactBinaryBase64: s.artifactBinaryBase64 ?? '',
    artifactMimeType: s.artifactMimeType ?? '',
  }));
}

function loadRaw(): AppStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedStore();
    const parsed = JSON.parse(raw) as AppStore;
    if (parsed.version !== 1) return createSeedStore();
    parsed.standards = migrateStandards(parsed.standards);
    parsed.templates = migrateTemplates(parsed.templates);
    parsed.siteBods = migrateSiteBods(parsed.siteBods ?? []);
    parsed.rackMatrices = parsed.rackMatrices ?? [];
    return parsed;
  } catch {
    return createSeedStore();
  }
}

function save(store: AppStore): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

export function getStore(): AppStore {
  return loadRaw();
}

export function resetStore(): AppStore {
  const seeded = createSeedStore();
  save(seeded);
  return seeded;
}

export function exportStoreJson(): string {
  return JSON.stringify(loadRaw(), null, 2);
}

export function importStoreJson(json: string): AppStore {
  const parsed = JSON.parse(json) as AppStore;
  if (parsed.version !== 1) throw new Error('Unsupported store version');
  save(parsed);
  return parsed;
}

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export function listTemplates(): BodTemplate[] {
  return loadRaw().templates;
}

export function getTemplate(id: string): BodTemplate | undefined {
  return loadRaw().templates.find((t) => t.id === id);
}

export function upsertTemplate(
  input: Omit<BodTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): BodTemplate {
  const store = loadRaw();
  const now = new Date().toISOString();
  if (input.id) {
    const idx = store.templates.findIndex((t) => t.id === input.id);
    if (idx >= 0) {
      const updated: BodTemplate = {
        ...store.templates[idx],
        ...input,
        id: input.id,
        updatedAt: now,
      };
      store.templates[idx] = updated;
      save(store);
      return updated;
    }
  }
  const created: BodTemplate = {
    id: uid('tmpl'),
    name: input.name,
    description: input.description,
    version: input.version,
    modules: input.modules,
    seeded: input.seeded,
    createdAt: now,
    updatedAt: now,
  };
  store.templates.push(created);
  save(store);
  return created;
}

export function deleteTemplate(id: string): void {
  const store = loadRaw();
  store.templates = store.templates.filter((t) => t.id !== id);
  save(store);
}

export function getStandards(): ProjectStandards {
  return loadRaw().standards;
}

export function saveStandards(standards: ProjectStandards): ProjectStandards {
  const store = loadRaw();
  store.standards = { ...standards, updatedAt: new Date().toISOString() };
  save(store);
  return store.standards;
}

export function listSiteBods(): SiteBod[] {
  return loadRaw().siteBods;
}

export function getSiteBod(id: string): SiteBod | undefined {
  return loadRaw().siteBods.find((s) => s.id === id);
}

export function upsertSiteBod(
  input: Omit<SiteBod, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): SiteBod {
  const store = loadRaw();
  const now = new Date().toISOString();
  if (input.id) {
    const idx = store.siteBods.findIndex((s) => s.id === input.id);
    if (idx >= 0) {
      const updated: SiteBod = {
        ...store.siteBods[idx],
        ...input,
        id: input.id,
        updatedAt: now,
      };
      store.siteBods[idx] = updated;
      save(store);
      return updated;
    }
  }
  const created: SiteBod = {
    ...input,
    id: uid('bod'),
    createdAt: now,
    updatedAt: now,
  };
  store.siteBods.push(created);
  // Ensure a rack matrix exists for the new site
  if (!store.rackMatrices.some((m) => m.siteBodId === created.id)) {
    store.rackMatrices.push(
      emptyRackMatrix(
        created.id,
        created.siteCode || created.name,
        created.gpuFamily,
      ),
    );
  }
  save(store);
  return created;
}

export function deleteSiteBod(id: string): void {
  const store = loadRaw();
  store.siteBods = store.siteBods.filter((s) => s.id !== id);
  store.rackMatrices = store.rackMatrices.filter((m) => m.siteBodId !== id);
  save(store);
}

export type ImportSiteMode = 'always-new' | 'overwrite-by-id' | 'overwrite-by-site-code';

export interface ImportSiteBodInput {
  site: Omit<SiteBod, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdAt?: string;
    updatedAt?: string;
  };
  rackMatrix?: RackTypeMatrix;
  mode?: ImportSiteMode;
}

/**
 * Add an existing site BoD into the store (from JSON import or register form).
 * Default mode always creates a new id so LAN imports do not clobber silently.
 */
export function importSiteBod(input: ImportSiteBodInput): SiteBod {
  const store = loadRaw();
  const now = new Date().toISOString();
  const mode = input.mode ?? 'always-new';

  const {
    id: sourceId,
    createdAt: sourceCreated,
    updatedAt: _sourceUpdated,
    ...fields
  } = input.site;

  let targetId: string | undefined;
  if (mode === 'overwrite-by-id' && sourceId) {
    const idx = store.siteBods.findIndex((s) => s.id === sourceId);
    if (idx >= 0) targetId = sourceId;
  } else if (mode === 'overwrite-by-site-code' && fields.siteCode) {
    const match = store.siteBods.find(
      (s) => s.siteCode.toLowerCase() === fields.siteCode.toLowerCase(),
    );
    if (match) targetId = match.id;
  }

  if (targetId) {
    const idx = store.siteBods.findIndex((s) => s.id === targetId);
    const prev = store.siteBods[idx];
    const updated: SiteBod = {
      ...prev,
      ...fields,
      id: targetId,
      createdAt: prev.createdAt,
      updatedAt: now,
    };
    store.siteBods[idx] = updated;
    if (input.rackMatrix) {
      const matrix: RackTypeMatrix = {
        ...input.rackMatrix,
        id: input.rackMatrix.id || `rack-${updated.id}`,
        siteBodId: updated.id,
        siteLabel:
          input.rackMatrix.siteLabel ||
          updated.siteCode ||
          updated.name,
        gpuFamilyLabel:
          input.rackMatrix.gpuFamilyLabel || updated.gpuFamily,
        updatedAt: now,
      };
      const mIdx = store.rackMatrices.findIndex(
        (m) => m.siteBodId === updated.id,
      );
      if (mIdx >= 0) store.rackMatrices[mIdx] = matrix;
      else store.rackMatrices.push(matrix);
    }
    save(store);
    return updated;
  }

  const created: SiteBod = {
    ...fields,
    id: uid('bod'),
    createdAt: sourceCreated || now,
    updatedAt: now,
  };
  store.siteBods.push(created);

  if (input.rackMatrix) {
    store.rackMatrices.push({
      ...input.rackMatrix,
      id: `rack-${created.id}`,
      siteBodId: created.id,
      siteLabel:
        input.rackMatrix.siteLabel || created.siteCode || created.name,
      gpuFamilyLabel:
        input.rackMatrix.gpuFamilyLabel || created.gpuFamily,
      updatedAt: now,
    });
  } else if (!store.rackMatrices.some((m) => m.siteBodId === created.id)) {
    store.rackMatrices.push(
      emptyRackMatrix(
        created.id,
        created.siteCode || created.name,
        created.gpuFamily,
      ),
    );
  }

  save(store);
  return created;
}

/** Single-site export matching the import shape (plus optional rack matrix). */
export function exportSiteBodJson(id: string): string {
  const store = loadRaw();
  const site = store.siteBods.find((s) => s.id === id);
  if (!site) throw new Error('Site BoD not found');
  const rackMatrix = store.rackMatrices.find((m) => m.siteBodId === id);
  return JSON.stringify(
    {
      siteBod: site,
      ...(rackMatrix ? { rackMatrix } : {}),
    },
    null,
    2,
  );
}

export function listRackMatrices(): RackTypeMatrix[] {
  return loadRaw().rackMatrices;
}

export function getRackMatrixBySite(siteBodId: string): RackTypeMatrix | undefined {
  return loadRaw().rackMatrices.find((m) => m.siteBodId === siteBodId);
}

export function saveRackMatrix(matrix: RackTypeMatrix): RackTypeMatrix {
  const store = loadRaw();
  const updated = { ...matrix, updatedAt: new Date().toISOString() };
  const idx = store.rackMatrices.findIndex((m) => m.id === matrix.id);
  if (idx >= 0) store.rackMatrices[idx] = updated;
  else store.rackMatrices.push(updated);
  save(store);
  return updated;
}
