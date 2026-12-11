import { defaultStandards } from '../data/seed';
import { coolingModeLabel } from '../data/cooling';
import { CHECK_STATUS_LABEL, evaluateSite } from './engineering';
import { formatWhen } from './revision';
import {
  RACK_METRICS,
  RACK_ROLES,
  REVISION_LABEL,
  SUBNET_VLAN_GROUPS,
  type CatalogItem,
  type CoolingMode,
  type NetworkSwitchPlan,
  type ProjectStandards,
  type RackCellValue,
  type RackQuantity,
  type RackTypeMatrix,
  type SiteBod,
  type SubnetVlanLine,
  type ValidationFailure,
} from '../types/models';

export interface ReportField {
  label: string;
  value: string;
}

export type ReportPart =
  | { kind: 'fields'; heading?: string; fields: ReportField[] }
  | { kind: 'table'; heading?: string; headers: string[]; rows: string[][] }
  | { kind: 'prose'; heading?: string; text: string };

export interface ReportSection {
  heading: string;
  parts: ReportPart[];
}

export interface DistributionReport {
  title: string;
  /** Project-name file stem, without an extension. */
  downloadBase: string;
  filename: string;
  intro: string;
  sections: ReportSection[];
}

/** True only while one synchronous report build is keeping empty values. */
let keepEmpty = false;

const KNOWN_SITE_KEYS = new Set([
  'id',
  'templateId',
  'name',
  'preparedBy',
  'loginUser',
  'siteCode',
  'location',
  'powerBudgetMw',
  'coolingCapability',
  'gpuFamily',
  'gpuRail',
  'hgxNodeCount',
  'nvl72RackCount',
  'gpuCount',
  'gpuCountKept',
  'eastWestFabric',
  'racks',
  'suCount',
  'suBaselineOverride',
  'northSouth',
  'eastWest',
  'cpu',
  'storage',
  'edgeNetwork',
  'netris',
  'coolingMode',
  'coolant',
  'cduTopology',
  'airInletTemperature',
  'airCfmRequirements',
  'coolingNotes',
  'status',
  'approvedBy',
  'approvedAt',
  'issuedAt',
  'sla',
  'management',
  'transceivers',
  'subnetVlans',
  'validation',
  'notes',
  'artifactLink',
  'artifactFileName',
  'artifactBody',
  'artifactBinaryBase64',
  'artifactMimeType',
  'createdAt',
  'updatedAt',
  'projectScope',
]);

const RACK_LINES: {
  key:
    | 'gpu'
    | 'cpu'
    | 'storage'
    | 'edge'
    | 'demarc'
    | 'eastWestNetwork'
    | 'northSouthNetwork'
    | 'expansion';
  label: string;
}[] = [
  { key: 'gpu', label: 'GPU racks' },
  { key: 'cpu', label: 'CPU racks' },
  { key: 'storage', label: 'Storage racks' },
  { key: 'edge', label: 'Edge racks' },
  { key: 'demarc', label: 'Demarc racks' },
  { key: 'eastWestNetwork', label: 'East-West network' },
  { key: 'northSouthNetwork', label: 'North-South network' },
  { key: 'expansion', label: 'Expansion' },
];

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function addText(fields: ReportField[], label: string, value: unknown) {
  const v = text(value);
  if (v || keepEmpty) fields.push({ label, value: v });
}

function addNumber(fields: ReportField[], label: string, value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    fields.push({ label, value: String(value) });
    return;
  }
  if (keepEmpty) fields.push({ label, value: '' });
}

function addBool(fields: ReportField[], label: string, value: unknown) {
  if (typeof value === 'boolean') {
    fields.push({ label, value: value ? 'Yes' : 'No' });
    return;
  }
  if (keepEmpty) fields.push({ label, value: '' });
}

function addWhen(fields: ReportField[], label: string, value: unknown) {
  const v = text(value);
  if (v) fields.push({ label, value: formatWhen(v) });
  else if (keepEmpty) fields.push({ label, value: '' });
}

