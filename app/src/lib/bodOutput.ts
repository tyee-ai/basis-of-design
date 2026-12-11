import { coolingModeLabel } from '../data/cooling';
import {
  GPUS_PER_HGX_NODE,
  GPUS_PER_NVL72_RACK,
  canonicalRailFor,
  familyKind,
  kindFromRail,
} from './gpuPlatform';
import { RACK_ROLES, REVISION_LABEL, SUBNET_VLAN_GROUPS } from '../types/models';
import type {
  RackMetric,
  RackRole,
  RackTypeMatrix,
  SiteBod,
} from '../types/models';

/**
 * One Platform Basis of Design in the YVR enhanced outline.
 * Filled cells are only create-form or Rack Types slots from the variable map.
 * Empty stored values stay blank. Template prose keeps its placeholders.
 */

export interface BodCell {
  text: string;
  span?: number;
}

export type BodBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'bullets'; items: string[] }
  | { kind: 'table'; rows: BodCell[][] };

export interface BodOutputDocument {
  filename: string;
  title: string;
  blocks: BodBlock[];
}

const ROLES: RackRole[] = [
  'gpu',
  'eastWest',
  'frontEnd',
  'storage',
  'cpu',
  'edge',
  'controller',
  'management',
];

const STATUS_WORDS =
  'Planning template | Quote pending | Issued for design | Issued for construction';

const REFIT_STATUS =
  'First-cut BoD — requirements baseline locked, detailed design pending';

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '';
  const rounded = Math.round(value * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function storedNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return formatNumber(value);
}

function cell(textValue: string, span?: number): BodCell {
  return span && span > 1 ? { text: textValue, span } : { text: textValue };
}

function heading(level: 1 | 2 | 3, textValue: string): BodBlock {
  return { kind: 'heading', level, text: textValue };
}

function para(textValue: string): BodBlock {
  return { kind: 'p', text: textValue };
}

function bullets(items: string[]): BodBlock {
  return { kind: 'bullets', items };
}

function table(rows: BodCell[][]): BodBlock {
  return { kind: 'table', rows };
}

function pair(label: string, value: string): BodCell[] {
  return [cell(label), cell(value)];
}

function safeName(site: SiteBod): string {
  return (site.name || site.siteCode || site.id || 'site').replace(/[^\w.-]+/g, '_');
}

function coolingText(mode: string): string {
  if (mode === 'liquid' || mode === 'air' || mode === 'hybrid' || mode === 'rdhx') {
    return coolingModeLabel(mode);
  }
  return '';
}

function feedLabel(side: string): string {
  if (side === 'top') return 'Top';
  if (side === 'bottom') return 'Bottom';
  return '';
}

function issueDate(site: SiteBod): string {
  if (site.status !== 'issued' && site.status !== 'approved') return '';
  const raw = text(site.issuedAt);
  if (!raw) return '';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
}

function revisionLabel(site: SiteBod): string {
  return REVISION_LABEL[site.status] ?? text(site.status);
}

function revisionCell(site: SiteBod): string {
  const date = issueDate(site);
  const label = revisionLabel(site);
  return date ? `${label} / ${date}` : `${label} /`;
}

function integratorCell(site: SiteBod): string {
  return text(site.oemOdm) || 'or [TBD]';
}

function siteHallCell(site: SiteBod): string {
  const code = text(site.siteCode);
  const hall = '{{HALL_OR_SUITE}}';
  if (site.projectType === 'Refit') return `${code} / ${hall} /`;
  return code ? `${code} / ${hall}` : hall;
}

interface InstanceCounts {
  nodes: string;
  racks: string;
  gpus: string;
}

function instanceCounts(site: SiteBod): InstanceCounts {
  const kind = familyKind(site.gpuFamily) ?? kindFromRail(site.gpuRail);
  if (site.gpuCountKept) {
    return { nodes: '', racks: '', gpus: storedNumber(site.gpuCount) };
  }
  if (kind === 'hgx' && site.hgxNodeCount != null) {
    const gpus =
      site.gpuCount != null ? site.gpuCount : site.hgxNodeCount * GPUS_PER_HGX_NODE;
    return { nodes: storedNumber(site.hgxNodeCount), racks: '', gpus: storedNumber(gpus) };
  }
  if (kind === 'rack' && site.nvl72RackCount != null) {
    const gpus =
      site.gpuCount != null ? site.gpuCount : site.nvl72RackCount * GPUS_PER_NVL72_RACK;
    return { nodes: '', racks: storedNumber(site.nvl72RackCount), gpus: storedNumber(gpus) };
  }
  return { nodes: '', racks: '', gpus: storedNumber(site.gpuCount) };
}

function railText(site: SiteBod): string {
  return canonicalRailFor(site.gpuFamily, site.gpuRail) ?? '';
}

function cduVendor(site: SiteBod): string {
  if (site.cduTopology === 'in-rack') return text(site.inRackCduVendors);
  if (site.cduTopology === 'end-of-row') return text(site.endOfRowCduVendors);
  return '';
}

function tempBand(site: SiteBod): string {
  const parts: string[] = [];
  if (site.coolantInletC != null && Number.isFinite(site.coolantInletC)) {
    parts.push(`${formatNumber(site.coolantInletC)} °C inlet`);
  }
  if (site.coolantReturnMaxC != null && Number.isFinite(site.coolantReturnMaxC)) {
    parts.push(`return ≤ ${formatNumber(site.coolantReturnMaxC)} °C`);
  }
  return parts.join(' · ');
}

function quantityPhrase(site: SiteBod, counts: InstanceCounts): string {
  const su = storedNumber(site.suCount);
  return [
    su ? `${su} SUs` : '',
    counts.nodes ? `${counts.nodes} nodes` : '',
    counts.racks ? `${counts.racks} racks` : '',
    counts.gpus ? `${counts.gpus} GPUs` : '',
  ]
    .filter(Boolean)
    .join(' / ');
}

function rackRaw(rack: RackTypeMatrix | undefined, metric: RackMetric, role: RackRole): unknown {
  return rack?.cells?.[metric]?.[role];
}

function rackText(rack: RackTypeMatrix | undefined, metric: RackMetric, role: RackRole): string {
  const value = rackRaw(rack, metric, role);
  if (typeof value === 'number' && Number.isFinite(value)) return formatNumber(value);
  if (typeof value === 'string') return value.trim();
  return '';
}

