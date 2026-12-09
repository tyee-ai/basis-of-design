import {
  driveFileName,
  driveMultipart,
  escapeDriveQuery,
  uploadDriveFiles,
  type DriveFile,
} from '../src/lib/googleDrive';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function eq(actual: string, expected: string, label: string) {
  if (actual !== expected) {
    throw new Error(`${label}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
  }
}

eq(escapeDriveQuery("O'Hare\\BoD"), "O\\'Hare\\\\BoD", 'drive query escapes quotes and slashes');
eq(driveFileName('Harbor Hall.pdf'), 'Harbor Hall.pdf', 'plain name');
eq(driveFileName('a/b\\c.pdf'), 'a b c.pdf', 'slashes become spaces');

const token = 'ya29.SECRET-TOKEN';
const pdf = new TextEncoder().encode('%PDF-1.4 test');
const docx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x2a]);
const files: DriveFile[] = [
  {
    name: "O'Hare-basis-of-design.docx",
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes: docx,
  },
  { name: "O'Hare-distribution-report.pdf", mimeType: 'application/pdf', bytes: pdf },
];

const stored = new Map<string, { id: string; bytes: Uint8Array }>();
let folderId = '';
const calls: { url: string; method: string; authorization: string }[] = [];

const fetchImpl: typeof fetch = async (input, init) => {
  const url = String(input);
  const method = init?.method ?? 'GET';
  const headers = new Headers(init?.headers);
  const authorization = headers.get('Authorization') ?? '';
  calls.push({ url, method, authorization });
  assert(!url.includes(token), 'token stays out of the URL');
  assert(authorization === `Bearer ${token}`, 'token is the Authorization header');

  if (method === 'GET') {
    const query = new URL(url).searchParams.get('q') ?? '';
    if (query.includes('application/vnd.google-apps.folder')) {
      return Response.json({
        files: folderId ? [{ id: folderId, name: 'Basis of Design' }] : [],
      });
    }
    const name = query.match(/name='((?:\\'|[^'])*)'/)?.[1]?.replace(/\\'/g, "'") ?? '';
    const hit = stored.get(name);
    return Response.json({ files: hit ? [{ id: hit.id, name }] : [] });
  }

  if (url.startsWith('https://www.googleapis.com/drive/v3/files')) {
    folderId = 'folder_1';
    const body = JSON.parse(String(init?.body));
    eq(body.name, 'Basis of Design', 'folder name');
    eq(body.mimeType, 'application/vnd.google-apps.folder', 'folder mime');
    return Response.json({ id: folderId, name: body.name });
  }

  const raw = init?.body;
  assert(raw instanceof Uint8Array, 'upload body is bytes');
  const text = new TextDecoder().decode(raw);
  assert(text.includes("O'Hare-basis-of-design.docx") || text.includes("O'Hare-distribution-report.pdf"), 'metadata names the file');
  const name = text.includes('.pdf') ? "O'Hare-distribution-report.pdf" : "O'Hare-basis-of-design.docx";
  const payload = name.endsWith('.pdf') ? pdf : docx;
  const head = raw.indexOf(payload[0]);
  assert(head > 0, 'payload is in the multipart body');
  assert(
    raw.slice(head, head + payload.length).every((byte, index) => byte === payload[index]),
    'payload bytes are unchanged',
  );
  const id = method === 'PATCH' ? url.split('/files/')[1]?.split('?')[0] : `file_${stored.size + 1}`;
  assert(id, 'upload has a file id');
  stored.set(name, { id: id ?? '', bytes: raw });
  return Response.json({
    id,
    name,
    webViewLink: `https://drive.google.com/file/d/${id}/view`,
  });
};

const first = await uploadDriveFiles(token, files, fetchImpl);
eq(first.length.toString(), '2', 'two files');
eq(first[0].name, "O'Hare-basis-of-design.docx", 'docx name');
eq(first[1].name, "O'Hare-distribution-report.pdf", 'pdf name');
assert(first[0].url.startsWith('https://drive.google.com/file/d/'), 'drive link');
assert(calls.some((call) => call.method === 'POST' && call.url.includes('uploadType=multipart')), 'creates files');
assert(calls.some((call) => call.url.includes("O\\'Hare") || call.url.includes("O%5C'Hare") || call.url.includes("O%5C%27Hare")), 'query escapes the apostrophe');

const queryUrls = calls.filter((call) => call.method === 'GET').map((call) => call.url);
assert(
  queryUrls.some((url) => new URL(url).searchParams.get('q')?.includes("O\\'Hare")),
  'search query escapes the apostrophe',
);

calls.length = 0;
const second = await uploadDriveFiles(token, [files[1]], fetchImpl);
eq(second[0].name, "O'Hare-distribution-report.pdf", 'same pdf name on the second save');
assert(calls.some((call) => call.method === 'PATCH'), 'second save updates the existing file');
assert(
  !calls.some((call) => call.method === 'POST' && call.url.startsWith('https://www.googleapis.com/drive/v3/files')),
  'folder is reused',
);

let refused = false;
try {
  await uploadDriveFiles('ya29.SECRET-TOKEN', [files[1]], async () =>
    Response.json({ error: { message: 'token ya29.SECRET-TOKEN is invalid' } }, { status: 403 }),
  );
} catch (err) {
  refused = true;
  const message = err instanceof Error ? err.message : '';
  assert(message.includes('cannot save'), '403 is explained');
  assert(!message.includes('ya29.SECRET-TOKEN'), 'error text drops the token');
}
assert(refused, '403 rejects the save');

const packed = driveMultipart({ name: 'note.txt' }, new TextEncoder().encode('hello'), 'text/plain', 'BOUND');
const packedText = new TextDecoder().decode(packed.body);
assert(packed.contentType === 'multipart/related; boundary=BOUND', 'multipart content type');
assert(packedText.includes('{"name":"note.txt"}'), 'multipart metadata');
assert(packedText.includes('hello'), 'multipart text payload');
assert(packedText.endsWith('--BOUND--'), 'multipart closes');

let oversizedCalled = false;
try {
  await uploadDriveFiles(
    token,
    [{ name: 'big.pdf', mimeType: 'application/pdf', bytes: new Uint8Array(5 * 1024 * 1024 + 1) }],
    async () => {
      oversizedCalled = true;
      return Response.json({});
    },
  );
  throw new Error('oversized upload should have failed');
} catch (err) {
  const message = err instanceof Error ? err.message : '';
  assert(message.includes('5 MB'), 'oversized file is explained');
  assert(!oversizedCalled, 'oversized file is refused before Google is called');
}

console.log('ok google drive upload');
