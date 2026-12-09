import { DOCX_MIME } from './artifactBinary';
import { bodDocumentBytes } from './bodDocx';
import { buildBodDocument } from './bodOutput';
import { distributionFilename, distributionReportPdf } from './distributionDownload';
import { buildDistributionReport } from './distributionReport';
import type { CatalogItem, ProjectStandards, RackTypeMatrix, SiteBod } from '../types/models';

/** Files this app creates. Does not grant access to the rest of the person's Drive. */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export const DRIVE_FOLDER_NAME = 'Basis of Design';

/** Multipart upload from the browser. Larger files are refused before the request. */
const MULTIPART_LIMIT = 5 * 1024 * 1024;

const CLIENT_ID =
  /^[0-9A-Za-z][0-9A-Za-z._-]{0,120}\.apps\.googleusercontent\.com$/;

const FILE_ID = /^[A-Za-z0-9_-]{1,200}$/;

const DRIVE_LINK = /^https:\/\/(?:drive|docs)\.google\.com\//;

const NOT_CONFIGURED =
  'Google Drive is not set up on this server. Set BOD_GOOGLE_CLIENT_ID to the OAuth client id for this site and reload this page.';

const GIS_MESSAGE =
  'Google sign-in could not be loaded. This browser has to reach accounts.google.com before the files can be saved.';

export interface DriveFile {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface SavedDriveFile {
  name: string;
  url: string;
}

/** A Drive save that stopped after zero or more files were already stored. */
export class DriveSaveError extends Error {
  saved: SavedDriveFile[];

  constructor(message: string, saved: SavedDriveFile[]) {
    super(message);
    this.name = 'DriveSaveError';
    this.saved = saved;
  }
}

interface TokenResponse {
  access_token?: string;
  error?: string;
}

interface TokenClientConfig {
  client_id: string;
  scope: string;
  callback: (response: TokenResponse) => void;
  error_callback?: (error: { type?: string }) => void;
}

interface GoogleTokenClient {
  requestAccessToken: (override?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: TokenClientConfig) => GoogleTokenClient;
        };
      };
    };
  }
}

export function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function driveFileName(name: string): string {
  let flattened = '';
  for (const char of name) {
    flattened += char === '\\' || char === '/' || char.charCodeAt(0) === 0 ? ' ' : char;
  }
  const cleaned = flattened.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new Error('That file has no name, so it was not saved to Google Drive.');
  }
  return cleaned.slice(0, 180);
}

/** Multipart body for one Drive file. The file bytes stay binary. */
export function driveMultipart(
  metadata: Record<string, unknown>,
  bytes: Uint8Array,
  mimeType: string,
  boundary = `bod_${crypto.randomUUID().replace(/-/g, '')}`,
): { body: Uint8Array; contentType: string } {
  const head = new TextEncoder().encode(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
  );
  const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);
  return { body, contentType: `multipart/related; boundary=${boundary}` };
}

export async function buildSiteDriveFiles(
  site: SiteBod,
  rack: RackTypeMatrix | undefined,
  standards: ProjectStandards,
  catalog: CatalogItem[],
  templateName?: string,
): Promise<DriveFile[]> {
  const doc = buildBodDocument(site, rack);
  const report = buildDistributionReport(site, {
    templateName,
    rack,
    standards,
    catalog,
    keepEmpty: true,
  });
  return [
    {
      name: doc.filename,
      mimeType: DOCX_MIME,
      bytes: await bodDocumentBytes(doc),
    },
    {
      name: distributionFilename(report, 'pdf'),
      mimeType: 'application/pdf',
      bytes: await distributionReportPdf(report),
    },
  ];
}

function driveError(payload: unknown, status: number, token: string): Error {
  let detail = '';
  if (payload && typeof payload === 'object') {
    const error = (payload as { error?: unknown }).error;
    if (typeof error === 'string') detail = error.trim();
    else if (error && typeof error === 'object') {
      const message = (error as { message?: unknown }).message;
      if (typeof message === 'string') detail = message.trim();
    }
  }
  if (token) detail = detail.split(token).join('');
  detail = detail.replace(/Bearer\s+\S+/gi, '').trim();
  if (status === 401) {
    return new Error('Google sign-in expired before the save finished. Save again and sign in.');
  }
  if (status === 403) {
    return new Error(
      detail
        ? `That Google account cannot save these files. ${detail}`
        : 'That Google account cannot save these files.',
    );
  }
  return new Error(
    detail
      ? `Google Drive refused the save (${status}). ${detail}`
      : `Google Drive refused the save (${status}).`,
  );
}

async function readJson(res: Response, token: string): Promise<unknown> {
  const text = await res.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!res.ok) throw driveError(payload, res.status, token);
  return payload;
}

