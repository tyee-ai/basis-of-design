import {
  CANONICAL_MODULES,
  createSeedStore,
  defaultStandards,
  emptyRackMatrix,
} from '../data/seed';
import type {
  AppStore,
  BodTemplate,
  ProjectStandards,
  RackTypeMatrix,
  SiteBod,
} from '../types/models';

const STORAGE_KEY = 'bod-app-store-v1';

function migrateStandards(standards: ProjectStandards): ProjectStandards {
  const seeded = defaultStandards().cooling;
  return {
    ...standards,
    cooling: {
      ...seeded,
      ...standards.cooling,
      cduVendors: standards.cooling.cduVendors?.length
        ? standards.cooling.cduVendors
        : seeded.cduVendors,
      rdhxVendor: standards.cooling.rdhxVendor || seeded.rdhxVendor,
    },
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

function loadRaw(): AppStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedStore();
    const parsed = JSON.parse(raw) as AppStore;
    if (parsed.version !== 1) return createSeedStore();
    parsed.standards = migrateStandards(parsed.standards);
    parsed.templates = migrateTemplates(parsed.templates);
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
