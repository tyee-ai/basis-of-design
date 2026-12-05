import type { CatalogItem, CatalogQuantitySource } from '../types/models';

export const QUANTITY_SOURCES: { value: CatalogQuantitySource; label: string }[] = [
  { value: 'gpuNodes', label: 'GPU nodes (HGX nodes per SU)' },
  { value: 'gpuRacks', label: 'GPU racks (NVL72 racks per SU)' },
  { value: 'cpuNodes', label: 'CPU nodes' },
  { value: 'cpuRacks', label: 'CPU racks' },
  { value: 'storageNodes', label: 'Storage nodes' },
  { value: 'storageRacks', label: 'Storage racks' },
  { value: 'nsLeaf', label: 'North-South leaves' },
  { value: 'nsSpine', label: 'North-South spines' },
  { value: 'nsSuperSpine', label: 'North-South super spines' },
  { value: 'ewLeaf', label: 'East-West leaves' },
  { value: 'ewSpine', label: 'East-West spines' },
  { value: 'ewSuperSpine', label: 'East-West super spines' },
  { value: 'mgmtLeaf', label: 'Management leaves' },
  { value: 'mgmtSpine', label: 'Management spines' },
  { value: 'mgmtSuperSpine', label: 'Management super spines' },
  { value: 'cdu', label: 'CDUs (one per SU when a CDU is in use)' },
  { value: 'knownRacks', label: 'Known racks (GPU when the baseline counts racks, plus CPU and storage)' },
  { value: 'leafCables', label: 'Leaf cables (two per leaf)' },
];

const SOURCE_SET = new Set<string>(QUANTITY_SOURCES.map((s) => s.value));

export function isQuantitySource(value: string): value is CatalogQuantitySource {
  return SOURCE_SET.has(value);
}

/** Vendor-neutral seed. Part numbers are project designations, not OEM SKUs. */
export function defaultCatalog(): CatalogItem[] {
  return [
    {
      id: 'gpu-node',
      role: 'GPU node',
      partNumber: 'BOD-GPU-NODE',
      description: 'GPU compute node. Quantity follows nodes per SU on Rack Server / HGX.',
      quantitySource: 'gpuNodes',
    },
    {
      id: 'gpu-rack',
      role: 'GPU rack',
      partNumber: 'BOD-GPU-RACK',
      description: 'GPU rack. Quantity follows racks per SU on Rack Scale (NVL72).',
      quantitySource: 'gpuRacks',
    },
    {
      id: 'cpu-node',
      role: 'CPU node',
      partNumber: 'BOD-CPU-NODE',
      description: 'CPU compute node',
      quantitySource: 'cpuNodes',
    },
    {
      id: 'cpu-rack',
      role: 'CPU rack',
      partNumber: 'BOD-CPU-RACK',
      description: 'CPU rack',
      quantitySource: 'cpuRacks',
    },
    {
      id: 'storage-node',
      role: 'Storage node',
      partNumber: 'BOD-STOR-NODE',
      description: 'Storage node',
      quantitySource: 'storageNodes',
    },
    {
      id: 'storage-rack',
      role: 'Storage rack',
      partNumber: 'BOD-STOR-RACK',
      description: 'Storage rack',
      quantitySource: 'storageRacks',
    },
    {
      id: 'ns-leaf',
      role: 'North-South leaf',
      partNumber: 'BOD-NS-LEAF',
      description: 'North-South leaf switch',
      quantitySource: 'nsLeaf',
    },
    {
      id: 'ns-spine',
      role: 'North-South spine',
      partNumber: 'BOD-NS-SPINE',
      description: 'North-South spine switch',
      quantitySource: 'nsSpine',
    },
    {
      id: 'ns-super',
      role: 'North-South super spine',
      partNumber: 'BOD-NS-SUPER',
      description: 'North-South super spine switch',
      quantitySource: 'nsSuperSpine',
    },
    {
      id: 'ew-leaf',
      role: 'East-West leaf',
      partNumber: 'BOD-EW-LEAF',
      description: 'East-West leaf switch',
      quantitySource: 'ewLeaf',
    },
    {
      id: 'ew-spine',
      role: 'East-West spine',
      partNumber: 'BOD-EW-SPINE',
      description: 'East-West spine switch',
      quantitySource: 'ewSpine',
    },
    {
      id: 'ew-super',
      role: 'East-West super spine',
      partNumber: 'BOD-EW-SUPER',
      description: 'East-West super spine switch',
      quantitySource: 'ewSuperSpine',
    },
    {
      id: 'mgmt-leaf',
      role: 'Management leaf',
      partNumber: 'BOD-MGMT-SW',
      description: 'Management leaf switch',
      quantitySource: 'mgmtLeaf',
    },
    {
      id: 'mgmt-spine',
      role: 'Management spine',
      partNumber: 'BOD-MGMT-SPINE',
      description: 'Management spine switch',
      quantitySource: 'mgmtSpine',
    },
    {
      id: 'cdu',
      role: 'CDU',
      partNumber: 'BOD-CDU',
      description: 'Coolant distribution unit, one per SU when a CDU topology is in use',
      quantitySource: 'cdu',
    },
    {
      id: 'pdu',
      role: 'Rack PDU',
      partNumber: 'BOD-PDU',
      description: 'Rack PDU, one per rack the baseline and the site record actually count',
      quantitySource: 'knownRacks',
    },
    {
      id: 'cable',
      role: 'Leaf cable',
      partNumber: 'BOD-CABLE',
      description: 'Leaf cable, two per North-South, East-West, and management leaf',
      quantitySource: 'leafCables',
    },
  ];
}

export function blankCatalogItem(): CatalogItem {
  return {
    id: `cat-${crypto.randomUUID().slice(0, 8)}`,
    role: '',
    partNumber: '',
    description: '',
    quantitySource: 'cpuNodes',
  };
}