function fieldsPart(heading: string | undefined, fields: ReportField[]): ReportPart | null {
  if (!fields.length) return null;
  return heading ? { kind: 'fields', heading, fields } : { kind: 'fields', fields };
}

function pushSection(
  sections: ReportSection[],
  heading: string,
  parts: Array<ReportPart | null>,
) {
  const kept = parts.filter((part): part is ReportPart => part != null);
  if (kept.length) sections.push({ heading, parts: kept });
}

function safeName(site: SiteBod): string {
  return (site.name || site.siteCode || site.id).replace(/[^\w.-]+/g, '_');
}

function labelFromKey(key: string): string {
  if (key === 'projectScope') return 'Project scope';
  const spaced = key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function coolingLabel(mode: string): string {
  if (mode === 'liquid' || mode === 'air' || mode === 'hybrid' || mode === 'rdhx') {
    return coolingModeLabel(mode as CoolingMode);
  }
  return mode;
}

function switchPart(heading: string, plan: NetworkSwitchPlan, fabric?: string): ReportPart | null {
  const fields: ReportField[] = [];
  if (fabric !== undefined) addText(fields, 'East-West fabric', fabric);
  addNumber(fields, 'Leaf count', plan?.leafCount);
  addNumber(fields, 'Spine count', plan?.spineCount);
  addNumber(fields, 'Super Spine count', plan?.superSpineCount);
  addText(fields, 'Manufacturer', plan?.manufacturer);
  addText(fields, 'Switch model', plan?.model);
  addText(fields, 'Switch type', plan?.type);
  addText(fields, 'Notes', plan?.notes);
  return fieldsPart(heading, fields);
}

function addQuantity(fields: ReportField[], label: string, value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    fields.push({ label, value: String(value) });
    return;
  }
  if (keepEmpty) fields.push({ label, value: '' });
}

/** Transceivers are listed for every site. Quantities that were not entered are left out. */
function transceiverParts(site: SiteBod): ReportPart[] {
  const plan = site.transceivers;
  const northSouth: ReportField[] = [];
  if (plan?.northSouth?.notApplicable) {
    northSouth.push({ label: 'N/A', value: 'Yes' });
  }
  if (!plan?.northSouth?.notApplicable || keepEmpty) {
    addQuantity(northSouth, 'Quantity host to leaf', plan?.northSouth?.notApplicable ? null : plan?.northSouth?.hostToLeaf);
    addQuantity(northSouth, 'Quantity leaf to spine', plan?.northSouth?.notApplicable ? null : plan?.northSouth?.leafToSpine);
    addQuantity(northSouth, 'Quantity spine to edge', plan?.northSouth?.notApplicable ? null : plan?.northSouth?.spineToEdge);
    addText(northSouth, 'Optic type', plan?.northSouth?.notApplicable ? '' : plan?.northSouth?.opticType);
  }
  const eastWest: ReportField[] = [];
  if (plan?.eastWest?.notApplicable) {
    eastWest.push({ label: 'N/A', value: 'Yes' });
  }
  if (!plan?.eastWest?.notApplicable || keepEmpty) {
    addQuantity(eastWest, 'Quantity host to leaf', plan?.eastWest?.notApplicable ? null : plan?.eastWest?.hostToLeaf);
    addQuantity(eastWest, 'Quantity leaf to spine', plan?.eastWest?.notApplicable ? null : plan?.eastWest?.leafToSpine);
    addQuantity(eastWest, 'Quantity spine to superspine', plan?.eastWest?.notApplicable ? null : plan?.eastWest?.spineToSuperspine);
    addText(eastWest, 'Optic type', plan?.eastWest?.notApplicable ? '' : plan?.eastWest?.opticType);
  }
  const management: ReportField[] = [];
  addQuantity(
    management,
    'Quantity management switch to management aggregation',
    plan?.management?.switchToAggregation,
  );
  return [fieldsPart('North-South', northSouth), fieldsPart('East-West', eastWest), fieldsPart('Management network', management)].filter(
    (part): part is ReportPart => part != null,
  );
}

