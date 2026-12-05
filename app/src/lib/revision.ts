import type { BodStatus } from '../types/models';

/**
 * Map older status strings onto draft / issued / approved.
 * The ARB labels were stubs, so they become issued and still need a person
 * and a time before the record can be approved.
 */
export function migrateStatus(raw: unknown): BodStatus {
  if (typeof raw !== 'string' || !raw.trim()) return 'draft';
  const s = raw.trim().toLowerCase();
  if (s === 'draft' || s === 'issued' || s === 'approved') return s;
  if (s.includes('arb')) return 'issued';
  if (s.includes('issued') || s.includes('construction')) return 'issued';
  if (s.includes('approved')) return 'approved';
  return 'draft';
}

export function formatWhen(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return (
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(d) + ' PT'
  );
}
