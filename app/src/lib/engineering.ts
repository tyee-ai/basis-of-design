import { defaultStandards } from '../data/seed';
import { canonicalRailFor, gpuMath, siteRailFor } from './gpuPlatform';
import { httpUrlField } from './httpUrl';
import {
  BACKEND_SUBNET_ROLES,
  EDGE_SCOPES,
  NETRIS_DEPLOYMENTS,
  OEM_ODM_OPTIONS,
  PROJECT_TYPES,
  SUBNET_VLAN_GROUPS,
  TARGET_USES,
  type CatalogItem,
  type CatalogQuantitySource,
  type NetworkSwitchPlan,
  type ProjectStandards,
  type SiteBod,
  type SubnetVlanLine,
  type SuBaseline,
  type ValidationFailure,
} from '../types/models';

const GPU_COUNT_COMMENT = 'Enter Node counts for HGX or NVL72.';
const GPU_FAMILY_ERROR =
  'GPU family must match HGX (H100, H200, B200, B300) or NVL72 (GB300, Vera Rubin).';

function gpuFamilyMatches(family: string): boolean {
  const key = family.trim().toLowerCase();
  return (
    key === 'h100' ||
    key === 'h200' ||
    key === 'b200' ||
    key === 'b300' ||
    key === 'gb300' ||
    key === 'vera rubin'
  );
}

/** Derived from the site fields. Not stored on the record. */
export type CheckStatus = 'pass' | 'fail' | 'incomplete';

/** Labels shown on the site BoD form. Keep the hyphen and spacing. */
export const CHECK_STATUS_LABEL: Record<CheckStatus, string> = {
  pass: 'pass',
  fail: 'fail',
  incomplete: 'failed - incomplete',
};

export interface DesignCheck {
  id: string;
  rule: string;
  status: CheckStatus;
  /** True only for pass. Fail and failed - incomplete both block approval. */
  passed: boolean;
  detail: string;
}

export interface DesignNumbers {
  baseline: SuBaseline | null;
  /** Null when this family has no canonical SU size. Never invented. */
  gpuCount: number | null;
  gpuNodes: number | null;
  gpuRacks: number | null;
  basisNote: string;
  powerKw: number;
  nsLeaf: number;
  nsSpine: number;
  nsSuperSpine: number;
  ewLeaf: number;
  ewSpine: number;
  ewSuperSpine: number;
  mgmtLeaf: number;
  mgmtSpine: number;
  mgmtSuperSpine: number;
  /** One per SU when cooling uses a CDU. Zero for air-only. */
  cduCount: number;
  /** GPU racks when the baseline counts them, plus CPU and storage racks. */
  knownRacks: number;
  gpuRacksKnown: boolean;
  leafCables: number;
}