function subnetPart(
  heading: string,
  lines: SubnetVlanLine[] | undefined,
  backend = false,
): ReportPart | null {
  const rows = (lines ?? [])
    .map((line) => {
      if (line?.notApplicable) return backend ? ['N/A', '', ''] : ['N/A', ''];
      const subnet = text(line?.subnet);
      const vlan = text(line?.vlan);
      const role = text(line?.role);
      if (backend) return [subnet, vlan, role];
      return [subnet, vlan];
    })
    .filter((row) => keepEmpty || row.some((cell) => cell));
  if (!rows.length) {
    if (!keepEmpty) return null;
    const headers = backend ? ['IP subnet', 'VLAN', 'Device'] : ['IP subnet', 'VLAN'];
    return { kind: 'table', heading, headers, rows: [headers.map(() => '')] };
  }
  return {
    kind: 'table',
    heading,
    headers: backend ? ['IP subnet', 'VLAN', 'Device'] : ['IP subnet', 'VLAN'],
    rows,
  };
}

function quantityText(value: RackQuantity | undefined): string {
  if (value === 'N/A') return 'N/A';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function cellText(value: RackCellValue | undefined): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return text(value);
}

function failureRows(failures: ValidationFailure[]): string[][] {
  return failures.map((failure) => [
    text(failure.rule),
    text(failure.detail),
    text(failure.id),
  ]);
}

function primitiveField(key: string, value: unknown): ReportField | null {
  if (typeof value === 'string') {
    const v = value.trim();
    if (!v) return null;
    if (v.length > 4000 && /^[A-Za-z0-9+/=\s]+$/.test(v)) {
      return {
        label: labelFromKey(key),
        value: 'Stored value present. Not inlined in this report.',
      };
    }
    return { label: labelFromKey(key), value: v };
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { label: labelFromKey(key), value: String(value) };
  }
  if (typeof value === 'boolean') {
    return { label: labelFromKey(key), value: value ? 'Yes' : 'No' };
  }
  return null;
}

function extraSiteFields(site: SiteBod): ReportField[] {
  const raw = site as unknown as Record<string, unknown>;
  const fields: ReportField[] = [];
  for (const key of Object.keys(raw)) {
    if (KNOWN_SITE_KEYS.has(key)) continue;
    const field = primitiveField(key, raw[key]);
    if (field) fields.push(field);
    else if (raw[key] && typeof raw[key] === 'object') {
      const encoded = JSON.stringify(raw[key]);
      if (encoded && encoded !== '{}' && encoded !== '[]' && encoded !== 'null') {
        fields.push({ label: labelFromKey(key), value: encoded });
      }
    }
  }
  return fields;
}

