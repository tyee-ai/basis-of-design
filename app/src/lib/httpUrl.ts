/** An http or https URL with no spaces. Blank is empty, not a URL. */
const HTTP_URL = /^https?:\/\/\S+$/i;

/**
 * HTML pattern for the same rule. The pattern attribute is case-sensitive,
 * so the scheme is spelled out instead of using a flag.
 */
export const HTTP_URL_PATTERN = '[hH][tT][tT][pP][sS]?://\\S+';

/** Keep a filled http(s) URL. Anything else, including a blank, is empty. */
export function httpUrlField(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!HTTP_URL.test(text)) return '';
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (!url.hostname) return '';
    return text;
  } catch {
    return '';
  }
}
