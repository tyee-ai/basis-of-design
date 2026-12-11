import type {
  CduTopology,
  CoolingMode,
  FeedSide,
  SiteCoolingImplementation,
} from '../types/models';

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

/** Choices on Cooling - Site Implementation. Standards still list the wider set. */
export const SITE_CDU_TOPOLOGIES: readonly CduTopology[] = ['in-rack', 'end-of-row'];

/** Locked convention. A new site starts here; the site record can still be edited. */
export const DEFAULT_IN_RACK_CDU_VENDORS = 'Dell, Super Micro';
export const DEFAULT_END_OF_ROW_CDU_VENDORS = 'Vertiv';
export const DEFAULT_RDHX_VENDOR = 'Motivair';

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

function coolingText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function coolingFeed(value: unknown): FeedSide {
  if (typeof value !== 'string') return '';
  const side = value.trim().toLowerCase();
  if (side === 'top' || side === 'bottom') return side;
  return '';
}

/** A temperature, or null when the site has not entered one. Zero is kept. */
function coolingTemperature(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** Every new cooling field blank. Older records open this way. */
export function emptySiteCoolingFields(): SiteCoolingImplementation {
  return {
    cduRedundancy: '',
    coolantInletC: null,
    coolantReturnMaxC: null,
    cduConnectorValveType: '',
    cduHoseLength: '',
    cduHoseDiameter: '',
    cduConnection: '',
    inRackCduVendors: '',
    endOfRowCduVendors: '',
    rdhxVendor: '',
    rdhxConnectorType: '',
    rdhxLiquidFeed: '',
    rdhxPowerFeed: '',
    airInletTemperature: '',
    airCfmRequirements: '',
    coolingNotes: '',
  };
}

/**
 * Read cooling implementation fields off a stored site.
 * Missing keys stay empty. Vendor defaults are not filled in here.
 */
export function readSiteCoolingFields(raw: object): SiteCoolingImplementation {
  const row = raw as Record<string, unknown>;
  return {
    cduRedundancy: coolingText(row.cduRedundancy),
    coolantInletC: coolingTemperature(row.coolantInletC),
    coolantReturnMaxC: coolingTemperature(row.coolantReturnMaxC),
    cduConnectorValveType: coolingText(row.cduConnectorValveType),
    cduHoseLength: coolingText(row.cduHoseLength),
    cduHoseDiameter: coolingText(row.cduHoseDiameter),
    cduConnection: coolingFeed(row.cduConnection),
    inRackCduVendors: coolingText(row.inRackCduVendors),
    endOfRowCduVendors: coolingText(row.endOfRowCduVendors),
    rdhxVendor: coolingText(row.rdhxVendor),
    rdhxConnectorType: coolingText(row.rdhxConnectorType),
    rdhxLiquidFeed: coolingFeed(row.rdhxLiquidFeed),
    rdhxPowerFeed: coolingFeed(row.rdhxPowerFeed),
    airInletTemperature: coolingText(row.airInletTemperature),
    airCfmRequirements: coolingText(row.airCfmRequirements),
    coolingNotes: coolingText(row.coolingNotes),
  };
}
