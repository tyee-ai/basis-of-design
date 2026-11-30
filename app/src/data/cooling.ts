import type { CduTopology, CoolingMode } from '../types/models';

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
