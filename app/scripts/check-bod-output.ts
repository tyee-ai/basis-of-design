import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { defaultCatalog } from '../src/data/catalog';
import { blankSiteBod, defaultStandards, emptyRackMatrix } from '../src/data/seed';
import { buildPackage } from '../src/lib/packages';
import { bodDocumentBytes } from '../src/lib/bodDocx';
import { bodBlockText, buildBodDocument, tableValue } from '../src/lib/bodOutput';
import {
  distributionFilename,
  distributionReportDocx,
  distributionReportMarkdown,
  distributionReportPdf,
} from '../src/lib/distributionDownload';
import { buildDistributionReport, distributionReportHtml } from '../src/lib/distributionReport';
import type { RackTypeMatrix, SiteBod } from '../src/types/models';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function eq(actual: string | undefined, expected: string, label: string) {
  if (actual !== expected) {
    throw new Error(`${label}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
  }
}

function saved(partial: Partial<SiteBod>): SiteBod {
  return {
    ...blankSiteBod('tmpl-canonical'),
    id: 'bod-check',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-07T18:00:00.000Z',
    ...partial,
  };
}

const filled = saved({
  id: 'bod-hbr',
  name: 'Harbor Hall BoD',
  preparedBy: 'Case Writer',
  loginUser: 'tpm',
  siteCode: 'HBR1',
  location: 'Tacoma, WA, USA',
  projectType: 'New',
  gpuFamily: 'B300',
  oemOdm: 'Dell',
  powerBudgetMw: 6.5,
  coolant: 'PG25',
  coolantInletC: 20,
  coolantReturnMaxC: 50,
  cduTopology: 'in-rack',
  inRackCduVendors: 'Example CDU Co',
  cduRedundancy: 'N+1',
  cduConnection: 'bottom',
  hgxNodeCount: 18,
  nvl72RackCount: null,
  gpuCount: 144,
  gpuCountKept: false,
  suCount: 2,
  eastWestFabric: 'InfiniBand',
  transceivers: {
    northSouth: {
      hostToLeaf: 24,
      leafToSpine: 12,
      spineToEdge: 4,
      opticType: 'MMF',
    },
    eastWest: {
      hostToLeaf: 48,
      leafToSpine: 16,
      spineToSuperspine: 8,
      opticType: 'SMF',
    },
    management: { switchToAggregation: 6 },
  },
  status: 'issued',
  issuedAt: '2026-12-07T18:00:00.000Z',
});

const rack: RackTypeMatrix = emptyRackMatrix('rack-hbr', 'HBR1', 'B300');
rack.operationalPeakBasis = '81% of nameplate';
rack.supplyAirC = '20';
rack.supplyAirMaxC = '27';
rack.ashraeClass = 'A1';
rack.heightMm = '2300';
rack.widthMm = '750';
rack.depthMm = '1200';
rack.voltage = '480 V';
rack.cells.quantity.gpu = 4;
rack.cells.quantity.eastWest = 2;
rack.cells.nameplateKw.gpu = 120;
rack.cells.nameplateKva.gpu = 128;
rack.cells.liquidKw.gpu = 110;
rack.cells.airKw.gpu = 10;
rack.cells.wetWeightKg.gpu = 1000;
rack.cells.powerWhips.gpu = 6;
rack.cells.feedTopology.gpu = '2N';
rack.cells.powerFactor.gpu = 0.95;

const doc = buildBodDocument(filled, rack);
const text = bodBlockText(doc);

eq(tableValue(doc, 'Customer / operator'), '', 'customer');
eq(tableValue(doc, 'Issued to'), '', 'issued to');
eq(tableValue(doc, 'Prepared by'), 'Case Writer', 'prepared by');
eq(tableValue(doc, 'Login user'), 'tpm', 'login user');
eq(tableValue(doc, 'Project'), 'Harbor Hall BoD', 'project');
eq(tableValue(doc, 'Location'), 'Tacoma, WA, USA', 'location');
eq(tableValue(doc, 'GPU family'), 'B300', 'gpu family');
eq(tableValue(doc, 'Primary platform'), '{{PRIMARY_PLATFORM}}', 'primary platform');
eq(tableValue(doc, 'Integrator / OEM build'), 'Dell', 'integrator');
eq(tableValue(doc, 'Site / hall / suite'), 'HBR1 / {{HALL_OR_SUITE}}', 'site hall');
eq(tableValue(doc, 'Revision / date'), 'Issued / December 7, 2026', 'revision');
eq(
  tableValue(doc, 'Status'),
  'Planning template | Quote pending | Issued for design | Issued for construction',
  'status',
);
eq(tableValue(doc, 'SU count (this build)'), '2', 'su count');
eq(tableValue(doc, 'CDU vendor (this instance)'), 'Example CDU Co', 'cdu vendor');
eq(tableValue(doc, 'Coolant'), 'PG25', 'coolant');
eq(tableValue(doc, 'Coolant inlet / return band'), '20 °C inlet · return ≤ 50 °C', 'temps');
eq(tableValue(doc, 'Feed orientation'), 'Bottom', 'feed');
eq(tableValue(doc, 'E-W technology'), 'InfiniBand', 'fabric');
eq(tableValue(doc, 'North-South quantity host to leaf'), '24', 'ns host to leaf');
eq(tableValue(doc, 'North-South optic type'), 'MMF', 'ns optic');
eq(tableValue(doc, 'East-West quantity spine to superspine'), '8', 'ew spine to superspine');
eq(tableValue(doc, 'East-West optic type'), 'SMF', 'ew optic');
eq(
  tableValue(doc, 'Management network quantity management switch to management aggregation'),
  '6',
  'management transceivers',
);
eq(tableValue(doc, 'Service voltage'), '480 V', 'service voltage');
eq(tableValue(doc, 'Voltage'), '480 V', 'hall voltage');
eq(tableValue(doc, 'Operational peak basis'), '81% of nameplate', 'peak basis');
eq(tableValue(doc, 'Height (mm / in)'), '2300 / 90.6', 'height');
eq(tableValue(doc, 'Governing crate / wet weight'), '1000 / 2204.6', 'wet weight');
assert(text.includes('Quantity (racks)\t4\t2'), 'gpu and east-west quantities');
assert(text.includes('Quantity (racks)\t4\t2\t\t\t\t\t\t\t6'), 'quantity total');
assert(text.includes('2 SUs / 18 nodes / 144 GPUs'), 'instance quantity');
assert(text.includes('Integrator + Case Writer'), 'firmware owner');
assert(text.includes('6.5 MW'), 'power budget');
assert(!text.includes('Refit basis'), 'new project is not a refit section');

const headings = [
  'PLATFORM BASIS OF DESIGN',
  'Document control',
  '1. Platform identity',
  '1.1 Scalable Unit (SU) baselines (canonical)',
  '2. Facility design basis (hall)',
  '2.1 Demarcation',
  '2.2 Structural and freight',
  '2.3 Cooling, coolant, and CDU',
  '2.4–2.6 Air, Electrical, Layout',
  '3. Rack type specifications',
  '3.1 Summary matrix',
  '3.2 Type — B300',
  'Switch airflow planning',
  '4. Deployment schedule',
  '5. Open items',
  '6. Network transit — N-S and E-W',
  '6.1 Fabric bookends',
  '7. Checklist',
  '8. Technology Design Standards (Internal Reference)',
  '8.1 Technology Standards Summary Matrix',
  '8.2 Network Technology Standards',
  '8.3 Compute / GPU Platform Standards',
  '8.4 Storage Attachment and Data Path Standards',
  '8.5 Management, Observability, and Access Standards',
  '8.6 Cooling, Power, and Physical Interface Standards',
  '8.7 Compliance, Certification, and Testing Standards',
  'Appendix — Planning numbers and caveats',
  '{{R1A}}',
  '{{DUE_08}}',
  '{{RECON_QTY}}',
  '{{TCS}}',
  '{{SU_BASELINE}}',
  '{{EW_OS}}',
  '{{QOS}}',
  'Pending confirmation at quote',
  'H100, H200, B200',
  'Vera Rubin',
];
for (const heading of headings) {
  assert(text.includes(heading), `missing template section: ${heading}`);
}

for (const banned of ['eStruxture', 'Novva', 'Lightning', 'XE9680', 'Q3400', '792', 'Safeer']) {
  assert(!text.includes(banned), `invented example text: ${banned}`);
}
assert(!/\bH5\b/.test(text), 'invented operator H5');

const empty = saved({
  id: 'bod-empty',
  name: '',
  preparedBy: '',
  siteCode: '',
  location: '',
  gpuFamily: '',
  oemOdm: '',
  gpuRail: 'HGX / NVL8 rack server',
  coolant: '',
  coolantInletC: null,
  coolantReturnMaxC: null,
  cduTopology: 'perimeter',
  inRackCduVendors: 'Should Not Appear',
  endOfRowCduVendors: 'Should Not Appear',
  rdhxVendor: '',
  hgxNodeCount: null,
  nvl72RackCount: null,
  gpuCount: null,
  suCount: 0,
  eastWestFabric: '',
  status: 'draft',
  issuedAt: '2026-12-07T18:00:00.000Z',
  powerBudgetMw: 0,
});
const emptyDoc = buildBodDocument(empty);
const emptyText = bodBlockText(emptyDoc);
eq(tableValue(emptyDoc, 'Customer / operator'), '', 'empty customer');
eq(tableValue(emptyDoc, 'Issued to'), '', 'empty issued to');
eq(tableValue(emptyDoc, 'Prepared by'), '', 'empty prepared by');
eq(tableValue(emptyDoc, 'Login user'), '', 'empty login user');
eq(tableValue(emptyDoc, 'Integrator / OEM build'), 'or [TBD]', 'oem guidance');
eq(tableValue(emptyDoc, 'Revision / date'), 'Draft /', 'draft date stays blank');
eq(tableValue(emptyDoc, 'CDU vendor (this instance)'), '', 'perimeter has no vendor');
eq(tableValue(emptyDoc, 'GPU family'), '', 'empty family');
eq(tableValue(emptyDoc, 'E-W technology'), '', 'empty fabric');
eq(tableValue(emptyDoc, 'Feed orientation'), '', 'empty feed');
assert(!emptyText.includes('Should Not Appear'), 'perimeter vendor was not copied');
assert(!emptyText.includes('December'), 'draft issue date was not written');
const quantityLine = emptyText
  .split('\n')
  .find((line) => line.includes('Pending confirmation at quote'));
assert(quantityLine, 'quantity sentence');
assert(!quantityLine.includes('576'), 'empty quantity does not invent an SU size');
assert(!quantityLine.includes('144'), 'empty quantity does not invent a GPU count');
assert(quantityLine.includes('Quantity: .') || quantityLine.includes('Quantity: 0 SUs'), 'blank or stored zero quantity');
assert(emptyText.includes('1. Platform identity'), 'empty site still has the outline');
assert(emptyText.includes('Appendix — Planning numbers and caveats'), 'empty site still has the appendix');
assert(emptyText.includes('6.2 Transceivers'), 'empty site still has transceivers');
eq(tableValue(emptyDoc, 'North-South quantity host to leaf'), '', 'blank ns quantity');
eq(tableValue(emptyDoc, 'North-South optic type'), '', 'blank ns optic');
eq(tableValue(emptyDoc, 'East-West quantity spine to superspine'), '', 'blank ew quantity');
eq(tableValue(emptyDoc, 'East-West optic type'), '', 'blank ew optic');
eq(tableValue(emptyDoc, 'Softgate count'), '', 'blank softgate count');
eq(tableValue(emptyDoc, 'Placement'), '', 'blank netris placement');
assert(emptyText.includes('6.3 Netris'), 'empty site still has Netris');
assert(emptyText.includes('6.4 IP Subnet and VLAN'), 'empty site still has subnets');
assert(emptyText.includes('Expansion'), 'empty site still has the expansion rack line');
eq(tableValue(emptyDoc, 'Expansion'), '', 'expansion N/A stays off');
eq(tableValue(emptyDoc, 'Expansion quantity'), '0', 'expansion quantity starts empty');
eq(tableValue(emptyDoc, 'Expansion rack type'), '', 'expansion rack type starts empty');
eq(tableValue(emptyDoc, 'Expansion cooling'), '', 'expansion cooling starts empty');
eq(tableValue(emptyDoc, 'Cooling notes'), '', 'empty cooling note');
const noted = saved({ coolingNotes: 'Leave the rear door clear.' });
eq(tableValue(buildBodDocument(noted), 'Cooling notes'), 'Leave the rear door clear.', 'cooling note');
assert(
  distributionReportHtml(buildDistributionReport(noted)).includes('Leave the rear door clear.'),
  'report lists the cooling note',
);
eq(
  tableValue(emptyDoc, 'Management network quantity management switch to management aggregation'),
  '',
  'blank management quantity',
);

const emptyReport = buildDistributionReport(empty);
const emptyTransceivers = emptyReport.sections.find((section) => section.heading === 'Transceivers');
assert(emptyTransceivers, 'distribution lists Transceivers for an empty site');
assert(emptyTransceivers.parts.length === 0, 'empty transceiver quantities are omitted');
const emptyChecks = emptyReport.sections.find((section) => section.heading === 'Engineering checks');
assert(emptyChecks && emptyChecks.parts[0]?.kind === 'table', 'engineering checks stay on the report');
if (emptyChecks && emptyChecks.parts[0]?.kind === 'table') {
  const rules = emptyChecks.parts[0].rows.map((row) => row[0]);
  assert(rules.includes('Transceivers'), 'transceiver check line');
  assert(rules.includes('IP Subnet and VLAN'), 'subnet check line stays');
}
const partial = saved({ id: 'bod-xcvr' });
partial.transceivers = {
  northSouth: { hostToLeaf: 12, leafToSpine: null, spineToEdge: null, opticType: 'MMF' },
  eastWest: { hostToLeaf: null, leafToSpine: null, spineToSuperspine: null, opticType: '' },
  management: { switchToAggregation: null },
};
const partialHtml = distributionReportHtml(buildDistributionReport(partial));
assert(partialHtml.includes('<h2>Transceivers</h2>'), 'partial report lists Transceivers');
assert(partialHtml.includes('Quantity host to leaf'), 'entered quantity is listed');
assert(partialHtml.includes('>12<'), 'entered quantity value');
assert(partialHtml.includes('>MMF<'), 'entered optic type');
assert(!partialHtml.includes('Quantity leaf to spine'), 'empty leaf to spine quantity is omitted');
assert(!partialHtml.includes('Quantity spine to edge'), 'empty spine to edge quantity is omitted');
assert(!partialHtml.includes('Quantity spine to superspine'), 'empty superspine quantity is omitted');
assert(
  !partialHtml.includes('Quantity management switch to management aggregation'),
  'empty management quantity is omitted',
);
assert(partialHtml.includes('<h2>Engineering checks</h2>'), 'engineering checks remain');
assert(partialHtml.includes('IP Subnet and VLAN'), 'subnet check remains');

const netrisSite = saved({
  id: 'bod-netris',
  name: 'Netris Hall',
  netris: {
    scope: 'In scope',
    version: '4.1',
    deployment: 'HA cluster',
    controllerCount: 2,
    softgateCount: 0,
    placement: 'meet-me row',
    notes: '',
  },
  transceivers: {
    northSouth: {
      notApplicable: true,
      hostToLeaf: 9,
      leafToSpine: null,
      spineToEdge: null,
      opticType: 'MMF',
    },
    eastWest: {
      notApplicable: false,
      hostToLeaf: null,
      leafToSpine: null,
      spineToSuperspine: null,
      opticType: '',
    },
    management: { switchToAggregation: null },
  },
});
const netrisDoc = buildBodDocument(netrisSite);
eq(tableValue(netrisDoc, 'Softgate count'), '0', 'softgate zero is stored');
eq(tableValue(netrisDoc, 'Placement'), 'meet-me row', 'netris placement');
eq(tableValue(netrisDoc, 'North-South quantity host to leaf'), 'N/A', 'na plane quantity');
eq(tableValue(netrisDoc, 'North-South optic type'), 'N/A', 'na plane optic');
const netrisHtml = distributionReportHtml(buildDistributionReport(netrisSite));
assert(netrisHtml.includes('<dt>Softgate count</dt><dd>0</dd>'), 'report softgate count');
assert(netrisHtml.includes('<dt>Placement</dt><dd>meet-me row</dd>'), 'report placement');
assert(netrisHtml.includes('<dt>N/A</dt><dd>Yes</dd>'), 'report transceiver N/A');
assert(!netrisHtml.includes('Quantity host to leaf'), 'na plane quantities stay off the report');
const exported = JSON.parse(JSON.stringify(netrisSite)) as {
  netris: { softgateCount: number; placement: string };
  transceivers: { northSouth: { notApplicable: boolean } };
};
assert(exported.netris.softgateCount === 0, 'json export keeps softgate count');
assert(exported.netris.placement === 'meet-me row', 'json export keeps placement');
assert(exported.transceivers.northSouth.notApplicable === true, 'json export keeps transceiver N/A');

const subnetSite = saved({
  id: 'bod-subnet-na',
  name: 'Subnet N/A',
  subnetVlans: {
    frontEnd: [{ notApplicable: true, subnet: '10.1.0.0/24', vlan: '1' }],
    services: [{ notApplicable: false, subnet: '10.2.0.0/24', vlan: '2' }],
    storage: [{ notApplicable: false, subnet: '', vlan: '' }],
    backend: [{ notApplicable: true, subnet: '', vlan: '', role: '' }],
    management: [{ notApplicable: false, subnet: '', vlan: '' }],
  },
});
const subnetText = bodBlockText(buildBodDocument(subnetSite));
assert(subnetText.includes('Front End\t1\tN/A'), 'word lists front-end N/A');
assert(subnetText.includes('Services\t1\t10.2.0.0/24\t2'), 'word lists a filled subnet');
assert(subnetText.includes('Backend\t1\tN/A'), 'word lists backend N/A');
assert(!subnetText.includes('10.1.0.0/24'), 'word hides fields on an N/A subnet line');
const subnetHtml = distributionReportHtml(buildDistributionReport(subnetSite));
assert(subnetHtml.includes('<h3>Front End</h3>'), 'report lists front end');
assert(subnetHtml.includes('>N/A<'), 'report shows subnet N/A');
assert(subnetHtml.includes('>10.2.0.0/24<'), 'report shows a filled subnet');
assert(!subnetHtml.includes('>10.1.0.0/24<'), 'report hides the N/A line subnet');
const subnetJson = JSON.parse(JSON.stringify(subnetSite)) as {
  subnetVlans: { frontEnd: { notApplicable: boolean }[]; backend: { notApplicable: boolean }[] };
};
assert(subnetJson.subnetVlans.frontEnd[0].notApplicable === true, 'json keeps front-end N/A');
assert(subnetJson.subnetVlans.backend[0].notApplicable === true, 'json keeps backend N/A');

const scale = saved({
  id: 'bod-scale',
  gpuFamily: 'GB300',
  hgxNodeCount: 0,
  nvl72RackCount: 3,
  gpuCount: null,
  suCount: 1,
});
const scaleText = bodBlockText(buildBodDocument(scale));
assert(scaleText.includes('1 SUs / 3 racks / 216 GPUs'), 'rack-scale counts use × 72');
assert(!scaleText.includes('0 nodes'), 'HGX node count is not filled on a rack-scale site');

const refit = saved({
  id: 'bod-refit',
  name: 'Cluster refit',
  preparedBy: 'Case Writer',
  siteCode: 'HBR1',
  projectType: 'Refit',
  projectDetail: 'N-S platform change for this hall',
  gpuFamily: 'H200',
  hgxNodeCount: 4,
  gpuCount: 32,
  eastWestFabric: 'RoCEv2',
  northSouth: {
    ...filled.northSouth,
    manufacturer: 'SwitchCo',
    model: 'SN-TEST',
  },
  management: {
    ...filled.management,
    model: 'MG-TEST',
  },
  storage: {
    ...filled.storage,
    vendor: 'StoreCo',
  },
  edgeNetwork: {
    ...filled.edgeNetwork,
    role: 'cluster edge',
    technology: 'Ethernet',
    topology: 'shared',
    rackCount: 1,
  },
});
const refitDoc = buildBodDocument(refit);
const refitText = bodBlockText(refitDoc);
eq(tableValue(refitDoc, 'Scope'), 'N-S platform change for this hall', 'scope');
eq(tableValue(refitDoc, 'Operator'), '', 'operator stays blank');
eq(tableValue(refitDoc, 'Site / Hall / Cluster'), 'HBR1 / {{HALL_OR_SUITE}} /', 'cluster cell');
assert(refitText.includes('Refit basis'), 'refit section');
assert(refitText.includes('First-cut BoD — requirements baseline locked, detailed design pending'), 'refit status');
assert(refitText.includes('SN-TEST'), 'north-south model');
assert(refitText.includes('StoreCo'), 'storage vendor');
assert(refitText.includes('MG-TEST'), 'management model');
assert(refitText.includes('cluster edge'), 'edge role');
assert(refitText.includes('1. Platform identity'), 'refit keeps the outline');
assert(refitText.includes('8. Technology Design Standards (Internal Reference)'), 'refit keeps standards');
assert(!refitText.includes('XE9680'), 'refit does not copy the SEA2 node');
assert(!refitText.includes('44 network'), 'refit does not copy the SEA2 rack figure');

const bytes = await bodDocumentBytes(doc);
assert(bytes[0] === 0x50 && bytes[1] === 0x4b, 'docx zip header');
const outPath = '/tmp/hbr-basis-of-design.docx';
writeFileSync(outPath, bytes);
const extracted = execFileSync(
  'python3',
  [
    '-c',
    `
import zipfile, xml.etree.ElementTree as ET, sys
path = sys.argv[1]
z = zipfile.ZipFile(path)
root = ET.fromstring(z.read('word/document.xml'))
texts = []
for node in root.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t'):
    if node.text:
        texts.append(node.text)
    if node.tail:
        texts.append(node.tail)
sys.stdout.write(''.join(texts))
`,
    outPath,
  ],
  { encoding: 'utf8' },
);
for (const needle of [
  'Case Writer',
  'Harbor Hall BoD',
  'HBR1 / {{HALL_OR_SUITE}}',
  'Issued / December 7, 2026',
  'Planning template | Quote pending | Issued for design | Issued for construction',
  '1. Platform identity',
  '2. Facility design basis (hall)',
  '3. Rack type specifications',
  '4. Deployment schedule',
  '5. Open items',
  '6. Network transit — N-S and E-W',
  '7. Checklist',
  '8. Technology Design Standards (Internal Reference)',
  'Appendix — Planning numbers and caveats',
  'Example CDU Co',
  'Login user',
  'tpm',
  '2 SUs / 18 nodes / 144 GPUs',
  '2300 / 90.6',
]) {
  assert(extracted.includes(needle), `docx missing ${needle}`);
}
assert(!extracted.includes('eStruxture'), 'docx customer was filled');
assert(!extracted.includes('Lightning'), 'docx prepared-by example was copied');

eq(doc.filename, 'Harbor_Hall_BoD-basis-of-design.docx', 'word filename uses the project name');
const namedReport = buildDistributionReport(filled);
eq(
  namedReport.filename,
  'Harbor_Hall_BoD-distribution-report.html',
  'distribution report filename uses the project name',
);
assert(
  distributionReportHtml(namedReport).includes('<dt>Login user</dt><dd>tpm</dd>'),
  'distribution report shows the stored login user',
);
assert(
  distributionReportHtml(buildDistributionReport(empty)).includes('<dt>Login user</dt><dd></dd>'),
  'distribution report leaves a missing login user blank',
);
assert(
  buildPackage('facility', filled, defaultStandards(), defaultCatalog(), rack).markdown.includes(
    'Login user: tpm.',
  ),
  'package names the stored login user',
);
assert(!emptyText.includes('tpm'), 'empty record does not invent a login user');
eq(
  buildPackage('facility', filled, defaultStandards(), defaultCatalog(), rack).filename,
  'Harbor_Hall_BoD-facility-package.md',
  'package filename uses the project name',
);
assert(!doc.filename.startsWith('HBR1'), 'word filename is not taken from the site code');

const fullReport = buildDistributionReport(filled, { keepEmpty: true });
eq(distributionFilename(fullReport, 'pdf'), 'Harbor_Hall_BoD-distribution-report.pdf', 'pdf name');
eq(distributionFilename(fullReport, 'docx'), 'Harbor_Hall_BoD-distribution-report.docx', 'report word name');
eq(distributionFilename(fullReport, 'md'), 'Harbor_Hall_BoD-distribution-report.md', 'markdown name');
assert(!distributionFilename(fullReport, 'pdf').startsWith('HBR1'), 'download name is not the site code');
const markdown = distributionReportMarkdown(fullReport);
const cfmLine = markdown.split('\n').find((line) => line.startsWith('**CFM requirements:**'));
eq(cfmLine, '**CFM requirements:** ', 'blank CFM stays in the markdown structure');
assert(markdown.includes('**Softgate count:**'), 'markdown lists softgate count');
assert(markdown.includes('**Inlet temperature:**'), 'markdown lists inlet temperature');
const subnetDownload = distributionReportMarkdown(
  buildDistributionReport(subnetSite, { keepEmpty: true }),
);
assert(subnetDownload.includes('| N/A |  |  |'), 'markdown keeps an N/A subnet line and blank cells');
assert(subnetDownload.includes('Device'), 'markdown keeps the backend device column');
assert(subnetDownload.includes('10.2.0.0/24'), 'markdown keeps a filled subnet');
assert(!subnetDownload.includes('10.1.0.0/24'), 'markdown hides the stored subnet on an N/A line');
const reportDocx = await distributionReportDocx(fullReport);
assert(reportDocx[0] === 0x50 && reportDocx[1] === 0x4b, 'distribution word is a docx zip');
const reportPdf = await distributionReportPdf(fullReport);
assert(
  reportPdf[0] === 0x25 && reportPdf[1] === 0x50 && reportPdf[2] === 0x44 && reportPdf[3] === 0x46,
  'distribution pdf header',
);
const { PDFDocument } = await import('pdf-lib');
const loadedPdf = await PDFDocument.load(reportPdf);
assert(loadedPdf.getPageCount() >= 1, 'distribution pdf has a page');

const expansionSite = saved({
  id: 'bod-expansion',
  name: 'Expansion Hall',
  racks: {
    ...filled.racks,
    expansion: { notApplicable: true, quantity: 4, standard: '19" rack', cooling: 'air' },
  },
});
const expansionDoc = buildBodDocument(expansionSite);
eq(tableValue(expansionDoc, 'Expansion'), 'N/A', 'expansion N/A is stored');
eq(tableValue(expansionDoc, 'Expansion quantity'), '', 'N/A hides expansion quantity');
eq(tableValue(expansionDoc, 'Expansion rack type'), '', 'N/A hides expansion rack type');
eq(tableValue(expansionDoc, 'Expansion cooling'), '', 'N/A hides expansion cooling');
const expansionReport = buildDistributionReport(expansionSite);
const expansionRacks = expansionReport.sections.find((section) => section.heading === 'Racks');
assert(expansionRacks, 'distribution lists racks');
const expansionTable = expansionRacks.parts.find((part) => part.kind === 'table');
assert(expansionTable && expansionTable.kind === 'table', 'rack table');
if (expansionTable && expansionTable.kind === 'table') {
  const expansionRow = expansionTable.rows.find((row) => row[0] === 'Expansion');
  const northRow = expansionTable.rows.find((row) => row[0] === 'North-South network');
  assert(expansionRow && northRow, 'expansion and north-south rows');
  if (expansionRow && northRow) {
    assert(
      expansionTable.rows.indexOf(expansionRow) === expansionTable.rows.indexOf(northRow) + 1,
      'expansion sits under north-south',
    );
    eq(expansionRow[1], 'N/A', 'distribution expansion N/A');
    eq(expansionRow[2], '', 'distribution hides rack type');
  }
}

console.log(`ok ${doc.filename} ${bytes.length} bytes`);
