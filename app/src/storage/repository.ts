import { defaultCatalog, isQuantitySource } from '../data/catalog';
import { readSiteCoolingFields } from '../data/cooling';
import {
  blankEdgeNetwork,
  blankNetworkSwitchPlan,
  blankNetris,
  CANONICAL_MODULES,
  createSeedStore,
  defaultStandards,
  emptyRackMatrix,
} from '../data/seed';
import { evaluateSite } from '../lib/engineering';
import { migrateSitePlatform } from '../lib/gpuPlatform';
import { httpUrlField } from '../lib/httpUrl';
import { migrateSubnetVlans } from '../lib/subnetVlans';
import { migrateTransceivers } from '../lib/transceivers';
import { migrateStatus } from '../lib/revision';
import type {
  AppStore,
  BodTemplate,
  CatalogItem,
  EdgeNetworkPlan,
  EdgeScope,
  FeedSide,
  NetrisDeployment,
  NetrisPlan,
  NetworkSwitchPlan,
  ProjectStandards,
  RackPowerStandard,
  RackTypeMatrix,
  SiteBod,
  SiteValidation,
} from '../types/models';
import { EDGE_SCOPES, NETRIS_DEPLOYMENTS, OEM_ODM_OPTIONS, PROJECT_TYPES, RACK_ROLES, TARGET_USES } from '../types/models';
import * as api from './siteBodApi';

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

function countField(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function choiceField<T extends string>(value: unknown, allowed: readonly T[]): T | '' {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : '';
}

function migrateEdgeNetwork(raw: unknown): EdgeNetworkPlan {
  const blank = blankEdgeNetwork();
  if (!raw || typeof raw !== 'object') return blank;
  const row = raw as Partial<EdgeNetworkPlan>;
  return {
    scope: choiceField<EdgeScope>(row.scope, EDGE_SCOPES),
    role: textField(row.role),
    technology: textField(row.technology),
    topology: textField(row.topology),
    rackCount: countField(row.rackCount),
    notes: textField(row.notes),
  };
}

function migrateNetris(raw: unknown): NetrisPlan {
  const blank = blankNetris();
  if (!raw || typeof raw !== 'object') return blank;
  const row = raw as Partial<NetrisPlan>;
  return {
    scope: choiceField<EdgeScope>(row.scope, EDGE_SCOPES),
    version: textField(row.version),
    deployment: choiceField<NetrisDeployment>(row.deployment, NETRIS_DEPLOYMENTS),
    controllerCount: countField(row.controllerCount),
    softgateCount:
      typeof row.softgateCount === 'number' && Number.isFinite(row.softgateCount)
        ? row.softgateCount
        : null,
    placement: textField(row.placement),
    notes: textField(row.notes),
  };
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
    workflowNote:
      standards.workflowNote ===
      'Input modules → Foundation BoD → ARB → distribute to BoM, DCO, NViS, Internal'
        ? seeded.workflowNote
        : standards.workflowNote || seeded.workflowNote,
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

function migrateValidation(raw: unknown): SiteValidation {
  if (!raw || typeof raw !== 'object') return { checkedAt: '', failures: [] };
  const v = raw as { checkedAt?: unknown; failures?: unknown };
  const failures = Array.isArray(v.failures)
    ? v.failures.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const row = item as { id?: unknown; rule?: unknown; detail?: unknown };
        return [
          {
            id: textField(row.id),
            rule: textField(row.rule),
            detail: textField(row.detail),
          },
        ];
      })
    : [];
  return {
    checkedAt: textField(v.checkedAt),
    failures,
  };
}

