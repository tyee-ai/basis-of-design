/** Domain models. Site BoDs are stored on the server; standards and templates stay in the browser. */

/** Canonical SU-table rail. Do not rename these or invent new SU sizes. */
export type GpuRail = 'Rack Server / HGX' | 'Rack Scale (NVL72)';

/** Rail stored on a site. Set by GPU family, not typed. */
export type SiteGpuRail = 'HGX / NVL8 rack server' | 'Rack Scale / NVL72';

/** East-West fabric. Empty until a record selects one. */
export type EastWestFabric = 'InfiniBand' | 'RoCEv2' | '';

/** Physical rack standard on a Racks line. Empty until selected. */
export type RackStandard = '19" rack' | 'OCP v3 rack' | '';

/** Cooling choice on the Racks section. Empty when an older mode does not map. */
export type RackCooling = 'liquid' | 'hybrid' | 'air' | '';

/**
 * liquid, liquid/air, or air. Used beside capacity power and on each rack
 * line. Empty until chosen. Not the Racks-section cooling (liquid / hybrid / air).
 */
export type CoolingCapability = 'liquid' | 'liquid/air' | 'air' | '';

/** Rack-line count. `N/A` is stored apart from zero. */
export type RackQuantity = number | 'N/A';

/** Backend subnet lines name the device that line serves. Other groups have no role. */
export const BACKEND_SUBNET_ROLES = ['iDRAC', 'PDU', 'Switches'] as const;
export type BackendSubnetRole = (typeof BACKEND_SUBNET_ROLES)[number] | '';

/** One IP subnet and VLAN on a group line. Backend lines also carry a device role. */
export interface SubnetVlanLine {
  /** Checked N/A skips subnet, VLAN, and the Backend device. Off on older records. */
  notApplicable: boolean;
  subnet: string;
  vlan: string;
  /** Backend lines only. Empty until chosen. Absent on the other groups. */
  role?: BackendSubnetRole;
}

/** Groups on the IP Subnet and VLAN panel. Each holds one or more lines. */
export const SUBNET_VLAN_GROUPS = [
  { key: 'frontEnd', label: 'Front End' },
  { key: 'services', label: 'Services' },
  { key: 'storage', label: 'Storage' },
  { key: 'backend', label: 'Backend' },
  { key: 'management', label: 'Management' },
] as const;

export type SubnetVlanGroupKey = (typeof SUBNET_VLAN_GROUPS)[number]['key'];

export type SubnetVlanPlan = Record<SubnetVlanGroupKey, SubnetVlanLine[]>;

export interface RackLine {
  /** Checked N/A skips quantity, rack type, and line cooling. Off on older records. */
  notApplicable: boolean;
  quantity: RackQuantity;
  standard: RackStandard;
  /** Line cooling. Empty on older records. Not the Racks-section cooling. */
  cooling: CoolingCapability;
}

export interface SiteRackPlan {
  gpu: RackLine;
  cpu: RackLine;
  storage: RackLine;
  edge: RackLine;
  demarc: RackLine;
  /** East-West network racks. Quantity 0 on records that predate this line. */
  eastWestNetwork: RackLine;
  /** North-South network racks. Quantity 0 on records that predate this line. */
  northSouthNetwork: RackLine;
  /** Expansion racks. Empty, with N/A off, on records that predate this line. */
  expansion: RackLine;
  cooling: RackCooling;
}

export type CoolingMode = 'liquid' | 'air' | 'hybrid' | 'rdhx';

/** Empty until a site chooses one. Standards may still store a project default. */
export type CduTopology = '' | 'in-rack' | 'end-of-row' | 'perimeter' | 'none (air-only)';

/** Top or bottom connection / feed. Empty until the site sets it. */
export type FeedSide = 'top' | 'bottom' | '';

/**
 * Cooling - Site Implementation fields beyond mode, coolant, and CDU topology.
 * Older records leave these empty. A new site starts the vendor fields at the
 * locked convention (in-rack Dell / Super Micro, end-of-row Vertiv, RDHX Motivair).
 */