function numericCell(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function sumMetric(rack: RackTypeMatrix | undefined, metric: RackMetric): string {
  let total = 0;
  let any = false;
  for (const role of ROLES) {
    const parsed = numericCell(rackRaw(rack, metric, role));
    if (parsed == null) continue;
    total += parsed;
    any = true;
  }
  return any ? formatNumber(total) : '';
}

function avgMetric(rack: RackTypeMatrix | undefined, metric: RackMetric): string {
  let total = 0;
  let count = 0;
  for (const role of ROLES) {
    const parsed = numericCell(rackRaw(rack, metric, role));
    if (parsed == null) continue;
    total += parsed;
    count += 1;
  }
  return count ? formatNumber(total / count) : '';
}

function roleHeader(role: RackRole, family: string): string {
  if (role === 'gpu') return family ? `GPU (${family})` : 'GPU';
  if (role === 'frontEnd') return 'Front-end (North-South)';
  if (role === 'eastWest') return 'East-West';
  const found = RACK_ROLES.find((row) => row.key === role);
  return found?.label ?? role;
}

function roleValues(
  rack: RackTypeMatrix | undefined,
  metric: RackMetric,
  blankFor: (role: RackRole, value: string) => string,
): string[] {
  return ROLES.map((role) => blankFor(role, rackText(rack, metric, role)));
}

function metricRow(
  label: string,
  rack: RackTypeMatrix | undefined,
  metric: RackMetric,
  total: string,
  blankFor: (role: RackRole, value: string) => string = (_role, value) => value,
): BodCell[] {
  return [
    cell(label),
    ...roleValues(rack, metric, blankFor).map((value) => cell(value)),
    cell(total),
  ];
}

function sharedRow(label: string, value: string): BodCell[] {
  return [cell(label), cell(value, 10)];
}

function mmAndIn(mm: string): string {
  const raw = mm.trim();
  if (!raw) return '';
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return raw;
  const inches = (parsed / 25.4).toFixed(1).replace(/\.0$/, '');
  return `${formatNumber(parsed)} / ${inches}`;
}

function kgAndLb(kg: string): string {
  const raw = kg.trim();
  if (!raw) return '';
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return raw;
  const pounds = (parsed * 2.2046226218).toFixed(1).replace(/\.0$/, '');
  return `${formatNumber(parsed)} / ${pounds}`;
}

function wetValues(rack: RackTypeMatrix | undefined): string[] {
  return ROLES.map((role) => kgAndLb(rackText(rack, 'wetWeightKg', role)));
}

function tcsValues(rack: RackTypeMatrix | undefined): string[] {
  return ROLES.map((role) => {
    const value = rackText(rack, 'tcsFlowLpm', role);
    if (value) return value;
    if (role === 'gpu') return '';
    return 'N/A';
  });
}

function matrixTable(site: SiteBod, rack: RackTypeMatrix | undefined): BodBlock {
  const family = text(site.gpuFamily);
  const header = [
    cell('Parameter'),
    ...ROLES.map((role) => cell(roleHeader(role, family))),
    cell('Total'),
  ];
  const rows: BodCell[][] = [
    header,
    metricRow('Quantity (racks)', rack, 'quantity', sumMetric(rack, 'quantity')),
    metricRow('Phase 1 quantity', rack, 'phase1', sumMetric(rack, 'phase1')),
    metricRow('Phase 2 quantity', rack, 'phase2', sumMetric(rack, 'phase2')),
    metricRow('Phase 3 quantity', rack, 'phase3', sumMetric(rack, 'phase3')),
    metricRow('Nameplate peak power (kW)', rack, 'nameplateKw', sumMetric(rack, 'nameplateKw')),
    metricRow('Nameplate peak power (kVA)', rack, 'nameplateKva', sumMetric(rack, 'nameplateKva')),
    metricRow(
      'Operational peak power (kW)',
      rack,
      'operationalKw',
      sumMetric(rack, 'operationalKw'),
    ),
    sharedRow('Operational peak basis', text(rack?.operationalPeakBasis)),
    metricRow('Power factor', rack, 'powerFactor', '—'),
    metricRow('Liquid load (kW)', rack, 'liquidKw', sumMetric(rack, 'liquidKw')),
    metricRow('Air load (kW)', rack, 'airKw', sumMetric(rack, 'airKw')),
    sharedRow('Target supply air (°C)', text(rack?.supplyAirC)),
    sharedRow('Maximum supply air (°C)', text(rack?.supplyAirMaxC)),
    sharedRow('ASHRAE air class', text(rack?.ashraeClass)),
    metricRow('Minimum airflow (CFM)', rack, 'minAirflowCfm', sumMetric(rack, 'minAirflowCfm')),
    metricRow(
      'Airflow per kW air load (CFM/kW)',
      rack,
      'cfmPerKw',
      avgMetric(rack, 'cfmPerKw'),
    ),
    [
      cell('TCS flow at design inlet (L/min)'),
      ...tcsValues(rack).map((value) => cell(value)),
      cell(sumMetric(rack, 'tcsFlowLpm')),
    ],
    sharedRow('Height (mm / in)', mmAndIn(text(rack?.heightMm))),
    sharedRow('Width (mm / in)', mmAndIn(text(rack?.widthMm))),
    sharedRow('Depth (mm / in)', mmAndIn(text(rack?.depthMm))),
    [cell('Weight, wet (kg / lb)'), ...wetValues(rack).map((value) => cell(value)), cell('—')],
    sharedRow('Voltage', text(rack?.voltage)),
    metricRow('Power whips', rack, 'powerWhips', sumMetric(rack, 'powerWhips')),
    metricRow('Feed topology', rack, 'feedTopology', '—'),
  ];
  return table(rows);
}

function coverBlocks(site: SiteBod): BodBlock[] {
  const siteLabel =
    site.projectType === 'Refit' ? 'Site / Hall / Cluster' : 'Site / hall / suite';
  return [
    heading(1, 'PLATFORM BASIS OF DESIGN'),
    para(`Primary platform: {{PRIMARY_PLATFORM}}`),
    para(`Cooling class: ${coolingText(site.coolingMode)}`),
    para('East-West fabric (summary): {{EW_SUMMARY}}'),
    para('Front-end (North-South) (summary): {{FE_NS_SUMMARY}}'),
    heading(2, 'Document control'),
    table([
      pair('Field', 'This instance'),
      pair('Customer / operator', ''),
      pair(siteLabel, siteHallCell(site)),
      pair('Project', text(site.name)),
      pair('Location', text(site.location)),
      pair('GPU family', text(site.gpuFamily)),
      pair('Primary platform', '{{PRIMARY_PLATFORM}}'),
      pair('Integrator / OEM build', integratorCell(site)),
      pair('Prepared by', text(site.preparedBy)),
      pair('Login user', text(site.loginUser)),
      pair('Issued to', ''),
      pair('Revision / date', revisionCell(site)),
      pair('Status', STATUS_WORDS),
    ]),
    heading(3, 'Related modules'),
    bullets([
      'Network (Front-end / East-West / Management)',
      'Storage',
      'CPU nodes',
      'GPU nodes',
      'Edge Network',
      'Control Plane',
    ]),
  ];
}

function refitBlocks(site: SiteBod, counts: InstanceCounts): BodBlock[] {
  if (site.projectType !== 'Refit') return [];
  const edge = [
    text(site.edgeNetwork?.role),
    text(site.edgeNetwork?.technology),
    text(site.edgeNetwork?.topology),
    site.edgeNetwork?.rackCount ? `${storedNumber(site.edgeNetwork.rackCount)} racks` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const northSouth = [text(site.northSouth?.manufacturer), text(site.northSouth?.model)]
    .filter(Boolean)
    .join(' ');
  const management = [text(site.management?.manufacturer), text(site.management?.model)]
    .filter(Boolean)
    .join(' ');
  const date = issueDate(site);
  const byline = `${revisionLabel(site)} · ${date ? `${date} · ` : ''}Prepared by ${text(site.preparedBy)}`;
  return [
    heading(2, 'Refit basis'),
    para(byline),
    para(
      'Refit content stays inside this outline. Operator is the customer row and stays blank. Existing version, target version, and target breakdown start stay in the template.',
    ),
    table([
      pair('Field', 'Value'),
      pair('Site / Hall / Cluster', siteHallCell(site)),
      pair('Operator', ''),
      pair('Project', text(site.name)),
      pair('Scope', text(site.projectDetail)),
      pair('Existing version', ''),
      pair('Target version', ''),
      pair('Target breakdown start', ''),
      pair('Status', REFIT_STATUS),
    ]),
    heading(3, 'Specification summary'),
    para(
      'Retained elements, elements being changed, and design elements still to define. Counts in this summary stay template prose and are not copied from the Racks form.',
    ),
    bullets([
      'Retained — compute',
      'Retained — East-West fabric',
      'Retained — racks, power distribution, and cooling',
      'Replace — North-South platform and architecture',
      'Replace — storage platform',
      'Replace — management network',
      'New design — edge',
      'Still to define — VLAN ID plan',
      'Still to define — IP subnet ranges',
      'Still to define — shared edge',
      'Still to define — switch topology',
      'Still to define — storage platform selection',
      'Still to define — host North-South connectivity',
    ]),
    heading(3, '1. Existing design'),
    para(
      'GPU node count, GPU count, and East-West fabric use the stored fields. Host NICs and topology stay template content. Disposition on this table stays Retained.',
    ),
    table([
      pair('Item', 'Existing design'),
      pair('GPU nodes', counts.nodes),
      pair('GPUs', counts.gpus),
      pair('E-W fabric', text(site.eastWestFabric)),
      pair('Host NICs', '{{EW_NICS}}'),
      pair('Topology', '{{EW_TOPOLOGY}}'),
      pair('Disposition', 'Retained'),
    ]),
    heading(3, '1.2 North-South fabric (current)'),
    para('The current tier table stays. The platform column is not the target switch model.'),
    table([
      [cell('Tier'), cell('Function'), cell('Platform')],
      [cell('Tier 1'), cell('Host / L2 LAN extension'), cell('')],
      [cell('Tier 2'), cell('Leaf'), cell('')],
      [cell('Tier 3'), cell('Spine'), cell('')],
      [cell('Tier 4'), cell('Super spine'), cell('')],
    ]),
    heading(3, '1.3 Storage and management (current)'),
    table([
      pair('Domain', 'Current'),
      pair('Storage', ''),
      pair('Management', ''),
    ]),
    heading(3, '2. Design changes'),
    para(
      'The From column stays. The target switch platform is the North-South switch model. The target storage platform is Storage vendor. The target management switch is the Management switch model. Edge uses the edge fields.',
    ),
    table([
      [cell('Aspect'), cell('From'), cell('To'), cell('Disposition')],
      [cell('Switch platform'), cell(''), cell(northSouth), cell('Replace')],
      [cell('Storage platform'), cell(''), cell(text(site.storage?.vendor)), cell('Replace')],
      [cell('Management switch'), cell(''), cell(management), cell('Replace')],
      [cell('Edge'), cell(''), cell(edge), cell('New design')],
    ]),
    heading(3, '3. New design elements'),
    heading(3, '3.1 VLAN ID plan'),
    para(
      'VLAN IDs shall be consistent across this cluster and aligned where shared services or edge connectivity exist. This is a requirement section.',
    ),
    bullets([
      'Define the VLAN ID ranges and purposes',
      'Align shared services and edge connectivity',
      'Support the multi-tenant overlay',
      'Document and review the plan before implementation',
    ]),
    heading(3, '3.2 IP subnet ranges'),
    para('IP subnet ranges for this cluster shall be defined. This is a requirement section.'),
    bullets([
      'Underlay subnets for the Layer-3 North-South fabric',
      'Overlay / tenant subnets',
      'Storage attachment subnets',
      'Management and edge subnets',
      'Alignment with existing addressing where shared services require it',
    ]),
    para('Status: To be defined.'),
    heading(3, '3.3 Shared edge'),
    para(
      'A cluster edge function and connectivity to the shared edge shall be defined. VLAN and IP consistency support that edge.',
    ),
    bullets([
      'Define the edge services and attachment points',
      'Establish the connectivity model to the shared edge',
      'Document traffic flows, security boundaries, and multi-tenant implications',
    ]),
    heading(3, '4. Target architecture'),
    table([
      [cell('Domain'), cell('Target design'), cell('Notes')],
      [cell('East-West'), cell(text(site.eastWestFabric)), cell('Retained')],
      [cell('North-South'), cell(northSouth), cell('Platform and architecture change')],
      [cell('Edge'), cell(edge), cell('New')],
      [cell('Storage'), cell(text(site.storage?.vendor)), cell('Replaces the current platform')],
      [cell('Management'), cell(management), cell('Refresh')],
      [cell('VLANs'), cell(''), cell('To be defined')],
      [cell('IP addressing'), cell(''), cell('To be defined')],
    ]),
    heading(3, '5. Items remaining to be defined'),
    table([
      [cell('Item'), cell('Description'), cell('Owner'), cell('Status')],
      [cell('VLAN ID plan'), cell('Consistent VLAN IDs for this cluster and the shared edge'), cell(''), cell('Open')],
      [cell('IP subnet ranges'), cell('Underlay, overlay, storage, management, and edge subnets'), cell(''), cell('Open')],
      [cell('Shared edge design'), cell('Connectivity model to the shared edge'), cell(''), cell('Open')],
      [cell('Switch topology'), cell('Leaf, spine, port counts, oversubscription, and redundancy'), cell(''), cell('Open')],
      [cell('Storage platform'), cell('Final selection and performance / capacity targets'), cell(''), cell('Open')],
      [cell('Host N-S connectivity'), cell('Speeds, NIC counts, and configuration on the new underlay'), cell(''), cell('Open')],
    ]),
    heading(3, '6. Next steps'),
    bullets([
      'Define and review the VLAN ID plan',
      'Allocate and document IP subnet ranges',
      'Design the shared edge connectivity model',
      'Lock the storage platform and the detailed switch topology',
      'Update this BoD to a controlled revision once those items are closed',
    ]),
  ];
}

function platformBlocks(site: SiteBod): BodBlock[] {
  const family = text(site.gpuFamily);
  const rail = railText(site);
  return [
    heading(1, '1. Platform identity'),
    table([
      pair('Attribute', 'This instance'),
      pair('Platform class', '{{PLATFORM_CLASS}}'),
      pair('GPU family', family),
      pair('GPUs per node', '{{GPUS_PER_NODE}} × {{GPU_SKU}}'),
      pair('HBM per GPU / per node', '{{HBM_PER_GPU}} / {{HBM_PER_NODE}}'),
      pair('Host CPUs', '{{HOST_CPU_CLASS}}'),
      pair('In-rack scale-up', '{{SCALEUP_INTERCONNECT}}'),
      pair('East-West NICs (typical)', '{{EW_NICS}}'),
      pair('Front-end (North-South) NICs', '{{FE_NS_NICS}}'),
      pair('Thermal band (per node)', '{{NODE_THERMAL_KW}} kW'),
      pair('Electrical band (per node)', '{{NODE_EDP_KVA}} kVA'),
      pair('Cooling', coolingText(site.coolingMode)),
      pair(
        'Mechanical envelope',
        '{{NODE_U_HEIGHT}} U · rack {{RACK_U}} U · depth {{RACK_DEPTH_MM}} mm · node mass {{NODE_MASS_KG}} kg',
      ),
      pair('GPU rail / form', rail),
      pair('SU baseline (from §1.1)', '{{SU_BASELINE}}'),
      pair('SU count (this build)', storedNumber(site.suCount)),
    ]),
    para(
      'Platform-identity sentences and the §1.1 baseline tables stay template content. Do not invent an SU size for this site.',
    ),
    heading(2, '1.1 Scalable Unit (SU) baselines (canonical)'),
    heading(3, 'Rack Server / HGX'),
    table([
      [cell('Family'), cell('Nodes per SU'), cell('GPUs per SU')],
      [cell('H100, H200, B200'), cell('32'), cell('256')],
      [cell('B300'), cell('72'), cell('576')],
    ]),
    heading(3, 'Rack Scale (NVL72)'),
    table([
      [cell('Family'), cell('Racks per SU'), cell('GPUs per SU')],
      [cell('GB300'), cell('16'), cell('1152')],
      [cell('Vera Rubin'), cell('14'), cell('1008')],
    ]),
  ];
}

function facilityBlocks(site: SiteBod, rack: RackTypeMatrix | undefined): BodBlock[] {
  const wet = kgAndLb(rackText(rack, 'wetWeightKg', 'gpu'));
  const liquid = rackText(rack, 'liquidKw', 'gpu');
  const nameplateKw = rackText(rack, 'nameplateKw', 'gpu');
  const nameplateKva = rackText(rack, 'nameplateKva', 'gpu');
  const basis = text(rack?.operationalPeakBasis);
  const voltage = text(rack?.voltage);
  const power = storedNumber(site.powerBudgetMw);
  const loadWords = basis || 'stated percent of nameplate';
  const airElectrical = [
    'Air: residual air on liquid racks {{RESIDUAL_AIR_KW}}. Aisle strategy {{CHOICE: hot aisle | cold aisle | containment other}}. Plant redundancy {{AIR_PLANT_REDUNDANCY}}.',
    `Electrical: voltage ${voltage || '{{RACK_VOLTAGE}}'}. Site / hall power budget ${power ? `${power} MW` : '{{SITE_POWER_MW}}'}. {{SITE_POWER_KW}} and {{IT_LOAD_KW}} stay. Thermal sized to TDP; electrical sized to EDP — no silent diversity. Planning rack power ${nameplateKw || '{{GPU_RACK_KW}}'} kW / ${nameplateKva || '{{GPU_RACK_KVA}}'} kVA / ${loadWords}. UPS {{UPS_TOPOLOGY}}. Diversity {{DIVERSITY_RULES}}.`,
    'Layout: rack pitch {{RACK_PITCH_MM}} mm. Aisle clearances {{AISLE_CLEARANCE}}. Rear clearance for DLC hoses {{DLC_REAR_CLEARANCE_MM}} mm.',
  ].join(' ');
  return [
    heading(1, '2. Facility design basis (hall)'),
    heading(2, '2.1 Demarcation'),
    table([
      pair('Item', 'Requirement (this instance)'),
      pair(
        'Electrical demarc',
        '{{ELEC_DEMARC}} — typical: load-side PDU output; who owns shop drawings, pairing, and the coordination study',
      ),
      pair(
        'Mechanical demarc',
        '{{MECH_DEMARC}} — typical: isolation valves on facility water; who owns valve-to-manifold and CDU plumbing',
      ),
      pair(
        'Network demarc',
        '{{NET_DEMARC}} — typical: meet-me / carrier handoff versus leaf uplink',
      ),
    ]),
    heading(2, '2.2 Structural and freight'),
    table([
      pair('Item', 'This instance'),
      pair('Governing floor load', '{{FLOOR_LOAD}} or [TBD]'),
      pair('Governing crate / wet weight', wet || 'or [TBD]'),
      pair('Seismic / freight path', '{{FREIGHT_PATH_NOTES}}'),
    ]),
    heading(2, '2.3 Cooling, coolant, and CDU'),
    para(
      'Project cooling conventions (locked): modes include liquid, air, hybrid, and RDHX. Current RDHX vendor = Motivair. CDU topology vendors: in-rack → Dell or Super Micro; end-of-row → Vertiv. Perimeter and air-only have no vendor field. Name the selected OEM only in this site instance.',
    ),
    table([
      pair('Item', 'This instance'),
      pair('Cooling mode', coolingText(site.coolingMode)),
      pair('RDHX vendor (when RDHX)', text(site.rdhxVendor)),
      pair('Liquid-to-air split (hybrid only)', '{{LIQUID_TO_AIR_PCT}} % liquid / {{AIR_PCT}} % air'),
      pair('Coolant', text(site.coolant)),
      pair('Coolant inlet / return band', tempBand(site)),
      pair('Filtration', '{{FILTER_UM}} µm or N/A (air-only)'),
      pair('CDU topology', text(site.cduTopology)),
      pair('CDU vendor (this instance)', cduVendor(site)),
      pair('CDU redundancy', text(site.cduRedundancy)),
      pair('Planning liquid kW / rack', liquid),
      pair('Planning flow', '{{FLOW_LPM}} L/min at design inlet or [TBD]'),
      pair('Air path (residual / air racks)', '{{AIR_PATH_NOTES}}'),
      pair('Cooling notes', text(site.coolingNotes)),
    ]),
    heading(2, '2.4–2.6 Air, Electrical, Layout'),
    para(airElectrical),
  ];
}

function rackBlocks(site: SiteBod, rack: RackTypeMatrix | undefined, counts: InstanceCounts): BodBlock[] {
  const qty = quantityPhrase(site, counts);
  const family = text(site.gpuFamily);
  const typeHeading = family ? `3.2 Type — ${family}` : '3.2 Type';
  return [
    heading(1, '3. Rack type specifications'),
    heading(2, '3.1 Summary matrix'),
    para(
      'Columns stay GPU, East-West, Front-end (North-South), Storage, CPU, Edge, Controller, Management, and Total. Phase headings stay with the template: Phase 1 (3.5 MW), Phase 2 (4.5 MW), Phase 3 (TBD). Thermal sized to TDP; electrical sized to EDP — no silent diversity. Operational peak is a stated percent of nameplate.',
    ),
    para(
      'ASHRAE air class uses the Rack Types field. The air-basis paragraph stays around it: A1 recommended; 18–27 °C.',
    ),
    matrixTable(site, rack),
    heading(3, 'Switch airflow planning'),
    para(
      'Heat-balance estimates for leaf and spine planning. These rise tables stay template content. Rack Types does not fill them.',
    ),
    table([
      [
        cell('Allowable inlet-to-exhaust rise'),
        cell('Airflow per East-West leaf (planning)'),
        cell('Airflow per Front-end leaf (planning)'),
      ],
      [cell('10 °C / 18 °F'), cell('{{EW_LEAF_CFM_10}} CFM'), cell('{{FE_LEAF_CFM_10}} CFM')],
      [cell('15 °C / 27 °F'), cell('{{EW_LEAF_CFM_15}} CFM'), cell('{{FE_LEAF_CFM_15}} CFM')],
      [cell('20 °C / 36 °F'), cell('{{EW_LEAF_CFM_20}} CFM'), cell('{{FE_LEAF_CFM_20}} CFM')],
    ]),
    table([
      pair('Item', 'This instance'),
      pair('East-West leaf heat load basis', '{{EW_LEAF_KW}} kW'),
      pair('Front-end leaf heat load basis', '{{FE_LEAF_KW}} kW'),
      pair('Planning headroom', '{{LEAF_CFM_HEADROOM_PCT}} %'),
      pair('Notes', '{{LEAF_AIRFLOW_NOTES}} or [TBD]'),
    ]),
    heading(2, typeHeading),
    para(
      `{{NODES_RACK_LIQUID}} nodes per rack · {{GPUS_RACK_LIQUID}} GPU per rack · NVLink domain stops at the node. Quantity: ${qty}. Rack pitch, wet weight, floor loading, whips, TCS connections, and flow all Pending confirmation at quote.`,
    ),
    table([
      [cell('Parameter'), cell('Value'), cell('Status')],
      [cell('Quantity'), cell(qty), cell('Pending')],
      [cell('Row and position'), cell('{{TBD}}'), cell('Pending')],
      [cell('SU assignment'), cell('{{SU_#}}'), cell('Pending')],
      [cell('Role in cluster'), cell('NVLink domain stops at the node. Cluster scale-out is the E-W fabric.'), cell('OEM published')],
      [cell('SKU'), cell('{{PRIMARY_PLATFORM}}'), cell('OEM published')],
      [cell('GPUs / CPUs'), cell('{{GPUS_PER_NODE}} × {{GPU_SKU}} · {{HOST_CPU_CLASS}}'), cell('OEM published')],
      [cell('HBM'), cell('{{HBM_PER_GPU}} / {{HBM_PER_NODE}}'), cell('OEM published')],
      [cell('Feed orientation'), cell(feedLabel(site.cduConnection)), cell('Pending')],
      [cell('Service voltage'), cell(text(rack?.voltage)), cell('Pending')],
      [cell('Liquid load'), cell(rackText(rack, 'liquidKw', 'gpu')), cell('Planning bookend')],
      [cell('Air load'), cell(rackText(rack, 'airKw', 'gpu')), cell('Planning bookend')],
      [cell('Weight, wet'), cell(kgAndLb(rackText(rack, 'wetWeightKg', 'gpu'))), cell('Confirm at quote')],
      [cell('Power whips'), cell(rackText(rack, 'powerWhips', 'gpu')), cell('Confirm at quote')],
      [cell('Feed arrangement'), cell(rackText(rack, 'feedTopology', 'gpu')), cell('Confirm at quote')],
      [cell('Power factor'), cell(rackText(rack, 'powerFactor', 'gpu')), cell('Pending')],
      [cell('TCS connections'), cell('{{TCS}}'), cell('Pending')],
      [cell('Rack liquid volume'), cell(''), cell('Pending')],
    ]),
    para('DLC flow at the design inlet stays template content. It is not a create-form field.'),
    table([
      [
        cell('Inlet temperature'),
        cell('L/min per server'),
        cell('Nine servers: L/min'),
        cell('In-row CDU: L/min per server'),
        cell('Nine servers: L/min'),
      ],
      [cell('28°C'), cell('12'), cell('108'), cell('21.8'), cell('196.2')],
      [cell('32°C'), cell('12'), cell('108'), cell('21.8'), cell('196.2')],
      [cell('36°C'), cell('15.8'), cell('142.2'), cell('21.8'), cell('196.2')],
      [cell('40°C'), cell('24.1'), cell('216.9'), cell('21.8'), cell('196.2')],
    ]),
    ...expansionRackBlocks(site),
  ];
}

function expansionRackBlocks(site: SiteBod): BodBlock[] {
  const line = site.racks?.expansion;
  const skipped = line?.notApplicable === true;
  const quantity =
    line?.quantity === 'N/A'
      ? 'N/A'
      : typeof line?.quantity === 'number' && Number.isFinite(line.quantity)
        ? String(line.quantity)
        : '';
  return [
    heading(3, 'Expansion'),
    para(
      'Expansion racks sit with the other rack lines. N/A is a stored response and that line has no quantity, rack type, or cooling.',
    ),
    table([
      pair('Field', 'This site'),
      pair('Expansion', skipped ? 'N/A' : ''),
      pair('Expansion quantity', skipped ? '' : quantity),
      pair('Expansion rack type', skipped ? '' : text(line?.standard)),
      pair('Expansion cooling', skipped ? '' : text(line?.cooling)),
    ]),
  ];
}

function planeValue(notApplicable: boolean | undefined, value: string): string {
  return notApplicable ? 'N/A' : value;
}

function transceiverBlocks(site: SiteBod): BodBlock[] {
  const plan = site.transceivers;
  const northSouth = plan?.northSouth;
  const eastWest = plan?.eastWest;
  const management = plan?.management;
  const netris = site.netris;
  return [
    heading(2, '6.2 Transceivers'),
    para(
      'North-South, East-West, and management-network transceiver quantities for this site. Optic type is MMF or SMF. N/A on a plane is a stored response. A blank cell is not stored on the record.',
    ),
    table([
      pair('Field', 'This site'),
      pair(
        'North-South quantity host to leaf',
        planeValue(northSouth?.notApplicable, storedNumber(northSouth?.hostToLeaf)),
      ),
      pair(
        'North-South quantity leaf to spine',
        planeValue(northSouth?.notApplicable, storedNumber(northSouth?.leafToSpine)),
      ),
      pair(
        'North-South quantity spine to edge',
        planeValue(northSouth?.notApplicable, storedNumber(northSouth?.spineToEdge)),
      ),
      pair(
        'North-South optic type',
        planeValue(northSouth?.notApplicable, text(northSouth?.opticType)),
      ),
      pair(
        'East-West quantity host to leaf',
        planeValue(eastWest?.notApplicable, storedNumber(eastWest?.hostToLeaf)),
      ),
      pair(
        'East-West quantity leaf to spine',
        planeValue(eastWest?.notApplicable, storedNumber(eastWest?.leafToSpine)),
      ),
      pair(
        'East-West quantity spine to superspine',
        planeValue(eastWest?.notApplicable, storedNumber(eastWest?.spineToSuperspine)),
      ),
      pair('East-West optic type', planeValue(eastWest?.notApplicable, text(eastWest?.opticType))),
      pair(
        'Management network quantity management switch to management aggregation',
        storedNumber(management?.switchToAggregation),
      ),
    ]),
    heading(2, '6.3 Netris'),
    para(
      'Netris control plane for this site. Softgate count and placement are stored with the site. A blank cell was not entered.',
    ),
    table([
      pair('Field', 'This site'),
      pair('Softgate count', storedNumber(netris?.softgateCount)),
      pair('Placement', text(netris?.placement)),
    ]),
    ...subnetWordBlocks(site),
  ];
}

function subnetWordBlocks(site: SiteBod): BodBlock[] {
  const rows: string[][] = [['Group', 'Line', 'IP subnet', 'VLAN', 'Device']];
  for (const group of SUBNET_VLAN_GROUPS) {
    const lines = site.subnetVlans?.[group.key] ?? [];
    lines.forEach((line, index) => {
      if (line?.notApplicable) {
        rows.push([group.label, String(index + 1), 'N/A', '', '']);
        return;
      }
      const subnet = text(line?.subnet);
      const vlan = text(line?.vlan);
      const device = group.key === 'backend' ? text(line?.role) : '';
      if (!subnet && !vlan && !device) return;
      rows.push([group.label, String(index + 1), subnet, vlan, device]);
    });
  }
  const intro =
    'Front End, Services, Storage, Backend, and Management. N/A on a line is a stored response and that line has no subnet, VLAN, or device. A blank cell was not entered.';
  if (rows.length === 1) {
    return [heading(2, '6.4 IP Subnet and VLAN'), para(intro)];
  }
  return [
    heading(2, '6.4 IP Subnet and VLAN'),
    para(intro),
    table(rows.map((row) => row.map((value) => cell(value)))),
  ];
}

function middleBlocks(site: SiteBod): BodBlock[] {
  const fabric = text(site.eastWestFabric);
  return [
    heading(1, '4. Deployment schedule'),
    para(
      'Positions from the A/B end of each row. Load is TDP. Add an EDP column if anyone claims diversity — default is none. The row plan stays template content.',
    ),
    table([
      [cell('Row'), cell('SU'), cell('Compute A'), cell('E-W'), cell('N-S / support'), cell('Racks'), cell('Load kW')],
      [cell('R1'), cell('{{SU1}}'), cell('{{R1A}}'), cell('{{R1EW}}'), cell('{{R1S}}'), cell('{{R1N}}'), cell('{{R1KW}}')],
      [cell('R2'), cell('{{SU1}}'), cell('{{R2A}}'), cell('{{R2EW}}'), cell('{{R2S}}'), cell('{{R2N}}'), cell('{{R2KW}}')],
      [cell('R3'), cell('{{SU2}}'), cell('{{R3A}}'), cell('{{R3EW}}'), cell('{{R3S}}'), cell('{{R3N}}'), cell('{{R3KW}}')],
      [cell('R4'), cell('{{SU2}}'), cell('{{R4A}}'), cell('{{R4EW}}'), cell('{{R4S}}'), cell('{{R4N}}'), cell('{{R4KW}}')],
      [cell('R5–R6'), cell('{{PU3}}'), cell('support'), cell('{{EW_SUP}}'), cell('{{NS_SUP}}'), cell('{{RN}}'), cell('{{RKW}}')],
      [cell('R7–R8'), cell('{{P4}}'), cell('reserved'), cell('spare leaf slots'), cell('spare leaf slots'), cell('0'), cell('—')],
      [cell('TOTAL'), cell(''), cell('{{TA}}'), cell('{{TEW}}'), cell(''), cell('{{TN}}'), cell('{{TKW}}')],
    ]),
    table([
      [cell('Check'), cell('Rule'), cell('This instance')],
      [cell('Qty reconcile'), cell('Section 3 quantity = Section 4 column total'), cell('{{RECON_QTY}}')],
      [cell('Thermal'), cell('CDU + air ≥ Σ TDP at design inlet, N+1'), cell('{{RECON_T}}')],
      [cell('Electrical'), cell('PDU / UPS / feeder ≥ Σ EDP'), cell('{{RECON_E}}')],
      [cell('E-W ports'), cell('Non-blocking inside POD, or stated oversub'), cell('{{RECON_EW}}')],
    ]),
    heading(1, '5. Open items'),
    table([
      [cell('ID'), cell('Item'), cell('Owner'), cell('Due'), cell('Status')],
      [cell('OI-01'), cell('Named integrator quote vs pre-filled TDP/EDP'), cell('{{OWNER}}'), cell('{{DUE_01}}'), cell('Pending')],
      [cell('OI-02'), cell('Thermals report: flow vs inlet, liquid volume, residual CFM'), cell('{{OWNER}}'), cell('{{DUE_02}}'), cell('Pending')],
      [cell('OI-03'), cell('Cabinet standard and crate path'), cell('{{OWNER}}'), cell('{{DUE_03}}'), cell('Pending')],
      [cell('OI-04'), cell('Whip count, connector, pairing / failover study'), cell('{{OWNER}}'), cell('{{DUE_04}}'), cell('Pending')],
      [cell('OI-05'), cell('TCS geometry, UQD, hose clearance, CDU topology'), cell('{{OWNER}}'), cell('{{DUE_05}}'), cell('Pending')],
      [cell('OI-06'), cell('E-W leaf BOM matched to NIC generation and port count'), cell('{{OWNER}}'), cell('{{DUE_06}}'), cell('Pending')],
      [cell('OI-07'), cell('Storage attachment fabric (E-W / N-S / dual-home)'), cell('{{OWNER}}'), cell('{{DUE_07}}'), cell('Pending')],
      [cell('OI-08'), cell('Row plan quantities locked'), cell('{{OWNER}}'), cell('{{DUE_08}}'), cell('Pending')],
    ]),
    heading(1, '6. Network transit — N-S and E-W'),
    table([
      [cell('Phase'), cell('Direction'), cell('What this SKU does to the fabric')],
      [cell('Ingest'), cell('N-S'), cell('Unchanged physically. Volume is dataset size, not GPU generation.')],
      [cell('Shuffle / feature store'), cell('E-W'), cell('TBD')],
      [cell('Training collectives'), cell('E-W'), cell('In-node all-reduce stays on NVLink. Scale-out is the East-West NIC template ({{GPU_EW_NICS}}). A liquid rack port count stays with {{GPUS_RACK_LIQUID}}.')],
      [cell('Checkpoint'), cell('E-W (+ some N-S)'), cell('Burst writes.')],
      [cell('Inference serve'), cell('N-S + E-W'), cell('KV-cache sync across nodes is E-W. User/API traffic is N-S.')],
    ]),
    para(
      'E-W port count and speed stay with the platform template ({{EW_NICS}}, {{EW_NIC_SPEED}}). Lossless domain stays with {{EW_QOS}} and {{QOS}}.',
    ),
    heading(2, '6.1 Fabric bookends'),
    table([
      pair('Item', 'This instance'),
      pair('E-W technology', fabric),
      pair('E-W oversubscription', '{{EW_OVERSUB}}'),
      pair('N-S technology', '{{FE_NS_TECH}}'),
      pair('Storage attachment', '{{STOR_ATT}}'),
      pair('Lossless domain', '{{EW_QOS}} {{QOS}}'),
    ]),
    ...transceiverBlocks(site),
    heading(1, '7. Checklist'),
    table([
      [cell('Check'), cell('Evidence'), cell('Status')],
      [cell('Integrator quote matches pre-filled TDP/EDP'), cell('Quote + Section 3.2'), cell('Pending')],
      [cell('Floor load vs wet rack'), cell('Structural calc vs the wet-weight field'), cell('Pending')],
      [cell('Freight path vs crate'), cell('Survey vs the integrator crate'), cell('Pending')],
      [cell('TCS / CDU vs liquid kW + flow'), cell('TCS calc'), cell('Pending')],
      [cell('Whips and pairing'), cell('Shop drawings'), cell('Pending')],
      [cell('E-W ports vs NIC generation × GPU count'), cell('Port map'), cell('Pending')],
      [cell('Spare compute, optics, UQD, hose'), cell('Spare BOM'), cell('Pending')],
    ]),
  ];
}

function standardsBlocks(site: SiteBod, rack: RackTypeMatrix | undefined): BodBlock[] {
  const family = text(site.gpuFamily);
  const rail = railText(site);
  const fabric = text(site.eastWestFabric);
  const coolant = text(site.coolant);
  const band = tempBand(site);
  const topology = text(site.cduTopology);
  const vendor = cduVendor(site);
  const redundancy = text(site.cduRedundancy);
  const liquid = rackText(rack, 'liquidKw', 'gpu');
  const voltage = text(rack?.voltage);
  const prepared = text(site.preparedBy);
  const cduStandard = [topology, vendor].filter(Boolean).join(' / ');
  const cduValue = [vendor, liquid ? `${liquid} kW planning liquid` : ''].filter(Boolean).join('; ');
  return [
    heading(1, '8. Technology Design Standards (Internal Reference)'),
    para(
      'These tables lock the technology standards and design rules used for this site. Shared with the operator for interface awareness. Update “This instance” columns when the integrator quote lands. Standard, baseline, and rationale columns stay. A This instance cell that repeats fabric, coolant, CDU, or prepared by uses the stored field.',
    ),
    heading(2, '8.1 Technology Standards Summary Matrix'),
    table([
      [cell('Domain'), cell('Standard / baseline'), cell('This instance'), cell('Notes')],
      [cell('GPU family / platform'), cell(family), cell('{{PLATFORM_CERT}}'), cell('')],
      [cell('GPU rail / SU baseline'), cell(rail ? `${rail} / {{SU_BASELINE}}` : '{{SU_BASELINE}}'), cell('See §1.1'), cell('Canonical; do not invent an SU size')],
      [cell('Scale-up'), cell('{{SCALEUP_INTERCONNECT}}'), cell(''), cell('Domain stops at the node (HGX) or the NVL72 rack domain')],
      [cell('East-West fabric'), cell('Quantum-X800 IB or Spectrum-X'), cell(fabric), cell('GPU-to-GPU; IB or Ethernet/RoCEv2')],
      [cell('Front-end (North-South)'), cell('{{FE_NS_TECH}}'), cell('See the network module'), cell('Ethernet access to nodes')],
      [cell('Cooling mode'), cell(coolingText(site.coolingMode)), cell('{{COOLING_INSTANCE}}'), cell('RDHX vendor → Motivair (current) when RDHX')],
      [cell('Cooling fluid'), cell(coolant), cell(band || '{{COOLANT_BAND_SUMMARY}}'), cell('DLC / liquid path when liquid, hybrid, or RDHX as applicable')],
      [cell('CDU'), cell(cduStandard), cell(redundancy), cell('in-rack: Dell or Super Micro; end-of-row: Vertiv')],
      [cell('Host CPUs'), cell('{{HOST_CPU_CLASS}}'), cell('Integrator BOM'), cell('')],
      [cell('Storage attach'), cell('{{STOR_ATT}}'), cell('See the storage module'), cell('')],
      [cell('Management'), cell('{{MGMT_STACK}}'), cell('See the network module'), cell('BMC / iDRAC / IPMI / iLO and device management')],
    ]),
    heading(2, '8.2 Network Technology Standards'),
    table([
      [cell('Item'), cell('Standard / design rule'), cell('This instance'), cell('Rationale')],
      [cell('E-W technology'), cell('Quantum-X800 IB or Spectrum-X'), cell(fabric), cell('IB for collectives; Spectrum-X for an Ethernet ecosystem')],
      [cell('Port speed and NICs'), cell('{{EW_NICS}}'), cell('{{EW_PORTS_PER_RACK}}'), cell('Non-blocking inside the POD is the target')],
      [cell('Topology'), cell('Rail-optimized or fat-tree; non-blocking within the POD'), cell('{{EW_OS}}'), cell('Protect collective performance')],
      [cell('Congestion / lossless'), cell('Credit-based (IB) or RoCE + PFC/ECN'), cell('{{QOS}}'), cell('Isolate collectives from checkpoint bursts')],
      [cell('Cabling / optics'), cell('{{EW_OPTICS}}'), cell('Pending integrator'), cell('Match the reference or certified BOM')],
      [cell('Management plane'), cell('Separate management network'), cell('{{MGMT_NET}}'), cell('Isolation from the data plane')],
      [cell('QoS / traffic classes'), cell('Dedicated classes for collectives, checkpoint, storage, and management'), cell('Explicit mapping required'), cell('Prevent incast interference')],
    ]),
    heading(2, '8.3 Compute / GPU Platform Standards'),
    table([
      [cell('Component'), cell('Baseline / standard'), cell('This instance'), cell('Owner')],
      [cell('GPU firmware / VBIOS'), cell('Vendor published for {{GPU_SKU}}'), cell('{{GPU_FW}} or [TBD]'), cell(`Integrator + ${prepared}`)],
      [cell('Host OS / CUDA / driver'), cell('{{GPU_SW_STACK}}'), cell('Version lock: {{GPU_SW_VERSION}}'), cell('Internal')],
      [cell('BIOS / UEFI'), cell('Power, memory, PCIe per vendor RA'), cell('{{GPU_BIOS}}'), cell('Integrator')],
      [cell('Host memory'), cell('{{GPU_HOST_MEMORY}}'), cell('Confirm vs BOM'), cell('Design')],
      [cell('Local NVMe'), cell('{{GPU_NVME}}'), cell('Boot + scratch'), cell('Design')],
      [cell('Precision / workload'), cell('{{GPU_PRECISION}}'), cell('Workload-dependent'), cell('Internal')],
    ]),
    heading(2, '8.4 Storage Attachment and Data Path Standards'),
    table([
      [cell('Path'), cell('Fabric'), cell('Protocol / technology'), cell('Isolation rule')],
      [cell('Checkpoint / shuffle'), cell('E-W'), cell('Parallel FS or high-performance object'), cell('Separate from a pure collective leaf if possible')],
      [cell('Dataset ingest / serve'), cell('N-S or dual-home'), cell('S3-compatible or equivalent'), cell('N-S preferred for user/API traffic')],
      [cell('Local scratch'), cell('Node NVMe'), cell('Direct'), cell('Not for durable checkpoint')],
      [cell('Multi-site / object'), cell('N-S'), cell('S3-compatible'), cell('{{STOR_MULTISITE}}')],
    ]),
    heading(2, '8.5 Management, Observability, and Access Standards'),
    table([
      [cell('Area'), cell('Standard'), cell('This instance'), cell('Notes')],
      [cell('BMC / HMC'), cell('Redfish + OEM'), cell('Per node'), cell('Out-of-band access model')],
      [cell('Telemetry'), cell('GPU, NIC, fabric, power, thermal'), cell('Streaming to a central system'), cell('Include interconnect metrics')],
      [cell('Cluster orchestration'), cell('{{GPU_ORCH}}'), cell(''), cell('Matches the internal stack')],
      [cell('Identity / access'), cell('LDAP or equivalent with role tiers'), cell('Read-only, read-write, admin'), cell('Documented roles')],
      [cell('Logging'), cell('Centralized, with a retention policy'), cell('Site standard'), cell('Include fabric and storage')],
    ]),
    heading(2, '8.6 Cooling, Power, and Physical Interface Standards'),
    table([
      [cell('Item'), cell('Standard / spec'), cell('Value'), cell('Status')],
      [cell('Coolant'), cell(coolant), cell(band ? `${band} · {{FILTER_UM}} µm` : '{{FILTER_UM}} µm'), cell('[TBD]')],
      [cell('CDU'), cell([topology, redundancy].filter(Boolean).join(' ')), cell(cduValue), cell('Confirm topology')],
      [cell('Quick disconnects'), cell('UQD or equivalent'), cell('{{TCS}}'), cell('Pending')],
      [cell('PDU / power shelves'), cell(`${voltage || '{{GPU_VOLTAGE}}'}; monitoring capable`), cell('{{PDU_AMPS}}'), cell('[TBD]')],
      [cell('Redundancy'), cell('2N at rack PDU; node PSU as stated'), cell('As stated'), cell('No silent diversity')],
    ]),
    heading(2, '8.7 Compliance, Certification, and Testing Standards'),
    table([
      [cell('Category'), cell('Standard'), cell('Application'), cell('Evidence required')],
      [cell('Thermal (air path)'), cell('{{THERMAL_STD}}'), cell('Inlet windows'), cell('Integrator + site')],
      [cell('Platform certification'), cell('{{PLATFORM_CERT}}'), cell('{{GPU_SKU}}'), cell('Quote / certificate')],
      [cell('Cabling'), cell('{{CABLING_STD}}'), cell('Fiber plant'), cell('Site survey')],
      [cell('Validation'), cell('{{ACCEPTANCE_TESTS}}'), cell('Acceptance'), cell('Test plan')],
      [cell('Floor / seismic'), cell('Local code + wet-weight check'), cell('Once quoted'), cell('Structural calc')],
    ]),
  ];
}

function appendixBlocks(): BodBlock[] {
  return [
    heading(1, 'Appendix — Planning numbers and caveats'),
    para(
      'Pre-filled figures compiled from public integrator material are bookends only until the integrator quote lands. Integrator variance is real (shelf count, cabinet width, in-rack vs remote CDU, exact TDP/EDP). Treat every template number as a bookend. All dependent on OEM selection. Do not invent site-specific facts in this copy.',
    ),
    bullets([
      'Pre-filled example numbers from OEM marketing or prior sites are bookends only until the integrator quote lands.',
      'Integrator variance is real (shelf count, cabinet width, in-rack vs remote CDU, exact TDP/EDP).',
      'Do not invent site-specific facts in this template copy; leave blanks and open items.',
    ]),
    table([
      pair('Source class', 'Used for'),
      pair('', ''),
      pair('', ''),
    ]),
  ];
}

export function buildBodDocument(site: SiteBod, rack?: RackTypeMatrix): BodOutputDocument {
  const counts = instanceCounts(site);
  const blocks = [
    ...coverBlocks(site),
    ...refitBlocks(site, counts),
    ...platformBlocks(site),
    ...facilityBlocks(site, rack),
    ...rackBlocks(site, rack, counts),
    ...middleBlocks(site),
    ...standardsBlocks(site, rack),
    ...appendixBlocks(),
  ];
  return {
    filename: `${safeName(site)}-basis-of-design.docx`,
    title: 'Platform Basis of Design',
    blocks,
  };
}

export function bodBlockText(doc: BodOutputDocument): string {
  return doc.blocks
    .map((block) => {
      if (block.kind === 'heading' || block.kind === 'p') return block.text;
      if (block.kind === 'bullets') return block.items.join('\n');
      return block.rows
        .map((row) => row.map((entry) => entry.text).join('\t'))
        .join('\n');
    })
    .join('\n');
}

/** First table cell to the right of `label`, or undefined when the row is absent. */
export function tableValue(doc: BodOutputDocument, label: string): string | undefined {
  for (const block of doc.blocks) {
    if (block.kind !== 'table') continue;
    for (const row of block.rows) {
      if (row[0]?.text === label) return row[1]?.text ?? '';
    }
  }
  return undefined;
}
