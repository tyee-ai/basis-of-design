import { useCallback, useSyncExternalStore } from 'react';
import * as repo from '../storage/repository';
import type { AppStore } from '../types/models';

const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function emit() {
  listeners.forEach((l) => l());
}

let cache: AppStore = repo.getStore();

export interface SiteSyncState {
  ready: boolean;
  error: string | null;
}

let syncState: SiteSyncState = { ready: false, error: null };

function publish() {
  cache = repo.getStore();
  emit();
}

let hydrationStarted = false;

/** Load site BoDs and the equipment catalog after the session is confirmed. */
export function beginSiteHydration(): void {
  if (hydrationStarted) return;
  hydrationStarted = true;
  void repo.startHydration().then(
    () => {
      syncState = { ready: true, error: null };
      publish();
    },
    (err: unknown) => {
      syncState = {
        ready: true,
        error:
          err instanceof Error && err.message
            ? err.message
            : 'Could not load site BoDs from the server.',
      };
      publish();
    },
  );
}

export function useAppStore(): AppStore {
  return useSyncExternalStore(subscribe, () => cache, () => cache);
}

export function useSiteSync(): SiteSyncState {
  return useSyncExternalStore(subscribe, () => syncState, () => syncState);
}

export function useStoreActions() {
  const run = useCallback(<T,>(fn: () => T): T => {
    const result = fn();
    publish();
    return result;
  }, []);

  return {
    upsertTemplate: (input: Parameters<typeof repo.upsertTemplate>[0]) =>
      run(() => repo.upsertTemplate(input)),
    deleteTemplate: (id: string) => run(() => repo.deleteTemplate(id)),
    saveStandards: (s: Parameters<typeof repo.saveStandards>[0]) =>
      run(() => repo.saveStandards(s)),
    saveCatalog: async (items: Parameters<typeof repo.saveCatalog>[0]) => {
      const result = await repo.saveCatalog(items);
      publish();
      return result;
    },
    upsertSiteBod: async (input: Parameters<typeof repo.upsertSiteBod>[0]) => {
      const result = await repo.upsertSiteBod(input);
      publish();
      return result;
    },
    importSiteBod: async (input: Parameters<typeof repo.importSiteBod>[0]) => {
      const result = await repo.importSiteBod(input);
      publish();
      return result;
    },
    deleteSiteBod: async (id: string) => {
      await repo.deleteSiteBod(id);
      publish();
    },
    renameSiteBod: async (id: string, name: string) => {
      const result = await repo.renameSiteBod(id, name);
      publish();
      return result;
    },
    saveRackMatrix: async (m: Parameters<typeof repo.saveRackMatrix>[0]) => {
      const result = await repo.saveRackMatrix(m);
      publish();
      return result;
    },
    resetStore: () => run(() => repo.resetStore()),
    exportJson: () => repo.exportStoreJson(),
    exportSiteBodJson: (id: string) => repo.exportSiteBodJson(id),
    importJson: async (json: string) => {
      const result = await repo.importStoreJson(json);
      publish();
      return result;
    },
  };
}
