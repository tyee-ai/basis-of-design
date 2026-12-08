import type { CatalogItem, RackTypeMatrix, SiteBod } from '../types/models';

export interface SiteSnapshot {
  siteBods: SiteBod[];
  rackMatrices: RackTypeMatrix[];
  migrated?: boolean;
}

const NETWORK_ERROR =
  'Could not reach the site BoD server. Site BoDs are stored on this server and were not saved in this browser.';

const ERRORS: Record<string, string> = {
  not_found: 'That site BoD is not on the server.',
  artifact_too_large: 'That file is too large to store on the server.',
  artifact_base64_invalid: 'The Word file could not be stored.',
  body_too_large: 'That site BoD is too large to store on the server.',
  server_error: 'The site BoD server hit an error.',
  bad_site_id: 'That site id cannot be stored on the server.',
  approval_blocked_by_validation:
    'This site cannot be approved while validation failures remain.',
  approval_requires_name: 'Approval needs the name of the person who approved it.',
  approval_requires_time: 'Approval needs the time it was approved.',
  approval_requires_validation: 'Approval needs a validation result.',
  name_required: 'Enter a project name.',
  rename_invalid: 'That project name cannot be saved.',
  rename_target_exists: 'A stored file already uses that name.',
  catalog_must_be_list: 'The equipment catalog could not be saved.',
  catalog_item_invalid: 'An equipment catalog row is missing a part number or quantity.',
  unauthorized: 'Sign in required.',
  invalid_credentials: 'That username or password is not recognized.',
};

async function readBody(res: Response): Promise<Record<string, unknown>> {
  try {
    const data: unknown = await res.json();
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function fail(res: Response, body: Record<string, unknown>): Error {
  const code = typeof body.error === 'string' ? body.error : '';
  return new Error(ERRORS[code] || code || `Server request failed (${res.status})`);
}

function noteUnauthorized(res: Response): void {
  if (res.status !== 401 || typeof window === 'undefined') return;
  const here = `${window.location.pathname}${window.location.search}`;
  window.location.assign(`/login?next=${encodeURIComponent(here)}`);
}

async function request(
  path: string,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new Error(NETWORK_ERROR);
  }
  const body = await readBody(res);
  if (res.status === 401) noteUnauthorized(res);
  if (!res.ok) throw fail(res, body);
  return body;
}

function asSnapshot(body: Record<string, unknown>): SiteSnapshot {
  return {
    siteBods: Array.isArray(body.siteBods) ? (body.siteBods as SiteBod[]) : [],
    rackMatrices: Array.isArray(body.rackMatrices)
      ? (body.rackMatrices as RackTypeMatrix[])
      : [],
    migrated: typeof body.migrated === 'boolean' ? body.migrated : undefined,
  };
}

export async function fetchCatalog(): Promise<{ items: CatalogItem[] }> {
  const body = await request('/api/equipment-catalog');
  return {
    items: Array.isArray(body.items) ? (body.items as CatalogItem[]) : [],
  };
}

export async function putCatalog(items: CatalogItem[]): Promise<{ items: CatalogItem[] }> {
  const body = await request('/api/equipment-catalog', {
    method: 'PUT',
    body: JSON.stringify({ items }),
  });
  return {
    items: Array.isArray(body.items) ? (body.items as CatalogItem[]) : [],
  };
}

export async function fetchSiteBods(): Promise<SiteSnapshot> {
  return asSnapshot(await request('/api/site-bods'));
}

export async function putSiteBod(
  site: SiteBod,
  rackMatrix?: RackTypeMatrix,
): Promise<{ siteBod: SiteBod; rackMatrix: RackTypeMatrix | null }> {
  const body = await request(`/api/site-bods/${encodeURIComponent(site.id)}`, {
    method: 'PUT',
    body: JSON.stringify({
      siteBod: site,
      ...(rackMatrix ? { rackMatrix } : {}),
    }),
  });
  const siteBod = body.siteBod as SiteBod;
  const rack = (body.rackMatrix as RackTypeMatrix | null) ?? null;
  return { siteBod, rackMatrix: rack };
}

export async function putRackMatrix(matrix: RackTypeMatrix): Promise<RackTypeMatrix> {
  const body = await request(
    `/api/site-bods/${encodeURIComponent(matrix.siteBodId)}/rack`,
    {
      method: 'PUT',
      body: JSON.stringify({ rackMatrix: matrix }),
    },
  );
  return body.rackMatrix as RackTypeMatrix;
}

export async function deleteSiteBodApi(id: string): Promise<void> {
  await request(`/api/site-bods/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Save a new project name and drop the previous name from this site's stored files. */
export async function renameSiteBodApi(
  id: string,
  name: string,
): Promise<{ siteBod: SiteBod; rackMatrix: RackTypeMatrix | null }> {
  const body = await request(`/api/site-bods/${encodeURIComponent(id)}/rename`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  const siteBod = body.siteBod as SiteBod;
  const rack = (body.rackMatrix as RackTypeMatrix | null) ?? null;
  return { siteBod, rackMatrix: rack };
}

/** Upload this browser's local site BoDs. 409 means the server already has some. */
export async function migrateSiteBods(
  siteBods: SiteBod[],
  rackMatrices: RackTypeMatrix[],
): Promise<SiteSnapshot> {
  let res: Response;
  try {
    res = await fetch('/api/site-bods/migrate', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ siteBods, rackMatrices }),
    });
  } catch {
    throw new Error(NETWORK_ERROR);
  }
  const body = await readBody(res);
  if (res.status === 401) noteUnauthorized(res);
  if (res.status === 409) {
    return { ...asSnapshot(body), migrated: false };
  }
  if (!res.ok) throw fail(res, body);
  return { ...asSnapshot(body), migrated: true };
}

/** Download the original artifact bytes stored on the server. */
export async function downloadSiteArtifact(
  id: string,
  fallbackName: string,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api/site-bods/${encodeURIComponent(id)}/artifact`, {
      cache: 'no-store',
    });
  } catch {
    throw new Error(NETWORK_ERROR);
  }
  if (res.status === 401) noteUnauthorized(res);
  if (!res.ok) {
    throw new Error('Could not download the file from the server.');
  }
  const blob = await res.blob();
  const header = res.headers.get('Content-Disposition') ?? '';
  const match = /filename="([^"]*)"/.exec(header);
  const name = match?.[1] || fallbackName || 'artifact.bin';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.click();
  URL.revokeObjectURL(url);
}