function rackMatrixSection(rack: RackTypeMatrix | undefined): ReportPart[] {
  if (!rack) return [];
  const fields: ReportField[] = [];
  addText(fields, 'Matrix id', rack.id);
  addText(fields, 'Site BoD id', rack.siteBodId);
  addText(fields, 'Site label', rack.siteLabel);
  addText(fields, 'GPU family label', rack.gpuFamilyLabel);
  addText(fields, 'Operational peak basis', rack.operationalPeakBasis);
  addText(fields, 'Target supply air (°C)', rack.supplyAirC);
  addText(fields, 'Max supply air (°C)', rack.supplyAirMaxC);
  addText(fields, 'ASHRAE air class', rack.ashraeClass);
  addText(fields, 'Height (mm)', rack.heightMm);
  addText(fields, 'Width (mm)', rack.widthMm);
  addText(fields, 'Depth (mm)', rack.depthMm);
  addText(fields, 'Voltage', rack.voltage);
  addWhen(fields, 'Updated', rack.updatedAt);

  const activeRoles = RACK_ROLES.filter((role) =>
    RACK_METRICS.some((metric) => cellText(rack.cells?.[metric.key]?.[role.key])),
  );
  const rows = RACK_METRICS.flatMap((metric) => {
    const cells = activeRoles.map((role) => cellText(rack.cells?.[metric.key]?.[role.key]));
    if (cells.every((cell) => !cell)) return [];
    const label = metric.unit ? `${metric.label} (${metric.unit})` : metric.label;
    return [[label, ...cells]];
  });

  const parts: ReportPart[] = [];
  const fieldPart = fieldsPart(undefined, fields);
  if (fieldPart) parts.push(fieldPart);
  if (rows.length && activeRoles.length) {
    parts.push({
      kind: 'table',
      heading: 'Rack type summary',
      headers: ['Parameter', ...activeRoles.map((role) => role.label)],
      rows,
    });
  }

  const raw = rack as unknown as Record<string, unknown>;
  const known = new Set([
    'id',
    'siteBodId',
    'siteLabel',
    'gpuFamilyLabel',
    'cells',
    'operationalPeakBasis',
    'supplyAirC',
    'supplyAirMaxC',
    'ashraeClass',
    'heightMm',
    'widthMm',
    'depthMm',
    'voltage',
    'updatedAt',
  ]);
  const extras: ReportField[] = [];
  for (const key of Object.keys(raw)) {
    if (known.has(key)) continue;
    const field = primitiveField(key, raw[key]);
    if (field) extras.push(field);
  }
  const extraPart = fieldsPart('Other matrix fields', extras);
  if (extraPart) parts.push(extraPart);
  return parts;
}

