/** Binary site BoD artifacts (especially original .docx). The server stores the file bytes. */

export const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function isDocxFileName(name: string): boolean {
  return /\.docx$/i.test(name.trim());
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function downloadBase64File(
  base64: string,
  fileName: string,
  mimeType: string,
): void {
  const bytes = base64ToUint8Array(base64);
  // Copy into a concrete ArrayBuffer so BlobPart typing is satisfied under TS 5+.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], {
    type: mimeType || 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'artifact.bin';
  a.rel = 'noopener';
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Minimal Sites-list identity from a Word filename.
 * e.g. "BoD_HGX_B300_YVR1_Enhanced.docx" → name from stem, siteCode YVR1 when present.
 */
export function identityFromFileName(fileName: string): {
  name: string;
  siteCode: string;
} {
  const stem = fileName.replace(/\.[^.]+$/, '').trim() || 'Imported site BoD';
  const name = stem.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const codeMatch =
    stem.match(/\b([A-Z]{2,5}\d{1,3})\b/) ||
    stem.match(/(?:^|[_-])([A-Z]{2,5}\d{1,3})(?:[_-]|$)/i);
  const siteCode = codeMatch ? codeMatch[1].toUpperCase() : '';
  return { name, siteCode };
}

export function hasSiteArtifact(site: {
  artifactBinaryBase64?: string;
  artifactBody?: string;
  artifactLink?: string;
  artifactFileName?: string;
}): boolean {
  return Boolean(
    site.artifactBinaryBase64 ||
      site.artifactBody ||
      site.artifactLink ||
      site.artifactFileName,
  );
}