export interface SiteCoolingImplementation {
  /** Example N+1. Empty until this site fills it. */
  cduRedundancy: string;
  /** Coolant inlet in °C. Null until this site fills it. */
  coolantInletC: number | null;
  /** Maximum coolant return in °C. Null until this site fills it. */
  coolantReturnMaxC: number | null;
  /** CDU connector or valve type. Empty until filled. Example UQD, FD83. */
  cduConnectorValveType: string;
  /** CDU hose length, with the unit in the value (for example "2 m"). */
  cduHoseLength: string;
  /** CDU hose diameter, with the unit in the value (for example "1 in"). */
  cduHoseDiameter: string;
  /** CDU connection side. Empty until chosen. */
  cduConnection: FeedSide;
  /** In-rack CDU vendors for this site. Empty on older records. */
  inRackCduVendors: string;
  /** End-of-row CDU vendors for this site. Empty on older records. */
  endOfRowCduVendors: string;
  /** RDHX vendor for this site. Empty on older records. */
  rdhxVendor: string;
  /** RDHX connector type. Empty until filled. Example UQD. */
  rdhxConnectorType: string;
  /** RDHX liquid supply side. Empty until chosen. */
  rdhxLiquidFeed: FeedSide;
  /** RDHX power feed side. Empty until chosen. */
  rdhxPowerFeed: FeedSide;
  /** Air-cooling inlet temperature. Empty until filled. */
  airInletTemperature: string;
  /** Air-cooling CFM requirements. Empty until filled. */
  airCfmRequirements: string;
  /** Optional note on Cooling - Site Implementation. Empty on older records. */
  coolingNotes: string;
}

/** Locked project vendors by CDU topology (standards / site fill). */
export interface CduVendorConvention {
  topology: CduTopology;
  vendors: string[];
}

export type EwTechnology = 'InfiniBand' | 'Ethernet/RoCEv2' | 'Other';

/** Master Basis of Design revision. Replaces the ARB stub. */
export type BodStatus = 'draft' | 'issued' | 'approved';

export const REVISION_LABEL: Record<BodStatus, string> = {
  draft: 'Draft',
  issued: 'Issued',
  approved: 'Approved',
};

/**
 * What a catalog row counts. Quantities are derived from the site record.
 * `gpuNodes` applies on Rack Server / HGX (nodes per SU). `gpuRacks` applies
 * on Rack Scale (racks per SU). The other rail yields no quantity.
 */
export type CatalogQuantitySource =
  | 'gpuNodes'
  | 'gpuRacks'
  | 'cpuNodes'
  | 'cpuRacks'
  | 'storageNodes'
  | 'storageRacks'
  | 'nsLeaf'
  | 'nsSpine'
  | 'nsSuperSpine'
  | 'ewLeaf'
  | 'ewSpine'
  | 'ewSuperSpine'
  | 'mgmtLeaf'
  | 'mgmtSpine'
  | 'mgmtSuperSpine'
  | 'cdu'
  | 'knownRacks'
  | 'leafCables';

/** Vendor-neutral equipment row. Edited under Standards; stored on the server. */
export interface CatalogItem {
  id: string;
  role: string;
  partNumber: string;
  description: string;
  quantitySource: CatalogQuantitySource;
}

export interface ValidationFailure {
  id: string;
  rule: string;
  detail: string;
}

/** Snapshot written with the site on save. The form also evaluates live. */
export interface SiteValidation {
  checkedAt: string;
  failures: ValidationFailure[];
}

export type ModuleId =
  | 'foundation'
  | 'network'
  | 'storage'
  | 'cpu-nodes'
  | 'gpu-nodes'
  | 'edge-network'
  | 'control-plane';

export interface SuBaseline {
  rail: GpuRail;
  family: string;
  nodesPerSu?: number;
  racksPerSu?: number;
  gpusPerSu: number;
}

export interface PlaneNaming {
  frontEnd: string;
  eastWest: string;
  management: string;
  frontEndRole: string;
  eastWestRole: string;
  managementRole: string;
}

export interface CoolingDefaults {
  coolant: string;
  coolantInletC: number;
  coolantReturnMaxC: number;
  cduTopology: CduTopology;
  cduRedundancy: string;
  coolingMode: CoolingMode;
  /** Canonical vendors per topology: in-rack Dell/Super Micro; end-of-row Vertiv */
  cduVendors: CduVendorConvention[];
  /** CDU quick-connect or valve designation. Include the type name; unit is not implied. */
  cduConnectorValveType: string;
  /** CDU hose length, with unit in the value (for example "2 m"). */
  cduHoseLength: string;
  /** CDU hose diameter, with unit in the value (for example "1 in"). */
  cduHoseDiameter: string;
  /** CDU hose connection side. */
  cduConnection: FeedSide;
  /** Current RDHX vendor convention */
  rdhxVendor: string;
  /** RDHX manifold or hose connector designation. */
  rdhxConnectorType: string;
  /** RDHX liquid supply feed side. */
  rdhxLiquidFeed: FeedSide;
  /** RDHX power feed side. */
  rdhxPowerFeed: FeedSide;
}

