import { emptyRackPlan, HGX_SITE_RAIL } from '../lib/gpuPlatform';
import { emptySubnetVlanPlan } from '../lib/subnetVlans';
import { emptyTransceivers } from '../lib/transceivers';
import { defaultCatalog } from './catalog';
import { emptySiteCoolingFields } from './cooling';
import type {
  AppStore,
  BodTemplate,
  EdgeNetworkPlan,
  NetworkSwitchPlan,
  NetrisPlan,
  ProjectStandards,
  RackPowerStandard,
  RackTypeMatrix,
  SiteBod,
} from '../types/models';
import { RACK_METRICS, RACK_ROLES } from '../types/models';

export const CANONICAL_MODULES: BodTemplate['modules'] = [
  {
    id: 'foundation',
    name: 'Foundation',
    description:
      'Site-wide roll-up: power, cooling, SU, rack-type matrix, interfaces',
  },
  {
    id: 'network',
    name: 'Network',
    description: 'North-South, East-West, Management',
  },
  {
    id: 'storage',
    name: 'Storage',
    description: 'Storage architecture and data paths',
  },
  {
    id: 'cpu-nodes',
    name: 'CPU Node 2.0',
    description:
      'CPU Node 2.0 compute nodes and racks (03-cpu-nodes.md + CPU_Node_2.0_BoD_Module_template.docx)',
  },
  {
    id: 'gpu-nodes',
    name: 'GPU nodes',
    description: 'GPU compute; SU sizing from canonical baselines',
  },
  {
    id: 'edge-network',
    name: 'Edge Network',
    description: 'Edge tier — workflow input; depth TBD',
    stub: true,
  },
  {
    id: 'control-plane',
    name: 'Control Plane',
    description: 'Network control plane / SDN — workflow input; depth TBD',
    stub: true,
  },
];

/** Canonical rack types for the Power standards table. */
export const POWER_RACK_TYPES = [
  'GPU',
  'CPU',
  'Storage',
  'Edge',
  'Network',
] as const;

/** Blank spec fields — rack type is set so each row is identifiable. */
export function blankPowerRack(rackType = ''): RackPowerStandard {
  return {
    rackType,
    voltage: '',
    amps: '',
    whipLength: '',
    pdu: '',
    pduConnectorType: '',
    powerShelf: '',
    powerShelfConnectorType: '',
  };
}

export function defaultPowerRacks(): RackPowerStandard[] {
  return POWER_RACK_TYPES.map((rackType) => blankPowerRack(rackType));
}

export function defaultStandards(): ProjectStandards {
  const now = new Date().toISOString();
  return {
    id: 'standards-default',
    planeNaming: {
      frontEnd: 'North-South',
      eastWest: 'East-West',
      management: 'Management',
      frontEndRole:
        'Ethernet access to GPU, compute, and storage nodes (historically Front-end / N-S)',
      eastWestRole:
        'GPU-to-GPU; InfiniBand or Ethernet with RoCEv2',
      managementRole:
        'BMC / iDRAC / IPMI / iLO endpoints plus network-device management ports',
    },
    suBaselines: [
      {
        rail: 'Rack Server / HGX',
        family: 'H100 / H200 / B200',
        nodesPerSu: 32,
        gpusPerSu: 256,
      },
      {
        rail: 'Rack Server / HGX',
        family: 'B300',
        nodesPerSu: 72,
        gpusPerSu: 576,
      },
      {
        rail: 'Rack Scale (NVL72)',
        family: 'GB300',
        racksPerSu: 16,
        gpusPerSu: 1152,
      },
      {
        rail: 'Rack Scale (NVL72)',
        family: 'Vera Rubin',
        racksPerSu: 14,
        gpusPerSu: 1008,
      },
    ],
    cooling: {
      coolant: 'PG25',
      coolantInletC: 25,
      coolantReturnMaxC: 40,
      cduTopology: 'end-of-row',
      cduRedundancy: 'N+1',
      coolingMode: 'liquid',
      cduVendors: [
        { topology: 'in-rack', vendors: ['Dell', 'Super Micro'] },
        { topology: 'end-of-row', vendors: ['Vertiv'] },
      ],
      cduConnectorValveType: '',
      cduHoseLength: '',
      cduHoseDiameter: '',
      cduConnection: '',
      rdhxVendor: 'Motivair',
      rdhxConnectorType: '',
      rdhxLiquidFeed: '',
      rdhxPowerFeed: '',
    },
    powerRacks: defaultPowerRacks(),
    rackRoles: RACK_ROLES.map((r) => r.label),
    workflowNote:
      'Requirements → engineering checks → Master Basis of Design (draft, issued, approved) → facility, network, deployment, and procurement packages',
    updatedAt: now,
  };
}