export interface Evaluation {
  checks: DesignCheck[];
  failures: ValidationFailure[];
  design: DesignNumbers;
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function rackQuantityText(value: unknown): string {
  if (value === 'N/A') return 'N/A';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '0';
}

function markedNa(value: unknown): boolean {
  return value === true;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function planeCount(plan: NetworkSwitchPlan | undefined, key: keyof NetworkSwitchPlan): number {
  if (!plan) return 0;
  return count(plan[key]);
}

/** Canonical baselines from the documented table. Edits on the standards page do not change this. */
export function canonicalBaselines(): SuBaseline[] {
  return defaultStandards().suBaselines;
}

export function matchCanonical(family: string, rail: string): SuBaseline | undefined {
  const fam = family.toLowerCase().split('/')[0].trim();
  if (!fam) return undefined;
  const canon = canonicalRailFor(family, rail);
  const all = canonicalBaselines();
  return (
    (canon
      ? all.find((b) => b.rail === canon && b.family.toLowerCase().includes(fam))
      : undefined) ?? all.find((b) => b.family.toLowerCase().includes(fam))
  );
}

function usesCdu(site: Pick<SiteBod, 'coolingMode' | 'cduTopology'>): boolean {
  return (
    (site.coolingMode === 'liquid' ||
      site.coolingMode === 'hybrid' ||
      site.coolingMode === 'rdhx') &&
    site.cduTopology !== 'none (air-only)'
  );
}

function baselineText(row: SuBaseline): string {
  const size =
    row.nodesPerSu != null
      ? `${row.nodesPerSu} nodes / ${row.gpusPerSu} GPUs`
      : `${row.racksPerSu ?? 0} racks / ${row.gpusPerSu} GPUs`;
  return `${row.family} (${row.rail}): ${size}`;
}

export function deriveDesign(site: SiteBod): DesignNumbers {
  const baseline = matchCanonical(site.gpuFamily, site.gpuRail) ?? null;
  const su = count(site.suCount);
  const math = gpuMath({
    gpuFamily: site.gpuFamily,
    gpuRail: site.gpuRail,
    hgxNodeCount: typeof site.hgxNodeCount === 'number' ? site.hgxNodeCount : null,
    nvl72RackCount: typeof site.nvl72RackCount === 'number' ? site.nvl72RackCount : null,
    gpuCount: typeof site.gpuCount === 'number' ? site.gpuCount : null,
    gpuCountKept: site.gpuCountKept === true,
  });
  const gpuCount = math.gpuCount;
  const gpuNodes = math.gpuNodes;
  const gpuRacks = math.gpuRacks;
  let basisNote = math.basisNote;
  if (!math.kept && gpuCount == null && (site.suBaselineOverride ?? '').trim() && !baseline) {
    basisNote =
      'A foundation override is recorded. Enter an HGX node count or an NVL72 rack count. GPU count is nodes × 8 or racks × 72.';
  }

  const nsLeaf = planeCount(site.northSouth, 'leafCount');
  const ewLeaf = planeCount(site.eastWest, 'leafCount');
  const mgmtLeaf = planeCount(site.management, 'leafCount');
  const gpuRacksKnown = gpuRacks != null;
  const knownRacks = (gpuRacks ?? 0) + count(site.cpu.rackCount) + count(site.storage.rackCount);

  return {
    baseline,
    gpuCount,
    gpuNodes,
    gpuRacks,
    basisNote,
    powerKw: count(site.powerBudgetMw) * 1000,
    nsLeaf,
    nsSpine: planeCount(site.northSouth, 'spineCount'),
    nsSuperSpine: planeCount(site.northSouth, 'superSpineCount'),
    ewLeaf,
    ewSpine: planeCount(site.eastWest, 'spineCount'),
    ewSuperSpine: planeCount(site.eastWest, 'superSpineCount'),
    mgmtLeaf,
    mgmtSpine: planeCount(site.management, 'spineCount'),
    mgmtSuperSpine: planeCount(site.management, 'superSpineCount'),
    cduCount: usesCdu(site) ? su : 0,
    knownRacks,
    gpuRacksKnown,
    leafCables: 2 * (nsLeaf + ewLeaf + mgmtLeaf),
  };
}

export function quantityFor(
  source: CatalogQuantitySource,
  design: DesignNumbers,
  site: SiteBod,
): number | null {
  switch (source) {
    case 'gpuNodes':
      return design.gpuNodes;
    case 'gpuRacks':
      return design.gpuRacks;
    case 'cpuNodes':
      return count(site.cpu.nodeCount);
    case 'cpuRacks':
      return count(site.cpu.rackCount);
    case 'storageNodes':
      return count(site.storage.nodeCount);
    case 'storageRacks':
      return count(site.storage.rackCount);
    case 'nsLeaf':
      return design.nsLeaf;
    case 'nsSpine':
      return design.nsSpine;
    case 'nsSuperSpine':
      return design.nsSuperSpine;
    case 'ewLeaf':
      return design.ewLeaf;
    case 'ewSpine':
      return design.ewSpine;
    case 'ewSuperSpine':
      return design.ewSuperSpine;
    case 'mgmtLeaf':
      return design.mgmtLeaf;
    case 'mgmtSpine':
      return design.mgmtSpine;
    case 'mgmtSuperSpine':
      return design.mgmtSuperSpine;
    case 'cdu':
      return design.cduCount;
    case 'knownRacks':
      return design.knownRacks;
    case 'leafCables':
      return design.leafCables;
    default:
      return null;
  }
}

function standardsDrift(standards: ProjectStandards): string | null {
  const canonical = canonicalBaselines();
  for (const row of standards.suBaselines) {
    const canon = canonical.find((c) => c.family === row.family && c.rail === row.rail);
    if (!canon) continue;
    if (
      canon.gpusPerSu !== row.gpusPerSu ||
      canon.nodesPerSu !== row.nodesPerSu ||
      canon.racksPerSu !== row.racksPerSu
    ) {
      return `${baselineText(row)} does not match the canonical ${baselineText(canon)}.`;
    }
  }
  return null;
}

function check(
  id: string,
  rule: string,
  status: CheckStatus,
  detail: string,
): DesignCheck {
  return { id, rule, status, passed: status === 'pass', detail };
}

/** Empty, present but outside the standard, or usable. */
type FieldState = 'empty' | 'invalid' | 'valid';

const COOLING_MODES = ['liquid', 'air', 'hybrid', 'rdhx'] as const;
const COOLING_CAPABILITIES = ['liquid', 'liquid/air', 'air'] as const;
const RACK_SECTION_COOLINGS = ['liquid', 'hybrid', 'air'] as const;
const RACK_STANDARDS = ['19" rack', 'OCP v3 rack'] as const;
const CDU_TOPOLOGIES = ['in-rack', 'end-of-row', 'perimeter', 'none (air-only)'] as const;
const EAST_WEST_FABRICS = ['InfiniBand', 'RoCEv2'] as const;
const RACK_LINE_KEYS = [
  ['gpu', 'GPU'],
  ['cpu', 'CPU'],
  ['storage', 'Storage'],
  ['edge', 'Edge'],
  ['demarc', 'Demarc'],
  ['eastWestNetwork', 'East-West network'],
  ['northSouthNetwork', 'North-South network'],
  ['expansion', 'Expansion'],
] as const;

function sectionStatus(states: FieldState[]): CheckStatus {
  if (states.length === 0 || states.every((state) => state === 'empty')) return 'incomplete';
  if (states.every((state) => state === 'valid')) return 'pass';
  return 'fail';
}

function sectionCheck(
  id: string,
  rule: string,
  states: FieldState[],
  passDetail: string,
  problems: string[],
): DesignCheck {
  const status = sectionStatus(states);
  const detail =
    status === 'pass'
      ? passDetail
      : status === 'incomplete'
        ? 'Nothing is entered in this section.'
        : [...new Set(problems)].join(' ') || 'This section does not match the standard.';
  return check(id, rule, status, detail);
}

function textState(value: unknown): FieldState {
  return text(value).trim() ? 'valid' : 'empty';
}

function choiceState(value: unknown, options: readonly string[]): FieldState {
  const raw = text(value).trim();
  if (!raw) return 'empty';
  return options.includes(raw) ? 'valid' : 'invalid';
}

/** 0 is a real count. A fraction or a negative value does not match. Missing stays empty. */
function nonNegativeIntState(value: unknown): FieldState {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'empty';
  if (!Number.isInteger(value) || value < 0) return 'invalid';
  return 'valid';
}

/** 0 is unset. A negative value, or a value under the minimum, does not match. */
function minCountState(value: unknown, minimum: number): FieldState {
  if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) return 'empty';
  if (value < minimum) return 'invalid';
  return 'valid';
}

function positiveState(value: unknown): FieldState {
  if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) return 'empty';
  if (value < 0) return 'invalid';
  return 'valid';
}