/** Project power standard for one rack type (feed, whip, PDU, shelf). */
export interface RackPowerStandard {
  rackType: string;
  voltage: string;
  amps: string;
  /** Whip length from the feed to the rack. Empty until the project fills it in. */
  whipLength: string;
  pdu: string;
  /** Connector on the PDU side of the whip. */
  pduConnectorType: string;
  powerShelf: string;
  /** Connector on the power shelf. */
  powerShelfConnectorType: string;
}

export interface ProjectStandards {
  id: string;
  planeNaming: PlaneNaming;
  suBaselines: SuBaseline[];
  cooling: CoolingDefaults;
  /** One row per rack type. Spec fields start empty until the project fills them. */
  powerRacks: RackPowerStandard[];
  rackRoles: string[];
  workflowNote: string;
  updatedAt: string;
}

export interface BodTemplateModule {
  id: ModuleId;
  name: string;
  description: string;
  stub?: boolean;
}

export interface BodTemplate {
  id: string;
  name: string;
  description: string;
  version: string;
  modules: BodTemplateModule[];
  createdAt: string;
  updatedAt: string;
  /** Seeded from docs/bod-template when true */
  seeded?: boolean;
}

/** Optic type on a North-South or East-West transceiver plane. Empty until chosen. */
export const OPTIC_TYPES = ['MMF', 'SMF'] as const;
export type OpticType = (typeof OPTIC_TYPES)[number] | '';

/** North-South transceiver quantities. Null until this site enters one. */
export interface NorthSouthTransceivers {
  /** Checked N/A is a valid response and the quantities and optic are not required. */
  notApplicable: boolean;
  hostToLeaf: number | null;
  leafToSpine: number | null;
  spineToEdge: number | null;
  opticType: OpticType;
}

/** East-West transceiver quantities. Null until this site enters one. */
export interface EastWestTransceivers {
  /** Checked N/A is a valid response and the quantities and optic are not required. */
  notApplicable: boolean;
  hostToLeaf: number | null;
  leafToSpine: number | null;
  spineToSuperspine: number | null;
  opticType: OpticType;
}

/** Management-network transceiver quantity. No optic type. Null until entered. */
export interface ManagementTransceivers {
  switchToAggregation: number | null;
}

/**
 * Transceivers for this site. Older records leave every quantity empty and
 * both optic types unselected.
 */
export interface TransceiverPlan {
  northSouth: NorthSouthTransceivers;
  eastWest: EastWestTransceivers;
  management: ManagementTransceivers;
}

/** Per-plane switch counts by fabric role (leaf / spine / super spine). */
export interface NetworkSwitchPlan {
  leafCount: number;
  spineCount: number;
  superSpineCount: number;
  /** OEM / vendor name for the plane’s switches. */
  manufacturer: string;
  /** Switch model / SKU designation. */
  model: string;
  type: string;
  notes: string;
}

export interface CpuPlan {
  /** Checked N/A drops the rest of the CPU fields and is a valid response. */
  notApplicable: boolean;
  nodeCount: number;
  rackCount: number;
  /** OEM / vendor for CPU nodes. Empty on records that have not been filled. */
  vendor: string;
  /** Current CPU node standard version. Empty until filled. */
  currentStandardVersion: string;
  notes: string;
}

export interface StoragePlan {
  /** Checked N/A drops the rest of the storage fields and is a valid response. */
  notApplicable: boolean;
  nodeCount: number;
  /** Total storage in PB. The only storage-capacity number on the site. */
  capacityPb: number;
  rackCount: number;
  /** OEM / vendor for storage nodes. Empty on records that have not been filled. */
  vendor: string;
  /** Current storage standard version. Empty until filled. */
  currentStandardVersion: string;
  notes: string;
}

/** Edge Network scope. Empty until the site chooses. */
export const EDGE_SCOPES = ['In scope', 'Not in scope', 'Draft'] as const;
export type EdgeScope = (typeof EDGE_SCOPES)[number] | '';

/** Netris deployment. Empty until the site chooses. */
export const NETRIS_DEPLOYMENTS = [
  'HA cluster',
  'appliance pair',
  'cloud-hosted',
  'other',
] as const;
export type NetrisDeployment = (typeof NETRIS_DEPLOYMENTS)[number] | '';

/** Edge tier. Separate from Front-end, East-West, and Management. */
export interface EdgeNetworkPlan {
  scope: EdgeScope;
  role: string;
  technology: string;
  topology: string;
  rackCount: number;
  notes: string;
}

