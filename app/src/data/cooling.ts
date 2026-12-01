import type { CduTopology, CoolingMode, FeedSide } from '../types/models';

export const COOLING_MODES: CoolingMode[] = [
  'liquid',
  'air',
  'hybrid',
  'rdhx',
];

export const CDU_TOPOLOGIES: CduTopology[] = [
  'in-rack',
  'end-of-row',
  'perimeter',
  'none (air-only)',
];

export function coolingModeLabel(mode: CoolingMode): string {
  if (mode === 'rdhx') return 'RDHX';
  return mode;
}

/** Blank option first so a standard can stay unset. */
export const FEED_SIDES: { value: FeedSide; label: string }[] = [
  { value: '', label: 'Not set' },
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
];