function temperatureState(value: unknown): FieldState {
  return typeof value === 'number' && Number.isFinite(value) ? 'valid' : 'empty';
}

function urlState(value: unknown): FieldState {
  const raw = text(value).trim();
  if (!raw) return 'empty';
  return httpUrlField(raw) ? 'valid' : 'invalid';
}

function keep(state: FieldState, problems: string[], message: string): FieldState {
  if (state !== 'valid') problems.push(message);
  return state;
}

function needsFluid(mode: string): boolean {
  return mode === 'liquid' || mode === 'hybrid' || mode === 'rdhx';
}

function ipv4Cidr(value: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(value.trim());
  if (!match) return false;
  const octets = [1, 2, 3, 4].map((index) => Number(match[index]));
  const prefix = Number(match[5]);
  return octets.every((octet) => octet <= 255) && prefix <= 32;
}

function vlanOk(value: string): boolean {
  if (!/^\d{1,4}$/.test(value.trim())) return false;
  const id = Number(value);
  return id >= 1 && id <= 4094;
}

function subnetLineState(line: SubnetVlanLine | undefined, backend: boolean): FieldState {
  if (markedNa(line?.notApplicable)) return 'valid';
  const subnet = text(line?.subnet).trim();
  const vlan = text(line?.vlan).trim();
  const role = text(line?.role).trim();
  if (!subnet && !vlan && !(backend && role)) return 'empty';
  if (!subnet || !vlan || !ipv4Cidr(subnet) || !vlanOk(vlan)) return 'invalid';
  if (backend && !(BACKEND_SUBNET_ROLES as readonly string[]).includes(role)) return 'invalid';
  return 'valid';
}

