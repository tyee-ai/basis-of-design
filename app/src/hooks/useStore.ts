import { useCallback, useSyncExternalStore } from 'react';
import * as repo from '../storage/repository';
import type { AppStore } from '../types/models';

const STORAGE_KEY = 'bod-app-store-v1';
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function emit() {
  listeners.forEach((l) => l());
}

/** Persist seed on first visit so subsequent loads are stable. */
function ensureSeeded(): AppStore {
  if (typeof localStorage !== 'undefined' && !localStorage.getItem(STORAGE_KEY)) {
    return repo.resetStore();
  }
  return repo.getStore();
}

let cache: AppStore = ensureSeeded();

function refresh(): AppStore {
  cache = repo.getStore();
  emit();
  return cache;
}

export function useAppStore(): AppStore {
  return useSyncExternalStore(subscribe, () => cache, () => cache);
}

export function useStoreActions() {
  const run = useCallback(<T,>(fn: () => T): T => {
    const result = fn();
    refresh();
    return result;
  }, []);

  return {
    upsertTemplate: (input: Parameters<typeof repo.upsertTemplate>[0]) =>
      run(() => repo.upsertTemplate(input)),
    deleteTemplate: (id: string) => run(() => repo.deleteTemplate(id)),
    saveStandards: (s: Parameters<typeof repo.saveStandards>[0]) =>
      run(() => repo.saveStandards(s)),
    upsertSiteBod: (input: Parameters<typeof repo.upsertSiteBod>[0]) =>
      run(() => repo.upsertSiteBod(input)),
    importSiteBod: (input: Parameters<typeof repo.importSiteBod>[0]) =>
      run(() => repo.importSiteBod(input)),
    deleteSiteBod: (id: string) => run(() => repo.deleteSiteBod(id)),
    saveRackMatrix: (m: Parameters<typeof repo.saveRackMatrix>[0]) =>
      run(() => repo.saveRackMatrix(m)),
    resetStore: () => run(() => repo.resetStore()),
    exportJson: () => repo.exportStoreJson(),
    exportSiteBodJson: (id: string) => repo.exportSiteBodJson(id),
    importJson: (json: string) => run(() => repo.importStoreJson(json)),
  };
}