function migrateSiteBods(siteBods: SiteBod[]): SiteBod[] {
  return siteBods.map((s) => {
    const record = s as SiteBod & {
      ipSubnet?: unknown;
      vlan?: unknown;
      subnetVlans?: unknown;
    };
    const { ipSubnet: legacySubnet, vlan: legacyVlan, ...rest } = record;
    const status = migrateStatus(s.status);
    const approvedBy = textField(s.approvedBy);
    const approvedAt = textField(s.approvedAt);
    const approved = status === 'approved' && approvedBy && approvedAt;
    const platform = migrateSitePlatform(s);
    const coolingMode = (['liquid', 'air', 'hybrid', 'rdhx'] as const).includes(
      s.coolingMode,
    )
      ? s.coolingMode
      : 'liquid';
    const cduChoices = ['in-rack', 'end-of-row', 'perimeter', 'none (air-only)'] as const;
    const cduTopology = (cduChoices as readonly string[]).includes(s.cduTopology)
      ? s.cduTopology
      : '';
    return {
      ...rest,
      ...platform,
      name: textField(s.name),
      preparedBy: textField(s.preparedBy),
      loginUser: textField(s.loginUser),
      projectType: choiceField(s.projectType, PROJECT_TYPES),
      projectDetail: textField(s.projectDetail),
      targetUse: choiceField(s.targetUse, TARGET_USES),
      rackElevation: httpUrlField(s.rackElevation),
      rackLayout: httpUrlField(s.rackLayout),
      p2pMatrix: httpUrlField(s.p2pMatrix),
      templateId: textField(s.templateId),
      siteCode: textField(s.siteCode),
      location: textField(s.location),
      gpuFamily: textField(s.gpuFamily),
      oemOdm: choiceField(s.oemOdm, OEM_ODM_OPTIONS),
      powerBudgetMw:
        typeof s.powerBudgetMw === 'number' && Number.isFinite(s.powerBudgetMw)
          ? s.powerBudgetMw
          : 0,
      coolingCapability:
        s.coolingCapability === 'liquid' ||
        s.coolingCapability === 'liquid/air' ||
        s.coolingCapability === 'air'
          ? s.coolingCapability
          : '',
      suCount: typeof s.suCount === 'number' && Number.isFinite(s.suCount) ? s.suCount : 0,
      suBaselineOverride: textField(s.suBaselineOverride),
      coolant: textField(s.coolant),
      notes: textField(s.notes),
      subnetVlans: migrateSubnetVlans(record.subnetVlans, {
        ipSubnet: legacySubnet,
        vlan: legacyVlan,
      }),
      coolingMode,
      cduTopology,
      ...readSiteCoolingFields(s),
      cpu: {
        notApplicable: s.cpu?.notApplicable === true,
        nodeCount:
          typeof s.cpu?.nodeCount === 'number' && Number.isFinite(s.cpu.nodeCount)
            ? s.cpu.nodeCount
            : 0,
        rackCount:
          typeof s.cpu?.rackCount === 'number' && Number.isFinite(s.cpu.rackCount)
            ? s.cpu.rackCount
            : 0,
        vendor: textField(s.cpu?.vendor),
        currentStandardVersion: textField(s.cpu?.currentStandardVersion),
        notes: textField(s.cpu?.notes),
      },
      storage: {
        notApplicable: s.storage?.notApplicable === true,
        nodeCount:
          typeof s.storage?.nodeCount === 'number' && Number.isFinite(s.storage.nodeCount)
            ? s.storage.nodeCount
            : 0,
        capacityPb:
          typeof s.storage?.capacityPb === 'number' && Number.isFinite(s.storage.capacityPb)
            ? s.storage.capacityPb
            : 0,
        rackCount:
          typeof s.storage?.rackCount === 'number' && Number.isFinite(s.storage.rackCount)
            ? s.storage.rackCount
            : 0,
        vendor: textField(s.storage?.vendor),
        currentStandardVersion: textField(s.storage?.currentStandardVersion),
        notes: textField(s.storage?.notes),
      },
      edgeNetwork: migrateEdgeNetwork(s.edgeNetwork),
      netris: migrateNetris(s.netris),
      northSouth: migrateSwitchPlan(s.northSouth),
      eastWest: migrateSwitchPlan(s.eastWest),
      management: migrateSwitchPlan(s.management),
      transceivers: migrateTransceivers(s.transceivers),
      status: approved ? 'approved' : status === 'approved' ? 'issued' : status,
      approvedBy: approved ? approvedBy : approvedBy,
      approvedAt: approved ? approvedAt : '',
      issuedAt: textField(s.issuedAt),
      sla: textField(s.sla),
      validation: migrateValidation(s.validation),
      artifactLink: s.artifactLink ?? '',
      artifactFileName: s.artifactFileName ?? '',
      artifactBody: s.artifactBody ?? '',
      artifactBinaryBase64: s.artifactBinaryBase64 ?? '',
      artifactMimeType: s.artifactMimeType ?? '',
    };
  });
}