function subnetGroupState(lines: SubnetVlanLine[] | undefined, backend: boolean): FieldState {
  const present = (lines ?? [])
    .map((line) => subnetLineState(line, backend))
    .filter((state) => state !== 'empty');
  if (present.length === 0) return 'empty';
  return present.every((state) => state === 'valid') ? 'valid' : 'invalid';
}

function subnetGroupProblem(
  label: string,
  lines: SubnetVlanLine[] | undefined,
  backend: boolean,
): string {
  for (const line of lines ?? []) {
    if (markedNa(line?.notApplicable)) continue;
    const subnet = text(line?.subnet).trim();
    const vlan = text(line?.vlan).trim();
    const role = text(line?.role).trim();
    if (!subnet && !vlan && !(backend && role)) continue;
    if (!subnet || !vlan) return `${label} needs both an IP subnet and a VLAN.`;
    if (!ipv4Cidr(subnet)) {
      return `${label} subnet must be an IPv4 CIDR, such as 10.0.0.0/24.`;
    }
    if (!vlanOk(vlan)) return `${label} VLAN must be a number from 1 to 4094.`;
    if (backend && !(BACKEND_SUBNET_ROLES as readonly string[]).includes(role)) {
      return 'Backend device must be iDRAC, PDU, or Switches.';
    }
  }
  return `${label} needs an IP subnet and a VLAN.`;
}

function leafState(plan: NetworkSwitchPlan | undefined): FieldState {
  return minCountState(plan ? count(plan.leafCount) : 0, 1);
}

/** Blank and zero are unset. A fraction or a negative value does not match. */
function quantityState(value: unknown): FieldState {
  if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) return 'empty';
  if (!Number.isInteger(value) || value < 1) return 'invalid';
  return 'valid';
}

function transceiverQuantity(label: string, value: unknown, problems: string[]): FieldState {
  const state = quantityState(value);
  return keep(
    state,
    problems,
    state === 'invalid'
      ? `${label} quantity must be a whole number of at least 1.`
      : `${label} quantity is required.`,
  );
}

function transceiverOptic(label: string, value: unknown, problems: string[]): FieldState {
  return keep(
    choiceState(value, ['MMF', 'SMF']),
    problems,
    `${label} optic type must be MMF or SMF.`,
  );
}

function scopedSection(
  id: string,
  rule: string,
  scope: string,
  rest: { state: FieldState; problem: string }[],
  passDetail: string,
): DesignCheck {
  const scopeState = choiceState(scope, EDGE_SCOPES);
  if (scopeState === 'valid' && scope === 'Not in scope') {
    return check(id, rule, 'pass', 'Not in scope.');
  }
  const restStates = rest.map((item) => item.state);
  if (scopeState === 'empty' && restStates.every((state) => state === 'empty')) {
    return check(id, rule, 'incomplete', 'Nothing is entered in this section.');
  }
  const problems: string[] = [];
  const states = [
    keep(
      scopeState,
      problems,
      scopeState === 'invalid' ? 'Scope does not match the standard.' : 'Scope is required.',
    ),
    ...rest.map((item) => keep(item.state, problems, item.problem)),
  ];
  return sectionCheck(id, rule, states, passDetail, problems);
}

/**
 * One engineering line per site-form section. Empty is failed - incomplete.
 * A value that misses the standard is fail. Approval waits until every line is pass.
 */