export function buildDistributionReport(
  site: SiteBod,
  options?: {
    templateName?: string;
    rack?: RackTypeMatrix;
    standards?: ProjectStandards;
    catalog?: CatalogItem[];
    /** Keep every field in the structure. Empty values stay blank. */
    keepEmpty?: boolean;
  },
): DistributionReport {
  keepEmpty = options?.keepEmpty === true;
  const sections: ReportSection[] = [];

  const identity: ReportField[] = [];
  addText(identity, 'Template', options?.templateName);
  addText(identity, 'Template id', site.templateId);
  addText(identity, 'Project / BoD name', site.name);
  addText(identity, 'Prepared by', site.preparedBy);
  identity.push({ label: 'Login user', value: text(site.loginUser) });
  addText(identity, 'Project scope', (site as SiteBod & { projectScope?: unknown }).projectScope);
  pushSection(sections, 'Site Project Name', [fieldsPart(undefined, identity)]);

  const siteInfo: ReportField[] = [];
  addText(siteInfo, 'Site Code', site.siteCode);
  addText(siteInfo, 'Site location', site.location);
  addNumber(siteInfo, 'Capacity — power (MW)', site.powerBudgetMw);
  addText(siteInfo, 'Cooling capability', site.coolingCapability);
  addText(siteInfo, 'SLA', site.sla);
  addText(siteInfo, 'Unstructured brief', site.notes);
  pushSection(sections, 'Site Information', [fieldsPart(undefined, siteInfo)]);

  const gpu: ReportField[] = [];
  addText(gpu, 'Platform — GPU family', site.gpuFamily);
  addText(gpu, 'Platform — GPU rail', site.gpuRail);
  addNumber(gpu, 'SU count', site.suCount);
  addText(gpu, 'SU baseline override', site.suBaselineOverride);
  addNumber(gpu, 'HGX node count', site.hgxNodeCount);
  addNumber(gpu, 'NVL72 rack count', site.nvl72RackCount);
  addNumber(gpu, 'GPU count', site.gpuCount);
  addBool(gpu, 'GPU count kept', site.gpuCountKept);
  pushSection(sections, 'GPU Family', [fieldsPart(undefined, gpu)]);

  pushSection(sections, 'Network switches', [
    switchPart('North-South', site.northSouth),
    switchPart('East-West', site.eastWest, site.eastWestFabric),
    switchPart('Management', site.management),
  ]);

  sections.push({ heading: 'Transceivers', parts: transceiverParts(site) });

  pushSection(
    sections,
    'IP Subnet and VLAN',
    SUBNET_VLAN_GROUPS.map((group) =>
      subnetPart(group.label, site.subnetVlans?.[group.key], group.key === 'backend'),
    ),
  );

  const rackRows = RACK_LINES.flatMap((line) => {
    const row = site.racks?.[line.key];
    if (row?.notApplicable) return [[line.label, 'N/A', '', '']];
    const quantity = quantityText(row?.quantity);
    const standard = text(row?.standard);
    const cooling = text(row?.cooling);
    if (!keepEmpty && !quantity && !standard && !cooling) return [];
    return [[line.label, quantity, standard, cooling]];
  });
  const rackCooling: ReportField[] = [];
  addText(rackCooling, 'Cooling', site.racks?.cooling);
  pushSection(sections, 'Racks', [
    rackRows.length
      ? {
          kind: 'table',
          headers: ['Line', 'Quantity', 'Rack type', 'Cooling'],
          rows: rackRows,
        }
      : null,
    fieldsPart(undefined, rackCooling),
  ]);

  const cpu: ReportField[] = [];
  if (site.cpu?.notApplicable) cpu.push({ label: 'N/A', value: 'Yes' });
  if (!site.cpu?.notApplicable || keepEmpty) {
    const hidden = site.cpu?.notApplicable === true;
    addNumber(cpu, 'CPU nodes', hidden ? null : site.cpu?.nodeCount);
    addNumber(cpu, 'CPU racks', hidden ? null : site.cpu?.rackCount);
    addText(cpu, 'CPU vendor', hidden ? '' : site.cpu?.vendor);
    addText(cpu, 'CPU current standard version', hidden ? '' : site.cpu?.currentStandardVersion);
    addText(cpu, 'CPU notes', hidden ? '' : site.cpu?.notes);
  }
  const storage: ReportField[] = [];
  if (site.storage?.notApplicable) storage.push({ label: 'N/A', value: 'Yes' });
  if (!site.storage?.notApplicable || keepEmpty) {
    const hidden = site.storage?.notApplicable === true;
    addNumber(storage, 'Storage nodes', hidden ? null : site.storage?.nodeCount);
    addNumber(storage, 'Storage racks', hidden ? null : site.storage?.rackCount);
    addNumber(storage, 'Total storage (PB)', hidden ? null : site.storage?.capacityPb);
    addText(storage, 'Storage vendor', hidden ? '' : site.storage?.vendor);
    addText(storage, 'Storage current standard version', hidden ? '' : site.storage?.currentStandardVersion);
    addText(storage, 'Storage notes', hidden ? '' : site.storage?.notes);
  }
  pushSection(sections, 'CPU & storage', [
    fieldsPart('CPU', cpu),
    fieldsPart('Storage', storage),
  ]);

  const edge: ReportField[] = [];
  addText(edge, 'Scope', site.edgeNetwork?.scope);
  addText(edge, 'Edge role', site.edgeNetwork?.role);
  addText(edge, 'Technology', site.edgeNetwork?.technology);
  addText(edge, 'Topology', site.edgeNetwork?.topology);
  addNumber(edge, 'Rack count', site.edgeNetwork?.rackCount);
  addText(edge, 'Notes', site.edgeNetwork?.notes);
  pushSection(sections, 'Edge Network', [fieldsPart(undefined, edge)]);

  const netris: ReportField[] = [];
  addText(netris, 'Scope', site.netris?.scope);
  addText(netris, 'Version', site.netris?.version);
  addText(netris, 'Deployment', site.netris?.deployment);
  addNumber(netris, 'Controller count', site.netris?.controllerCount);
  addNumber(netris, 'Softgate count', site.netris?.softgateCount);
  addText(netris, 'Placement', site.netris?.placement);
  addText(netris, 'Notes', site.netris?.notes);
  pushSection(sections, 'Netris', [fieldsPart(undefined, netris)]);

  const cooling: ReportField[] = [];
  addText(cooling, 'Cooling mode', site.coolingMode ? coolingLabel(site.coolingMode) : '');
  addText(cooling, 'Coolant', site.coolant);
  addText(cooling, 'CDU topology', site.cduTopology);
  addText(cooling, 'Inlet temperature', site.airInletTemperature);
  addText(cooling, 'CFM requirements', site.airCfmRequirements);
  addText(cooling, 'Notes', site.coolingNotes);
  pushSection(sections, 'Cooling - Site Implementation', [fieldsPart(undefined, cooling)]);

  const artifact: ReportField[] = [];
  addText(artifact, 'Link or LAN path', site.artifactLink);
  addText(artifact, 'Artifact file name', site.artifactFileName);
  addText(artifact, 'MIME type', site.artifactMimeType);
  if (text(site.artifactBinaryBase64)) {
    artifact.push({
      label: 'Original file',
      value: 'Stored on the server as the original file. Not converted.',
    });
  }
  const artifactParts: Array<ReportPart | null> = [fieldsPart(undefined, artifact)];
  if (text(site.artifactBody)) {
    artifactParts.push({ kind: 'prose', heading: 'Artifact body', text: text(site.artifactBody) });
  }
  pushSection(sections, 'Existing BoD artifact', artifactParts);

  const checks = evaluateSite(
    site,
    options?.standards ?? defaultStandards(),
    options?.catalog ?? [],
  ).checks;
  pushSection(sections, 'Engineering checks', [
    {
      kind: 'table',
      headers: ['Section', 'Status', 'Detail'],
      rows: checks.map((item) => [item.rule, CHECK_STATUS_LABEL[item.status], item.detail]),
    },
  ]);

  const revision: ReportField[] = [];
  const statusLabel = REVISION_LABEL[site.status] ?? text(site.status);
  if (statusLabel) revision.push({ label: 'Revision', value: statusLabel });
  addText(revision, 'Approved by', site.approvedBy);
  addWhen(revision, 'Approved at', site.approvedAt);
  addWhen(revision, 'Issued at', site.issuedAt);
  pushSection(sections, 'Master Basis of Design', [fieldsPart(undefined, revision)]);

  const validationFields: ReportField[] = [];
  addWhen(validationFields, 'Checked at', site.validation?.checkedAt);
  const failures = Array.isArray(site.validation?.failures) ? site.validation.failures : [];
  const failureTable = failureRows(failures).filter((row) => row.some((cell) => cell));
  if (!failureTable.length && text(site.validation?.checkedAt)) {
    validationFields.push({ label: 'Validation failures', value: 'None' });
  }
  pushSection(sections, 'Validation', [
    fieldsPart(undefined, validationFields),
    failureTable.length
      ? { kind: 'table', headers: ['Rule', 'Detail', 'Id'], rows: failureTable }
      : null,
  ]);

  pushSection(sections, 'Rack type matrix', rackMatrixSection(options?.rack));
  pushSection(sections, 'Other saved fields', [fieldsPart(undefined, extraSiteFields(site))]);

  const record: ReportField[] = [];
  addText(record, 'Record id', site.id);
  addWhen(record, 'Created', site.createdAt);
  addWhen(record, 'Updated', site.updatedAt);
  pushSection(sections, 'Record', [fieldsPart(undefined, record)]);

  const who = [text(site.name), text(site.siteCode)].filter(Boolean).join(' · ');
  const updated = text(site.updatedAt) ? ` Record updated ${formatWhen(site.updatedAt)}.` : '';
  const emptyNote = keepEmpty ? 'Empty fields are left blank.' : 'Empty fields are omitted.';
  const report: DistributionReport = {
    title: 'Distribution report',
    downloadBase: `${safeName(site)}-distribution-report`,
    filename: `${safeName(site)}-distribution-report.html`,
    intro: `${who || 'Saved site BoD'}. For distribution to BoM, DCO, NViS, and Internal. Every saved field with a value is listed. ${emptyNote} Imported Word files are not converted.${updated}`,
    sections,
  };
  keepEmpty = false;
  return report;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPart(part: ReportPart): string {
  const heading = part.heading ? `<h3>${escapeHtml(part.heading)}</h3>` : '';
  if (part.kind === 'prose') {
    return `${heading}<p class="prose">${escapeHtml(part.text)}</p>`;
  }
  if (part.kind === 'table') {
    const head = part.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('');
    const body = part.rows
      .map(
        (row) =>
          `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`,
      )
      .join('');
    return `${heading}<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }
  const rows = part.fields
    .map(
      (field) =>
        `<div><dt>${escapeHtml(field.label)}</dt><dd>${escapeHtml(field.value)}</dd></div>`,
    )
    .join('');
  return `${heading}<dl>${rows}</dl>`;
}

/** Standalone print-ready document. Word bytes are not embedded. */
export function distributionReportHtml(report: DistributionReport): string {
  const sections = report.sections
    .map(
      (section) =>
        `<section><h2>${escapeHtml(section.heading)}</h2>${section.parts.map(renderPart).join('')}</section>`,
    )
    .join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(report.title)}</title>
<style>
  :root { color-scheme: light; }
  body {
    margin: 0;
    padding: 1.5rem 1.75rem 2.5rem;
    color: #12171f;
    background: #fff;
    font-family: Outfit, system-ui, sans-serif;
    line-height: 1.45;
  }
  h1, h2, h3 {
    font-family: "Source Serif 4", Georgia, serif;
    font-weight: 600;
    letter-spacing: -0.02em;
    margin: 0 0 0.45em;
  }
  h1 { font-size: 1.85rem; }
  h2 { font-size: 1.15rem; }
  h3 {
    font-family: Outfit, system-ui, sans-serif;
    font-size: 1rem;
    margin: 1rem 0 0.45rem;
  }
  p { margin: 0 0 0.75em; color: #4a5568; max-width: 42rem; }
  .prose { color: #12171f; white-space: pre-wrap; }
  section {
    border: 1px solid #c5ced8;
    border-radius: 8px;
    padding: 1rem 1.15rem;
    margin-top: 1rem;
  }
  dl { margin: 0; }
  dl > div {
    display: grid;
    grid-template-columns: minmax(9rem, 14rem) 1fr;
    gap: 0.25rem 1rem;
    margin-bottom: 0.4rem;
    break-inside: avoid;
  }
  dt {
    margin: 0;
    font-size: 0.78rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #4a5568;
  }
  dd { margin: 0; white-space: pre-wrap; }
  table { width: 100%; border-collapse: collapse; margin: 0.25rem 0 0.5rem; }
  th, td {
    text-align: left;
    padding: 0.4rem 0.5rem;
    border-bottom: 1px solid #c5ced8;
    vertical-align: top;
  }
  th {
    font-size: 0.78rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #4a5568;
  }
  .hint { font-size: 0.85rem; }
  @media print {
    body { padding: 0; }
    .hint { display: none; }
    section { break-inside: auto; box-shadow: none; }
    h2, h3, tr, dl > div { break-inside: avoid; }
    @page { margin: 14mm; }
  }
</style>
</head>
<body>
  <h1>${escapeHtml(report.title)}</h1>
  <p>${escapeHtml(report.intro)}</p>
  <p class="hint">Print this page to save a PDF. Empty fields are already omitted.</p>
  ${sections}
</body>
</html>
`;
}

export function downloadDistributionReport(report: DistributionReport): void {
  const blob = new Blob([distributionReportHtml(report)], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = report.filename;
  a.click();
  URL.revokeObjectURL(url);
}