function parseCatalog(items: unknown): CatalogItem[] {
  if (!Array.isArray(items)) return [];
  const rows: CatalogItem[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const source = textField(row.quantitySource);
    if (!isQuantitySource(source)) continue;
    const id = textField(row.id);
    if (!id) continue;
    rows.push({
      id,
      role: textField(row.role),
      partNumber: textField(row.partNumber),
      description: textField(row.description),
      quantitySource: source,
    });
  }
  return rows;
}

function browserStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** Standards and templates. Site BoDs are not part of this slice. */
interface LocalSlice {
  version: 1;
  standards: ProjectStandards;
  templates: BodTemplate[];
}

function readLegacy(): AppStore {
  const storage = browserStorage();
  if (!storage) return createSeedStore();
  try {
    const raw = storage.getItem(STORAGE_KEY);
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

let local: LocalSlice;
/**
 * Site BoDs found in localStorage on this page load. Kept only until the
 * server has accepted them (or already had records). Saves of standards
 * rewrite localStorage, so this copy is included until then and not dropped
 * on a failed upload.
 */
let legacyPending: { siteBods: SiteBod[]; rackMatrices: RackTypeMatrix[] } | null;

let serverSites: SiteBod[] = [];
let serverRacks: RackTypeMatrix[] = [];
let catalogItems: CatalogItem[] = defaultCatalog();

function persistLocal(): void {
  const storage = browserStorage();
  if (!storage) return;
  const payload: AppStore = {
    version: 1,
    standards: local.standards,
    templates: local.templates,
    siteBods: legacyPending?.siteBods ?? [],
    rackMatrices: legacyPending?.rackMatrices ?? [],
    catalog: [],
  };
  storage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

function dropLegacy(): void {
  if (!legacyPending) return;
  legacyPending = null;
  persistLocal();
}

function initLocal(): void {
  const storage = browserStorage();
  const hadKey = Boolean(storage?.getItem(STORAGE_KEY));
  const parsed = readLegacy();
  local = {
    version: 1,
    standards: parsed.standards,
    templates: parsed.templates,
  };
  legacyPending =
    hadKey && parsed.siteBods.length > 0
      ? { siteBods: parsed.siteBods, rackMatrices: parsed.rackMatrices }
      : null;
  if (!hadKey) persistLocal();
}

initLocal();

function applySnapshot(snap: { siteBods: SiteBod[]; rackMatrices: RackTypeMatrix[] }): void {
  serverSites = migrateSiteBods(snap.siteBods ?? []);
  serverRacks = snap.rackMatrices ?? [];
}

function remember(saved: {
  siteBod: SiteBod;
  rackMatrix: RackTypeMatrix | null;
}): SiteBod {
  const site = migrateSiteBods([saved.siteBod])[0];
  const idx = serverSites.findIndex((s) => s.id === site.id);
  serverSites =
    idx >= 0
      ? serverSites.map((s) => (s.id === site.id ? site : s))
      : [...serverSites, site];
  if (saved.rackMatrix) {
    const rack = { ...saved.rackMatrix, siteBodId: site.id };
    const has = serverRacks.some((m) => m.siteBodId === site.id);
    serverRacks = has
      ? serverRacks.map((m) => (m.siteBodId === site.id ? rack : m))
      : [...serverRacks, rack];
  } else {
    serverRacks = serverRacks.filter((m) => m.siteBodId !== site.id);
  }
  return site;
}

let hydration: Promise<void> | null = null;

/**
 * Load site BoDs from the server. If this browser still has site BoDs in
 * localStorage and the server has none, upload them once.
 */
export function startHydration(): Promise<void> {
  if (!hydration) {
    hydration = hydrate().catch((err) => {
      hydration = null;
      throw err;
    });
  }
  return hydration;
}

async function hydrate(): Promise<void> {
  const remote = await api.fetchSiteBods();
  const legacy = legacyPending;
  if (remote.siteBods.length === 0 && legacy && legacy.siteBods.length > 0) {
    const migrated = await api.migrateSiteBods(legacy.siteBods, legacy.rackMatrices);
    applySnapshot(migrated);
  } else {
    applySnapshot(remote);
  }
  try {
    const catalog = await api.fetchCatalog();
    if (catalog.items.length === 0) {
      catalogItems = defaultCatalog();
      const saved = await api.putCatalog(catalogItems);
      catalogItems = parseCatalog(saved.items);
      if (!catalogItems.length) catalogItems = defaultCatalog();
    } else {
      catalogItems = parseCatalog(catalog.items);
    }
  } catch {
    catalogItems = defaultCatalog();
  }
  // Server answered. It is the source of truth; stop keeping site BoDs in localStorage.
  dropLegacy();
}

async function commitSite(
  site: SiteBod,
  rack: RackTypeMatrix | undefined,
): Promise<SiteBod> {
  await startHydration();
  const saved = await api.putSiteBod(site, rack);
  return remember(saved);
}

export function getStore(): AppStore {
  return {
    version: 1,
    standards: local.standards,
    templates: local.templates,
    siteBods: serverSites,
    rackMatrices: serverRacks,
    catalog: catalogItems,
  };
}

export function resetStore(): AppStore {
  const seeded = createSeedStore();
  local = {
    version: 1,
    standards: seeded.standards,
    templates: seeded.templates,
  };
  persistLocal();
  return getStore();
}

export function exportStoreJson(): string {
  return JSON.stringify(getStore(), null, 2);
}

export async function importStoreJson(json: string): Promise<AppStore> {
  const parsed = JSON.parse(json) as AppStore;
  if (parsed.version !== 1) throw new Error('Unsupported store version');
  local = {
    version: 1,
    standards: migrateStandards(parsed.standards),
    templates: migrateTemplates(parsed.templates ?? []),
  };
  persistLocal();
  await startHydration();
  const sites = migrateSiteBods(parsed.siteBods ?? []);
  for (const site of sites) {
    const rack = (parsed.rackMatrices ?? []).find((m) => m.siteBodId === site.id);
    await commitSite(site, rack);
  }
  return getStore();
}

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export function listTemplates(): BodTemplate[] {
  return local.templates;
}

export function getTemplate(id: string): BodTemplate | undefined {
  return local.templates.find((t) => t.id === id);
}

export function upsertTemplate(
  input: Omit<BodTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): BodTemplate {
  const now = new Date().toISOString();
  if (input.id) {
    const idx = local.templates.findIndex((t) => t.id === input.id);
    if (idx >= 0) {
      const updated: BodTemplate = {
        ...local.templates[idx],
        ...input,
        id: input.id,
        updatedAt: now,
      };
      local = {
        ...local,
        templates: local.templates.map((t, i) => (i === idx ? updated : t)),
      };
      persistLocal();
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
  local = { ...local, templates: [...local.templates, created] };
  persistLocal();
  return created;
}

export function deleteTemplate(id: string): void {
  local = { ...local, templates: local.templates.filter((t) => t.id !== id) };
  persistLocal();
}

export function getStandards(): ProjectStandards {
  return local.standards;
}

export function saveStandards(standards: ProjectStandards): ProjectStandards {
  const next = { ...standards, updatedAt: new Date().toISOString() };
  local = { ...local, standards: next };
  persistLocal();
  return next;
}

export function listSiteBods(): SiteBod[] {
  return serverSites;
}

export function getSiteBod(id: string): SiteBod | undefined {
  return serverSites.find((s) => s.id === id);
}

function withValidation(site: SiteBod, now: string): SiteBod {
  const report = evaluateSite(site, local.standards, catalogItems);
  return {
    ...site,
    validation: { checkedAt: now, failures: report.failures },
  };
}

export async function upsertSiteBod(
  input: Omit<SiteBod, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<SiteBod> {
  await startHydration();
  const now = new Date().toISOString();
  if (input.id) {
    const prev = serverSites.find((s) => s.id === input.id);
    if (prev) {
      const updated = withValidation(
        {
          ...prev,
          ...input,
          id: input.id,
          updatedAt: now,
        },
        now,
      );
      if (updated.status === 'approved' && updated.validation.failures.length > 0) {
        throw new Error(
          'This site cannot be approved while validation failures remain.',
        );
      }
      const rack = serverRacks.find((m) => m.siteBodId === updated.id);
      return commitSite(updated, rack);
    }
  }
  const created = withValidation(
    {
      ...input,
      id: uid('bod'),
      createdAt: now,
      updatedAt: now,
    },
    now,
  );
  if (created.status === 'approved' && created.validation.failures.length > 0) {
    throw new Error('This site cannot be approved while validation failures remain.');
  }
  const rack = emptyRackMatrix(
    created.id,
    created.siteCode || created.name,
    created.gpuFamily,
  );
  return commitSite(created, rack);
}

export async function saveCatalog(items: CatalogItem[]): Promise<CatalogItem[]> {
  await startHydration();
  const cleaned = parseCatalog(items);
  const saved = await api.putCatalog(cleaned);
  catalogItems = parseCatalog(saved.items);
  return catalogItems;
}

export async function deleteSiteBod(id: string): Promise<void> {
  await startHydration();
  await api.deleteSiteBodApi(id);
  serverSites = serverSites.filter((s) => s.id !== id);
  serverRacks = serverRacks.filter((m) => m.siteBodId !== id);
}

export async function renameSiteBod(id: string, name: string): Promise<SiteBod> {
  await startHydration();
  const saved = await api.renameSiteBodApi(id, name);
  return remember(saved);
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
 * Add an existing site BoD (JSON import, Word/Markdown artifact, or register form).
 * Default mode always creates a new id so imports do not clobber silently.
 */
export async function importSiteBod(input: ImportSiteBodInput): Promise<SiteBod> {
  await startHydration();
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
    if (serverSites.some((s) => s.id === sourceId)) targetId = sourceId;
  } else if (mode === 'overwrite-by-site-code' && fields.siteCode) {
    const match = serverSites.find(
      (s) => s.siteCode.toLowerCase() === fields.siteCode.toLowerCase(),
    );
    if (match) targetId = match.id;
  }

  if (targetId) {
    const prev = serverSites.find((s) => s.id === targetId);
    if (!prev) throw new Error('Site BoD not found on the server.');
    const updated = withValidation(
      {
        ...prev,
        ...fields,
        id: targetId,
        createdAt: prev.createdAt,
        updatedAt: now,
      },
      now,
    );
    if (updated.status === 'approved' && updated.validation.failures.length > 0) {
      throw new Error(
        'This site cannot be approved while validation failures remain.',
      );
    }
    let rack: RackTypeMatrix | undefined;
    if (input.rackMatrix) {
      rack = {
        ...input.rackMatrix,
        id: input.rackMatrix.id || `rack-${updated.id}`,
        siteBodId: updated.id,
        siteLabel: input.rackMatrix.siteLabel || updated.siteCode || updated.name,
        gpuFamilyLabel: input.rackMatrix.gpuFamilyLabel || updated.gpuFamily,
        updatedAt: now,
      };
    }
    return commitSite(updated, rack);
  }

  const created = withValidation(
    {
      ...fields,
      id: uid('bod'),
      createdAt: sourceCreated || now,
      updatedAt: now,
    },
    now,
  );
  if (created.status === 'approved' && created.validation.failures.length > 0) {
    throw new Error('This site cannot be approved while validation failures remain.');
  }
  const rack: RackTypeMatrix = input.rackMatrix
    ? {
        ...input.rackMatrix,
        id: `rack-${created.id}`,
        siteBodId: created.id,
        siteLabel: input.rackMatrix.siteLabel || created.siteCode || created.name,
        gpuFamilyLabel: input.rackMatrix.gpuFamilyLabel || created.gpuFamily,
        updatedAt: now,
      }
    : emptyRackMatrix(created.id, created.siteCode || created.name, created.gpuFamily);
  return commitSite(created, rack);
}

/** Single-site export matching the import shape (plus optional rack matrix). */
export function exportSiteBodJson(id: string): string {
  const site = serverSites.find((s) => s.id === id);
  if (!site) throw new Error('Site BoD not found');
  const rackMatrix = serverRacks.find((m) => m.siteBodId === id);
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
  return serverRacks;
}

export function getRackMatrixBySite(siteBodId: string): RackTypeMatrix | undefined {
  return serverRacks.find((m) => m.siteBodId === siteBodId);
}

export async function saveRackMatrix(matrix: RackTypeMatrix): Promise<RackTypeMatrix> {
  await startHydration();
  const updated = { ...matrix, updatedAt: new Date().toISOString() };
  const saved = await api.putRackMatrix(updated);
  const has = serverRacks.some((m) => m.siteBodId === saved.siteBodId);
  serverRacks = has
    ? serverRacks.map((m) => (m.siteBodId === saved.siteBodId ? saved : m))
    : [...serverRacks, saved];
  return saved;
}