export function evaluateSite(
  site: SiteBod,
  standards: ProjectStandards,
  _catalog: CatalogItem[],
): Evaluation {
  const design = deriveDesign(site);
  const drift = standardsDrift(standards);
  const gpuFamily = text(site.gpuFamily);
  const familyState: FieldState = !gpuFamily.trim()
    ? 'empty'
    : gpuFamilyMatches(gpuFamily)
      ? 'valid'
      : 'invalid';
  const override = text(site.suBaselineOverride).trim();
  const baselineState: FieldState =
    design.baseline || override ? 'valid' : familyState === 'valid' ? 'invalid' : 'empty';
  const gpuCountState: FieldState =
    familyState === 'empty'
      ? 'empty'
      : familyState === 'invalid'
        ? 'invalid'
        : design.gpuCount == null
          ? 'empty'
          : design.gpuCount > 0
            ? 'valid'
            : 'invalid';
  const railState: FieldState =
    familyState === 'empty'
      ? 'empty'
      : familyState !== 'valid'
        ? 'valid'
        : text(site.gpuRail) === siteRailFor(gpuFamily)
          ? 'valid'
          : text(site.gpuRail).trim()
            ? 'invalid'
            : 'empty';
  const mode = text(site.coolingMode);
  const cduValue = text(site.cduTopology).trim();
  const cduState: FieldState = !cduValue
    ? 'empty'
    : !CDU_TOPOLOGIES.includes(cduValue as (typeof CDU_TOPOLOGIES)[number])
      ? 'invalid'
      : needsFluid(mode) && cduValue === 'none (air-only)'
        ? 'invalid'
        : 'valid';
  const coolantState: FieldState = mode === 'air' ? 'valid' : textState(site.coolant);

  const nameProblems: string[] = [];
  const nameStates = [
    keep(textState(site.templateId), nameProblems, 'Template is required.'),
    keep(textState(site.name), nameProblems, 'Project / BoD name is required.'),
    keep(textState(site.preparedBy), nameProblems, 'Prepared by is required.'),
  ];

  const scopeProblems: string[] = [];
  const scopeStates = [
    keep(
      choiceState(site.projectType, PROJECT_TYPES),
      scopeProblems,
      'Type of project must be New, Refit, Move, or Expand.',
    ),
    keep(
      choiceState(site.targetUse, TARGET_USES),
      scopeProblems,
      'Target use must be Eng/dev, Reserved, On Demand, or Lightning Platform.',
    ),
    keep(textState(site.projectDetail), scopeProblems, 'Project detail is required.'),
  ];

  const docFields = [
    ['Rack Elevation', site.rackElevation],
    ['Rack Layout', site.rackLayout],
    ['P2P Matrix', site.p2pMatrix],
  ] as const;
  const docProblems: string[] = [];
  const docStates = docFields.map(([label, value]) =>
    keep(
      urlState(value),
      docProblems,
      urlState(value) === 'invalid'
        ? `${label} must be an http or https URL.`
        : `${label} is required.`,
    ),
  );

  const infoProblems: string[] = [];
  const infoStates = [
    keep(textState(site.siteCode), infoProblems, 'Site code is required.'),
    keep(textState(site.location), infoProblems, 'Site location is required.'),
    keep(positiveState(site.powerBudgetMw), infoProblems, 'Power budget must be greater than 0 MW.'),
    keep(
      choiceState(site.coolingCapability, COOLING_CAPABILITIES),
      infoProblems,
      'Cooling capability must be liquid, liquid/air, or air.',
    ),
    keep(textState(site.sla), infoProblems, 'SLA is required.'),
  ];

  const gpuProblems: string[] = [];
  const gpuStates = [
    keep(
      familyState,
      gpuProblems,
      familyState === 'invalid' ? GPU_FAMILY_ERROR : 'GPU family is required.',
    ),
    keep(railState, gpuProblems, 'GPU rail must follow the GPU family.'),
    keep(
      choiceState(site.oemOdm, OEM_ODM_OPTIONS),
      gpuProblems,
      'OEM/ODM must be Dell, SuperMicro, HPE, Lenovo, or ODM.',
    ),
    keep(minCountState(site.suCount, 1), gpuProblems, 'SU count must be at least 1.'),
    keep(
      baselineState,
      gpuProblems,
      'Choose a documented GPU family or record a foundation override. SU sizes are not invented.',
    ),
    familyState === 'valid'
      ? keep(gpuCountState, gpuProblems, GPU_COUNT_COMMENT)
      : gpuCountState,
  ];
  if (drift) {
    gpuStates.push('invalid');
    gpuProblems.push(drift);
  }

  const switchPlanes = [
    ['North-South', site.northSouth],
    ['East-West', site.eastWest],
    ['Management', site.management],
  ] as const;
  const switchProblems: string[] = [];
  const switchStates = switchPlanes.map(([label, plan]) => {
    const state = leafState(plan);
    return keep(
      state,
      switchProblems,
      state === 'invalid'
        ? `${label} leaf count does not match the standard (at least 1).`
        : `${label} leaf count must be at least 1.`,
    );
  });
  switchStates.push(
    keep(
      choiceState(site.eastWestFabric, EAST_WEST_FABRICS),
      switchProblems,
      'East-West fabric must be InfiniBand or RoCEv2.',
    ),
  );

  const transceivers = site.transceivers;
  const northSouthOptics = transceivers?.northSouth;
  const eastWestOptics = transceivers?.eastWest;
  const managementOptics = transceivers?.management;
  const transceiverProblems: string[] = [];
  const northSouthNa = markedNa(northSouthOptics?.notApplicable);
  const eastWestNa = markedNa(eastWestOptics?.notApplicable);
  const transceiverStates = [
    ...(northSouthNa
      ? (['valid'] as FieldState[])
      : [
          transceiverQuantity(
            'North-South host to leaf',
            northSouthOptics?.hostToLeaf,
            transceiverProblems,
          ),
          transceiverQuantity(
            'North-South leaf to spine',
            northSouthOptics?.leafToSpine,
            transceiverProblems,
          ),
          transceiverQuantity(
            'North-South spine to edge',
            northSouthOptics?.spineToEdge,
            transceiverProblems,
          ),
          transceiverOptic('North-South', northSouthOptics?.opticType, transceiverProblems),
        ]),
    ...(eastWestNa
      ? (['valid'] as FieldState[])
      : [
          transceiverQuantity(
            'East-West host to leaf',
            eastWestOptics?.hostToLeaf,
            transceiverProblems,
          ),
          transceiverQuantity(
            'East-West leaf to spine',
            eastWestOptics?.leafToSpine,
            transceiverProblems,
          ),
          transceiverQuantity(
            'East-West spine to superspine',
            eastWestOptics?.spineToSuperspine,
            transceiverProblems,
          ),
          transceiverOptic('East-West', eastWestOptics?.opticType, transceiverProblems),
        ]),
    transceiverQuantity(
      'Management switch to management aggregation',
      managementOptics?.switchToAggregation,
      transceiverProblems,
    ),
  ];
  const transceiverPass = [
    northSouthNa
      ? 'North-South N/A'
      : `North-South ${count(northSouthOptics?.hostToLeaf)}/${count(northSouthOptics?.leafToSpine)}/${count(northSouthOptics?.spineToEdge)} ${text(northSouthOptics?.opticType)}`,
    eastWestNa
      ? 'East-West N/A'
      : `East-West ${count(eastWestOptics?.hostToLeaf)}/${count(eastWestOptics?.leafToSpine)}/${count(eastWestOptics?.spineToSuperspine)} ${text(eastWestOptics?.opticType)}`,
    `Management ${count(managementOptics?.switchToAggregation)}`,
  ].join(' · ');

  const subnetProblems: string[] = [];
  const subnetStates = SUBNET_VLAN_GROUPS.map((group) => {
    const lines = site.subnetVlans?.[group.key];
    const backend = group.key === 'backend';
    const state = subnetGroupState(lines, backend);
    return keep(state, subnetProblems, subnetGroupProblem(group.label, lines, backend));
  });

  const cpu = site.cpu;
  const storage = site.storage;
  const cpuNa = markedNa(cpu?.notApplicable);
  const storageNa = markedNa(storage?.notApplicable);
  const cpuStorageProblems: string[] = [];
  const cpuStorageStates: FieldState[] = [
    ...(cpuNa
      ? (['valid'] as FieldState[])
      : [
          keep(minCountState(cpu?.nodeCount, 1), cpuStorageProblems, 'CPU nodes are required.'),
          keep(
            minCountState(cpu?.rackCount, 1),
            cpuStorageProblems,
            'CPU racks are required when CPU nodes are set.',
          ),
          keep(textState(cpu?.vendor), cpuStorageProblems, 'CPU vendor is required.'),
          keep(
            textState(cpu?.currentStandardVersion),
            cpuStorageProblems,
            'CPU current standard version is required.',
          ),
        ]),
    ...(storageNa
      ? (['valid'] as FieldState[])
      : [
          keep(
            minCountState(storage?.nodeCount, 1),
            cpuStorageProblems,
            'Storage nodes are required.',
          ),
          keep(
            minCountState(storage?.rackCount, 1),
            cpuStorageProblems,
            'Storage racks are required when storage nodes are set.',
          ),
          keep(
            positiveState(storage?.capacityPb),
            cpuStorageProblems,
            'Total storage in PB is required when storage nodes are set.',
          ),
          keep(textState(storage?.vendor), cpuStorageProblems, 'Storage vendor is required.'),
          keep(
            textState(storage?.currentStandardVersion),
            cpuStorageProblems,
            'Storage current standard version is required.',
          ),
        ]),
  ];

  const edge = site.edgeNetwork;
  const netris = site.netris;
  const rackLines = site.racks;
  const rackProblems: string[] = [];
  const rackStates: FieldState[] = [];
  for (const [key, label] of RACK_LINE_KEYS) {
    const line = rackLines?.[key];
    if (markedNa(line?.notApplicable)) {
      rackStates.push('valid', 'valid', 'valid');
      continue;
    }
    const quantity = line?.quantity;
    const quantityState: FieldState =
      quantity === 'N/A' ||
      (typeof quantity === 'number' && Number.isFinite(quantity) && quantity >= 0)
        ? 'valid'
        : 'invalid';
    rackStates.push(
      keep(
        quantityState,
        rackProblems,
        `${label} rack quantity must be a whole number, including 0, or N/A.`,
      ),
      keep(
        choiceState(line?.standard, RACK_STANDARDS),
        rackProblems,
        `${label} rack type must be 19" rack or OCP v3 rack.`,
      ),
      keep(
        choiceState(line?.cooling, COOLING_CAPABILITIES),
        rackProblems,
        `${label} rack cooling must be liquid, liquid/air, or air.`,
      ),
    );
  }
  rackStates.push(
    keep(
      choiceState(rackLines?.cooling, RACK_SECTION_COOLINGS),
      rackProblems,
      'Racks cooling must be liquid, hybrid, or air.',
    ),
  );

  const airCooling = mode === 'air';
  const coolingProblems: string[] = [];
  const liquidCoolingStates: FieldState[] = airCooling
    ? []
    : [
        keep(
          coolantState,
          coolingProblems,
          'Coolant is required for liquid, hybrid, and RDHX.',
        ),
        keep(
          cduState,
          coolingProblems,
          !cduValue
            ? 'Select a CDU topology.'
            : needsFluid(mode) && cduValue === 'none (air-only)'
              ? 'CDU topology is required for liquid, hybrid, and RDHX.'
              : 'CDU topology does not match the standard.',
        ),
        keep(textState(site.cduRedundancy), coolingProblems, 'CDU redundancy is required.'),
        keep(temperatureState(site.coolantInletC), coolingProblems, 'Coolant inlet temperature is required.'),
        keep(
          temperatureState(site.coolantReturnMaxC),
          coolingProblems,
          'Coolant return maximum is required.',
        ),
        keep(textState(site.cduConnectorValveType), coolingProblems, 'CDU connector / valve type is required.'),
        keep(textState(site.cduHoseLength), coolingProblems, 'CDU hose length is required.'),
        keep(textState(site.cduHoseDiameter), coolingProblems, 'CDU hose diameter is required.'),
        keep(
          choiceState(site.cduConnection, ['top', 'bottom']),
          coolingProblems,
          'CDU connection must be top or bottom.',
        ),
        keep(textState(site.inRackCduVendors), coolingProblems, 'In-rack CDU vendors are required.'),
        keep(textState(site.endOfRowCduVendors), coolingProblems, 'End-of-row CDU vendors are required.'),
        keep(textState(site.rdhxVendor), coolingProblems, 'RDHX vendor is required.'),
        keep(textState(site.rdhxConnectorType), coolingProblems, 'RDHX connector type is required.'),
        keep(
          choiceState(site.rdhxLiquidFeed, ['top', 'bottom']),
          coolingProblems,
          'RDHX liquid feed must be top or bottom.',
        ),
        keep(
          choiceState(site.rdhxPowerFeed, ['top', 'bottom']),
          coolingProblems,
          'RDHX power feed must be top or bottom.',
        ),
      ];
  const coolingStates = [
    keep(
      choiceState(mode, COOLING_MODES),
      coolingProblems,
      'Cooling mode must be liquid, air, hybrid, or RDHX.',
    ),
    ...liquidCoolingStates,
    keep(textState(site.airInletTemperature), coolingProblems, 'Air inlet temperature is required.'),
  ];

  const checks: DesignCheck[] = [
    sectionCheck(
      'site-information',
      'Site Information',
      infoStates,
      `${text(site.siteCode).trim()} · ${text(site.location).trim()} · ${site.powerBudgetMw} MW`,
      infoProblems,
    ),
    sectionCheck(
      'site-project-name',
      'Site Project Name',
      nameStates,
      [text(site.name).trim(), text(site.preparedBy).trim(), text(site.loginUser).trim()]
        .filter(Boolean)
        .join(' · '),
      nameProblems,
    ),
    sectionCheck(
      'project-scope',
      'Project Scope',
      scopeStates,
      `${text(site.projectType).trim()} · ${text(site.targetUse).trim()}`,
      scopeProblems,
    ),
    sectionCheck(
      'project-documentation',
      'Project documentation',
      docStates,
      'Rack Elevation, Rack Layout, and P2P Matrix URLs are set.',
      docProblems,
    ),
    sectionCheck(
      'gpu-family',
      'GPU Family',
      gpuStates,
      `${gpuFamily.trim()} · ${text(site.gpuRail).trim()} · ${text(site.oemOdm).trim()} · ${design.gpuCount} GPUs`,
      gpuProblems,
    ),
    sectionCheck(
      'network-switches',
      'Network switches',
      switchStates,
      `North-South ${design.nsLeaf} · East-West ${text(site.eastWestFabric).trim()} ${design.ewLeaf} · Management ${design.mgmtLeaf}`,
      switchProblems,
    ),
    sectionCheck(
      'transceivers',
      'Transceivers',
      transceiverStates,
      transceiverPass,
      transceiverProblems,
    ),
    sectionCheck(
      'ip-subnet-vlan',
      'IP Subnet and VLAN',
      subnetStates,
      SUBNET_VLAN_GROUPS.map((group) => {
        const lines = site.subnetVlans?.[group.key] ?? [];
        const open = lines.filter((line) => !markedNa(line?.notApplicable));
        return lines.length > 0 && open.length === 0 ? `${group.label} N/A` : group.label;
      }).join(', '),
      subnetProblems,
    ),
    sectionCheck(
      'cpu-storage',
      'CPU & storage',
      cpuStorageStates,
      `CPU ${cpuNa ? 'N/A' : `${count(cpu?.nodeCount)} nodes`} · storage ${storageNa ? 'N/A' : `${count(storage?.capacityPb)} PB`}`,
      cpuStorageProblems,
    ),
    scopedSection(
      'edge-network',
      'Edge Network',
      text(edge?.scope),
      [
        { state: textState(edge?.role), problem: 'Edge role is required.' },
        { state: textState(edge?.technology), problem: 'Edge technology is required.' },
        { state: textState(edge?.topology), problem: 'Edge topology is required.' },
        {
          state: minCountState(edge?.rackCount, 1),
          problem: 'Edge rack count must be at least 1.',
        },
      ],
      `${text(edge?.scope).trim()} · ${text(edge?.role).trim()}`,
    ),
    scopedSection(
      'netris',
      'Netris',
      text(netris?.scope),
      [
        { state: textState(netris?.version), problem: 'Netris version is required.' },
        {
          state: choiceState(netris?.deployment, NETRIS_DEPLOYMENTS),
          problem: 'Netris deployment must be HA cluster, appliance pair, cloud-hosted, or other.',
        },
        {
          state: minCountState(netris?.controllerCount, 1),
          problem: 'Netris controller count must be at least 1.',
        },
        {
          state: nonNegativeIntState(netris?.softgateCount),
          problem:
            nonNegativeIntState(netris?.softgateCount) === 'invalid'
              ? 'Netris softgate count must be a whole number of 0 or more.'
              : 'Netris softgate count is required.',
        },
        { state: textState(netris?.placement), problem: 'Netris placement is required.' },
      ],
      [
        text(netris?.scope).trim(),
        text(netris?.version).trim(),
        typeof netris?.softgateCount === 'number' && Number.isFinite(netris.softgateCount)
          ? `${netris.softgateCount} softgates`
          : '',
        text(netris?.placement).trim(),
      ]
        .filter(Boolean)
        .join(' · '),
    ),
    sectionCheck(
      'racks',
      'Racks',
      rackStates,
      [
        `Racks cooling ${text(rackLines?.cooling).trim()}`,
        `East-West network ${
          markedNa(rackLines?.eastWestNetwork?.notApplicable)
            ? 'N/A'
            : rackQuantityText(rackLines?.eastWestNetwork?.quantity)
        }`,
        `North-South network ${
          markedNa(rackLines?.northSouthNetwork?.notApplicable)
            ? 'N/A'
            : rackQuantityText(rackLines?.northSouthNetwork?.quantity)
        }`,
        `Expansion ${
          markedNa(rackLines?.expansion?.notApplicable)
            ? 'N/A'
            : rackQuantityText(rackLines?.expansion?.quantity)
        }`,
      ].join(' · '),
      rackProblems,
    ),
    sectionCheck(
      'cooling',
      'Cooling - Site Implementation',
      coolingStates,
      airCooling
        ? [mode, text(site.airInletTemperature).trim(), text(site.airCfmRequirements).trim()]
            .filter(Boolean)
            .join(' · ')
        : [mode, text(site.coolant).trim(), cduValue].filter(Boolean).join(' · '),
      coolingProblems,
    ),
  ];

  const failures: ValidationFailure[] = checks
    .filter((item) => !item.passed)
    .map((item) => ({ id: item.id, rule: item.rule, detail: item.detail }));

  return { checks, failures, design };
}