export function defaultTemplate(): BodTemplate {
  const now = new Date().toISOString();
  return {
    id: 'tmpl-canonical',
    name: 'Canonical BoD template set',
    description:
      'Vendor-neutral fill-in-the-blank foundation + modules (00–06), seeded from docs/bod-template. Open modules (including CPU Node 2.0) from the template detail page.',
    version: '1.1',
    modules: CANONICAL_MODULES,
    createdAt: now,
    updatedAt: now,
    seeded: true,
  };
}

function emptyCells(): RackTypeMatrix['cells'] {
  const cells = {} as RackTypeMatrix['cells'];
  for (const m of RACK_METRICS) {
    cells[m.key] = {};
  }
  return cells;
}

export function emptyRackMatrix(
  siteBodId: string,
  siteLabel: string,
  gpuFamilyLabel: string,
): RackTypeMatrix {
  return {
    id: `rack-${siteBodId}`,
    siteBodId,
    siteLabel,
    gpuFamilyLabel,
    cells: emptyCells(),
    operationalPeakBasis: '',
    supplyAirC: '',
    supplyAirMaxC: '',
    ashraeClass: 'A1 recommended; 18–27 °C',
    heightMm: '',
    widthMm: '',
    depthMm: '',
    voltage: '415 V, 3-phase',
    updatedAt: new Date().toISOString(),
  };
}

export function blankEdgeNetwork(): EdgeNetworkPlan {
  return {
    scope: '',
    role: '',
    technology: '',
    topology: '',
    rackCount: 0,
    notes: '',
  };
}

export function blankNetris(): NetrisPlan {
  return {
    scope: '',
    version: '',
    deployment: '',
    controllerCount: 0,
    softgateCount: null,
    placement: '',
    notes: '',
  };
}

export function blankNetworkSwitchPlan(): NetworkSwitchPlan {
  return {
    leafCount: 0,
    spineCount: 0,
    superSpineCount: 0,
    manufacturer: '',
    model: '',
    type: '',
    notes: '',
  };
}

export function blankSiteBod(templateId: string): Omit<SiteBod, 'id' | 'createdAt' | 'updatedAt'> {
  return {
    templateId,
    name: '',
    preparedBy: '',
    loginUser: '',
    projectType: '',
    projectDetail: '',
    targetUse: '',
    rackElevation: '',
    rackLayout: '',
    p2pMatrix: '',
    siteCode: '',
    location: '',
    powerBudgetMw: 0,
    coolingCapability: '',
    gpuFamily: 'B300',
    oemOdm: '',
    gpuRail: HGX_SITE_RAIL,
    hgxNodeCount: null,
    nvl72RackCount: null,
    gpuCount: null,
    gpuCountKept: false,
    eastWestFabric: '',
    racks: emptyRackPlan('liquid'),
    suCount: 1,
    northSouth: blankNetworkSwitchPlan(),
    eastWest: blankNetworkSwitchPlan(),
    cpu: {
      notApplicable: false,
      nodeCount: 0,
      rackCount: 0,
      vendor: '',
      currentStandardVersion: '',
      notes: '',
    },
    storage: {
      notApplicable: false,
      nodeCount: 0,
      capacityPb: 0,
      rackCount: 0,
      vendor: '',
      currentStandardVersion: '',
      notes: '',
    },
    edgeNetwork: blankEdgeNetwork(),
    netris: blankNetris(),
    coolingMode: 'liquid',
    coolant: 'PG25',
    cduTopology: '',
    ...emptySiteCoolingFields(),
    status: 'draft',
    approvedBy: '',
    approvedAt: '',
    issuedAt: '',
    sla: '',
    management: blankNetworkSwitchPlan(),
    transceivers: emptyTransceivers(),
    subnetVlans: emptySubnetVlanPlan(),
    validation: { checkedAt: '', failures: [] },
    notes: '',
    artifactLink: '',
    artifactFileName: '',
    artifactBody: '',
    artifactBinaryBase64: '',
    artifactMimeType: '',
  };
}

export function createSeedStore(): AppStore {
  return {
    version: 1,
    standards: defaultStandards(),
    templates: [defaultTemplate()],
    siteBods: [],
    rackMatrices: [],
    catalog: defaultCatalog(),
  };
}