/** Netris control plane for this site. Empty until filled. */
export interface NetrisPlan {
  scope: EdgeScope;
  version: string;
  deployment: NetrisDeployment;
  controllerCount: number;
  /** Softgate count. Null until entered. 0 is a stored count. */
  softgateCount: number | null;
  placement: string;
  notes: string;
}

/** Type of project on the Project Scope panel. Empty until chosen. */
export const PROJECT_TYPES = ['New', 'Refit', 'Move', 'Expand'] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number] | '';

/** Target use on the Project Scope panel. Empty until chosen. */
export const TARGET_USES = [
  'Eng/dev',
  'Reserved',
  'On Demand',
  'Lightning Platform',
] as const;
export type TargetUse = (typeof TARGET_USES)[number] | '';

/** OEM or ODM on the GPU Family panel. Empty until chosen. */
export const OEM_ODM_OPTIONS = ['Dell', 'SuperMicro', 'HPE', 'Lenovo', 'ODM'] as const;
export type OemOdm = (typeof OEM_ODM_OPTIONS)[number] | '';

/** Site / cluster BoD — Project field model from the site input form. */
export interface SiteBod extends SiteCoolingImplementation {
  id: string;
  templateId: string;
  name: string;
  /** Who prepared this BoD. Empty until written, including on older records. */
  preparedBy: string;
  /**
   * Login account that saved this record. Empty on records saved before this
   * field existed. Never a password.
   */
  loginUser: string;
  /** Type of project. Empty until chosen, including on older records. */
  projectType: ProjectType;
  /** Free-text detail of the project. Empty until written. */
  projectDetail: string;
  /** Target use. Empty until chosen, including on older records. */
  targetUse: TargetUse;
  /** Rack elevation drawing. Empty until filled, including on older records. */
  rackElevation: string;
  /** Rack layout drawing. Empty until filled, including on older records. */
  rackLayout: string;
  /** Point-to-point matrix. Empty until filled, including on older records. */
  p2pMatrix: string;
  siteCode: string;
  location: string;
  powerBudgetMw: number;
  /** Site Information cooling capability. Not the Racks cooling field. */
  coolingCapability: CoolingCapability;
  gpuFamily: string;
  /** OEM or ODM for the GPU platform. Empty until chosen, including on older records. */
  oemOdm: OemOdm;
  /** Follows the GPU family. Not typed separately. */
  gpuRail: SiteGpuRail;
  /**
   * HGX node count. GPU count is this × 8 for HGX families.
   * Null when the record has no node count (including a kept legacy GPU count).
   */
  hgxNodeCount: number | null;
  /**
   * NVL72 rack count. GPU count is this × 72 for Rack Scale families.
   * Null when the record has no rack count.
   */
  nvl72RackCount: number | null;
  /**
   * Calculated GPU count, or a legacy count that did not divide evenly
   * into nodes (× 8) or racks (× 72).
   */
  gpuCount: number | null;
  /** True when gpuCount is a kept legacy value and must stay visible. */
  gpuCountKept: boolean;
  /** One East-West selection. Empty on records that have not chosen yet. */
  eastWestFabric: EastWestFabric;
  /** Rack quantities, standards, and the racks-section cooling choice. */
  racks: SiteRackPlan;
  suCount: number;
  suBaselineOverride?: string;
  northSouth: NetworkSwitchPlan;
  eastWest: NetworkSwitchPlan;
  cpu: CpuPlan;
  storage: StoragePlan;
  /** Edge Network inputs. Older records are filled with an empty plan. */
  edgeNetwork: EdgeNetworkPlan;
  /** Netris control-plane inputs. Older records are filled with an empty plan. */
  netris: NetrisPlan;
  coolingMode: CoolingMode;
  coolant: string;
  cduTopology: CduTopology;
  /** Master Basis of Design revision: draft, issued, or approved. */
  status: BodStatus;
  /** Name of the person who approved this revision. Empty unless approved. */
  approvedBy: string;
  /** ISO time of approval. Empty unless approved. */
  approvedAt: string;
  /** ISO time the revision was issued. Empty while still draft. */
  issuedAt: string;
  /**
   * Service-level requirement (availability, recovery, or the words the
   * customer used). Site, platform, and capacity reuse the fields above.
   */
  sla: string;
  /** Management plane switches. Same shape as North-South and East-West. */
  management: NetworkSwitchPlan;
  /**
   * Transceiver quantities and optic type. Older records open empty.
   * Management network has a quantity and no optic type.
   */
  transceivers: TransceiverPlan;
  /**
   * IP subnet and VLAN lines for Front End, Services, Storage, Backend,
   * and Management. Each group has at least one line.
   */
  subnetVlans: SubnetVlanPlan;
  /** Rule failures at last save. Empty array when the saved record passed. */
  validation: SiteValidation;
  /**
   * Unstructured requirements brief. This is the single free-text intake;
   * module notes stay on CPU, storage, and the switch planes.
   */
  notes: string;
  /**
   * Optional link/path to an existing BoD document (LAN share, URL, file path).
   * Used when registering a BoD that already exists outside the form.
   */
  artifactLink?: string;
  /** Original filename when a BoD artifact was attached (.docx, .md, …). */
  artifactFileName?: string;
  /** Pasted or uploaded text artifact body (markdown/text) kept with the site record. */
  artifactBody?: string;
  /**
   * Original binary artifact (e.g. Word .docx) as base64 — not converted to
   * markdown/JSON. Prefer this for Word site BoDs; open/download as the file.
   */
  artifactBinaryBase64?: string;
  /** MIME type for artifactBinaryBase64 (docx MIME when storing Word). */
  artifactMimeType?: string;
  createdAt: string;
  updatedAt: string;
}