function authHeaders(token: string, contentType?: string): Headers {
  const headers = new Headers();
  headers.set('Authorization', `Bearer ${token}`);
  if (contentType) headers.set('Content-Type', contentType);
  return headers;
}

function asId(value: unknown): string {
  return typeof value === 'string' && FILE_ID.test(value) ? value : '';
}

function fileRows(payload: unknown): { id: string; name: string; webViewLink?: string }[] {
  if (!payload || typeof payload !== 'object') return [];
  const files = (payload as { files?: unknown }).files;
  if (!Array.isArray(files)) return [];
  const rows: { id: string; name: string; webViewLink?: string }[] = [];
  for (const item of files) {
    if (!item || typeof item !== 'object') continue;
    const row = item as { id?: unknown; name?: unknown; webViewLink?: string };
    const id = asId(row.id);
    if (!id) continue;
    rows.push({
      id,
      name: typeof row.name === 'string' ? row.name : '',
      webViewLink: row.webViewLink,
    });
  }
  return rows;
}

function viewLink(file: { id: string; webViewLink?: string }): string {
  if (file.webViewLink && DRIVE_LINK.test(file.webViewLink)) return file.webViewLink;
  return `https://drive.google.com/file/d/${file.id}/view`;
}

async function driveGet(
  fetchImpl: typeof fetch,
  token: string,
  query: string,
): Promise<{ id: string; name: string; webViewLink?: string }[]> {
  const params = new URLSearchParams({
    q: query,
    spaces: 'drive',
    fields: 'files(id,name,webViewLink)',
    pageSize: '10',
  });
  const res = await fetchImpl(`https://www.googleapis.com/drive/v3/files?${params}`, {
    method: 'GET',
    headers: authHeaders(token),
  });
  return fileRows(await readJson(res, token));
}

async function ensureFolder(fetchImpl: typeof fetch, token: string): Promise<string> {
  const query =
    `mimeType='application/vnd.google-apps.folder' and name='${escapeDriveQuery(DRIVE_FOLDER_NAME)}' and trashed=false`;
  const existing = await driveGet(fetchImpl, token, query);
  if (existing[0]) return existing[0].id;
  const res = await fetchImpl('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: authHeaders(token, 'application/json; charset=UTF-8'),
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = await readJson(res, token);
  const id = created && typeof created === 'object' ? asId((created as { id?: unknown }).id) : '';
  if (!id) throw new Error('Google Drive did not create the Basis of Design folder.');
  return id;
}

async function uploadOne(
  fetchImpl: typeof fetch,
  token: string,
  folderId: string,
  file: DriveFile,
): Promise<SavedDriveFile> {
  const name = driveFileName(file.name);
  if (file.bytes.byteLength > MULTIPART_LIMIT) {
    throw new Error(`${name} is over 5 MB, which is the limit for saving to Google Drive from this page.`);
  }
  const found = await driveGet(
    fetchImpl,
    token,
    `name='${escapeDriveQuery(name)}' and '${folderId}' in parents and trashed=false`,
  );
  const metadata: Record<string, unknown> = found[0] ? { name } : { name, parents: [folderId] };
  const { body, contentType } = driveMultipart(metadata, file.bytes, file.mimeType);
  const url = found[0]
    ? `https://www.googleapis.com/upload/drive/v3/files/${found[0].id}?uploadType=multipart&fields=id,name,webViewLink`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink';
  const res = await fetchImpl(url, {
    method: found[0] ? 'PATCH' : 'POST',
    headers: authHeaders(token, contentType),
    body: new Uint8Array(body),
  });
  const saved = await readJson(res, token);
  const id = saved && typeof saved === 'object' ? asId((saved as { id?: unknown }).id) : '';
  if (!id) throw new Error(`Google Drive did not save ${name}.`);
  const link = viewLink({
    id,
    webViewLink:
      saved && typeof saved === 'object'
        ? (saved as { webViewLink?: string }).webViewLink
        : undefined,
  });
  return { name, url: link };
}

/**
 * Create or replace each file in the Basis of Design folder of the signed-in account.
 * `token` is the access token from the Google sign-in that just completed.
 */
export async function uploadDriveFiles(
  token: string,
  files: DriveFile[],
  fetchImpl: typeof fetch = fetch,
): Promise<SavedDriveFile[]> {
  if (!token.trim()) throw new Error('Google did not sign you in, so the files were not saved.');
  for (const file of files) {
    const name = driveFileName(file.name);
    if (file.bytes.byteLength > MULTIPART_LIMIT) {
      throw new Error(
        `${name} is over 5 MB, which is the limit for saving to Google Drive from this page.`,
      );
    }
  }
  let folderId: string;
  try {
    folderId = await ensureFolder(fetchImpl, token);
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error('Could not reach Google Drive. Nothing was saved there.');
    }
    if (err instanceof Error) throw err;
    throw new Error('Could not reach Google Drive. Nothing was saved there.');
  }
  const saved: SavedDriveFile[] = [];
  for (const file of files) {
    try {
      saved.push(await uploadOne(fetchImpl, token, folderId, file));
    } catch (err) {
      const reason = err instanceof TypeError
        ? 'Could not reach Google Drive. Nothing new was saved after the last successful file.'
        : err instanceof Error
          ? err.message
          : 'Could not save to Google Drive.';
      const done = saved.length ? ` Already saved: ${saved.map((item) => item.name).join(', ')}.` : '';
      throw new DriveSaveError(`${reason}${done}`, saved);
    }
  }
  return saved;
}