export type RackRole =
  | 'gpu'
  | 'eastWest'
  | 'frontEnd'
  | 'storage'
  | 'cpu'
  | 'edge'
  | 'controller'
  | 'management';

export const RACK_ROLES: { key: RackRole; label: string }[] = [
  { key: 'gpu', label: 'GPU' },
  { key: 'eastWest', label: 'East-West' },
  { key: 'frontEnd', label: 'North-South' },
  { key: 'storage', label: 'Storage' },
  { key: 'cpu', label: 'CPU' },
  { key: 'edge', label: 'Edge' },
  { key: 'controller', label: 'Controller' },
  { key: 'management', label: 'Management' },
];

export type RackMetric =
  | 'quantity'
  | 'phase1'
  | 'phase2'
  | 'phase3'
  | 'nameplateKw'
  | 'nameplateKva'
  | 'operationalKw'
  | 'powerFactor'
  | 'liquidKw'
  | 'airKw'
  | 'minAirflowCfm'
  | 'cfmPerKw'
  | 'tcsFlowLpm'
  | 'wetWeightKg'
  | 'powerWhips'
  | 'feedTopology';

export const RACK_METRICS: { key: RackMetric; label: string; unit?: string }[] = [
  { key: 'quantity', label: 'Quantity (racks)' },
  { key: 'phase1', label: 'Phase 1 quantity' },
  { key: 'phase2', label: 'Phase 2 quantity' },
  { key: 'phase3', label: 'Phase 3 quantity' },
  { key: 'nameplateKw', label: 'Nameplate peak power', unit: 'kW' },
  { key: 'nameplateKva', label: 'Nameplate peak power', unit: 'kVA' },
  { key: 'operationalKw', label: 'Operational peak power', unit: 'kW' },
  { key: 'powerFactor', label: 'Power factor' },
  { key: 'liquidKw', label: 'Liquid load', unit: 'kW' },
  { key: 'airKw', label: 'Air load', unit: 'kW' },
  { key: 'minAirflowCfm', label: 'Minimum airflow', unit: 'CFM' },
  { key: 'cfmPerKw', label: 'Airflow per kW air load', unit: 'CFM/kW' },
  { key: 'tcsFlowLpm', label: 'TCS flow at design inlet', unit: 'L/min' },
  { key: 'wetWeightKg', label: 'Weight, wet', unit: 'kg' },
  { key: 'powerWhips', label: 'Power whips' },
  { key: 'feedTopology', label: 'Feed topology' },
];

export type RackCellValue = string | number;

export interface RackTypeMatrix {
  id: string;
  siteBodId: string;
  siteLabel: string;
  gpuFamilyLabel: string;
  /** metric → role → value */
  cells: Record<RackMetric, Partial<Record<RackRole, RackCellValue>>>;
  /** Shared hall-level fields */
  operationalPeakBasis: string;
  supplyAirC: string;
  supplyAirMaxC: string;
  ashraeClass: string;
  heightMm: string;
  widthMm: string;
  depthMm: string;
  voltage: string;
  updatedAt: string;
}

export interface AppStore {
  version: 1;
  standards: ProjectStandards;
  templates: BodTemplate[];
  siteBods: SiteBod[];
  rackMatrices: RackTypeMatrix[];
  /** Server-backed equipment catalog. Defaults until the server answers. */
  catalog: CatalogItem[];
}