let clientIdPromise: Promise<string> | null = null;
let cachedClientId = '';

export function cachedGoogleClientId(): string {
  return cachedClientId;
}

export function googleDriveSetupMessage(): string {
  return NOT_CONFIGURED;
}

export function googleSignInLoadMessage(): string {
  return GIS_MESSAGE;
}

export function loadGoogleClientId(): Promise<string> {
  if (!clientIdPromise) {
    clientIdPromise = fetchClientId().catch((err) => {
      clientIdPromise = null;
      throw err;
    });
  }
  return clientIdPromise;
}

async function fetchClientId(): Promise<string> {
  let res: Response;
  try {
    res = await fetch('/api/google-drive', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new Error('Could not reach this server to start Google sign-in.');
  }
  if (res.status === 401 && typeof window !== 'undefined') {
    const here = `${window.location.pathname}${window.location.search}`;
    window.location.assign(`/login?next=${encodeURIComponent(here)}`);
    return '';
  }
  if (!res.ok) throw new Error('Could not read the Google Drive setup on this server.');
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const raw =
    body && typeof body === 'object' && typeof (body as { clientId?: unknown }).clientId === 'string'
      ? (body as { clientId: string }).clientId
      : '';
  cachedClientId = CLIENT_ID.test(raw) ? raw : '';
  return cachedClientId;
}

let gisPromise: Promise<void> | null = null;

export function loadGoogleSignIn(): Promise<void> {
  if (typeof document === 'undefined') return Promise.reject(new Error(GIS_MESSAGE));
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = () => {
        if (window.google?.accounts?.oauth2) resolve();
        else {
          gisPromise = null;
          reject(new Error(GIS_MESSAGE));
        }
      };
      script.onerror = () => {
        gisPromise = null;
        reject(new Error(GIS_MESSAGE));
      };
      document.head.appendChild(script);
    });
  }
  return gisPromise;
}

export async function prepareGoogleDrive(): Promise<'ready' | 'unconfigured' | 'unavailable'> {
  const clientId = await loadGoogleClientId();
  if (!clientId) return 'unconfigured';
  try {
    await loadGoogleSignIn();
  } catch {
    return 'unavailable';
  }
  return 'ready';
}

let signInOpen = false;

function signInFailure(kind: string | undefined): string {
  if (kind === 'popup_closed') return 'Google sign-in was closed. Nothing was saved to Drive.';
  if (kind === 'popup_failed_to_open') {
    return 'The browser blocked Google sign-in. Allow popups for this site, then save again.';
  }
  if (kind === 'access_denied') return 'Google did not allow Drive access, so the files were not saved.';
  return 'Google did not sign you in, so the files were not saved.';
}

/**
 * Open Google's account chooser for the person who clicked save.
 * Call this from the click handler, before any await, so the browser allows the window.
 * The access token is not stored.
 */
export function requestGoogleSignIn(clientId: string): Promise<string> {
  const oauth = window.google?.accounts?.oauth2;
  if (!CLIENT_ID.test(clientId) || !oauth) return Promise.reject(new Error(GIS_MESSAGE));
  if (signInOpen) {
    return Promise.reject(
      new Error('Google sign-in is already open. Finish that window, then save again.'),
    );
  }
  signInOpen = true;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (run: () => void) => {
      if (settled) return;
      settled = true;
      signInOpen = false;
      run();
    };
    try {
      const client = oauth.initTokenClient({
        client_id: clientId,
        scope: DRIVE_FILE_SCOPE,
        callback: (response) => {
          finish(() => {
            if (response.access_token) resolve(response.access_token);
            else reject(new Error(signInFailure(response.error)));
          });
        },
        error_callback: (error) => {
          finish(() => reject(new Error(signInFailure(error?.type))));
        },
      });
      client.requestAccessToken({ prompt: 'select_account' });
    } catch {
      finish(() => reject(new Error('Google sign-in did not open.')));
    }
  });
}
