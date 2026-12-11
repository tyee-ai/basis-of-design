import { coolingModeLabel } from '../data/cooling';
import { QUANTITY_SOURCES } from '../data/catalog';
import { deriveDesign, quantityFor, type DesignNumbers } from './engineering';
import { formatWhen } from './revision';
import {
  REVISION_LABEL,
  type CatalogItem,
  type NetworkSwitchPlan,
  type PlaneNaming,
  type ProjectStandards,
  type RackTypeMatrix,
  type SiteBod,
} from '../types/models';

export type PackageId = 'facility' | 'network' | 'deployment' | 'procurement';

export interface PackageBlock {
  kind: 'p' | 'table' | 'list';
  text?: string;
  headers?: string[];
  rows?: string[][];
  items?: string[];
}

export interface PackageSection {
  heading: string;
  blocks: PackageBlock[];
}

export interface DesignPackage {
  id: PackageId;
  title: string;
  audience: string;
  filename: string;
  markdown: string;
  sections: PackageSection[];
}

const PACKAGE_META: Record<PackageId, { title: string; audience: string; slug: string }> = {
  facility: {
    title: 'Facility engineering package',
    audience: 'Data center operator',
    slug: 'facility-package',
  },
  network: {
    title: 'Network design package',
    audience: 'Network engineering',
    slug: 'network-package',
  },
  deployment: {
    title: 'Deployment package',
    audience: 'Data center operations',
    slug: 'deployment-package',
  },
  procurement: {
    title: 'Procurement package',
    audience: 'Purchasing',
    slug: 'procurement-package',
  },
};

function safeName(site: SiteBod): string {
  return (site.name || site.siteCode || site.id).replace(/[^\w.-]+/g, '_');
}

function text(value: string | undefined): string {
  const v = value?.trim();
  return v ? v : '—';
}

function markdownFrom(sections: PackageSection[]): string {
  const parts: string[] = [];
  for (const section of sections) {
    parts.push(`## ${section.heading}`);
    parts.push('');
    for (const block of section.blocks) {
      if (block.kind === 'p' && block.text) {
        parts.push(block.text);
        parts.push('');
      } else if (block.kind === 'list' && block.items) {
        for (const item of block.items) parts.push(`- [ ] ${item}`);
        parts.push('');
      } else if (block.kind === 'table' && block.headers && block.rows) {
        parts.push(`| ${block.headers.join(' | ')} |`);
        parts.push(`| ${block.headers.map(() => '---').join(' | ')} |`);
        for (const row of block.rows) {
          parts.push(`| ${row.join(' | ')} |`);
        }
        parts.push('');
      }
    }
  }
  return parts.join('\n').trim() + '\n';
}

function intro(site: SiteBod, audience: string): PackageSection {
  const revision = REVISION_LABEL[site.status] ?? site.status;
  const approved =
    site.status === 'approved' && site.approvedBy
      ? `Approved by ${site.approvedBy}${site.approvedAt ? ` on ${formatWhen(site.approvedAt)}` : ''}.`
      : 'Not approved.';
  return {
    heading: 'Source',
    blocks: [
      {
        kind: 'p',
        text: `${site.name || 'Untitled'} (${site.siteCode || 'no site code'}) · ${site.location || 'no location'}. Audience: ${audience}. Revision: ${revision}. ${approved} Login user: ${site.loginUser.trim()}. Generated from the saved site record. Imported Word files are not converted.`,
      },
    ],
  };
}

function powerRows(standards: ProjectStandards): string[][] {
  return standards.powerRacks.map((row) => [
    text(row.rackType),
    text(row.voltage),
    text(row.amps),
    text(row.whipLength),
    text(row.pdu),
    text(row.pduConnectorType),
    text(row.powerShelf),
    text(row.powerShelfConnectorType),
  ]);
}

function spaceRows(site: SiteBod, design: DesignNumbers): string[][] {
  return [
    [
      'GPU',
      design.gpuRacks != null ? String(design.gpuRacks) : 'Not in this SU baseline',
      design.gpuNodes != null ? String(design.gpuNodes) : 'Not in this SU baseline',
      design.basisNote,
    ],
    [
      'CPU',
      site.cpu.notApplicable ? 'N/A' : String(site.cpu.rackCount),
      site.cpu.notApplicable ? 'N/A' : String(site.cpu.nodeCount),
      site.cpu.notApplicable ? '' : text(site.cpu.notes),
    ],
    [
      'Storage',
      site.storage.notApplicable ? 'N/A' : String(site.storage.rackCount),
      site.storage.notApplicable ? 'N/A' : String(site.storage.nodeCount),
      site.storage.notApplicable ? '' : text(site.storage.notes),
    ],
    [
      'Network devices',
      '—',
      String(
        design.nsLeaf +
          design.nsSpine +
          design.nsSuperSpine +
          design.ewLeaf +
          design.ewSpine +
          design.ewSuperSpine +
          design.mgmtLeaf +
          design.mgmtSpine +
          design.mgmtSuperSpine,
      ),
      'Switches are devices. They are not turned into racks.',
    ],
  ];
}

function facilityPackage(
  site: SiteBod,
  standards: ProjectStandards,
  rack: RackTypeMatrix | undefined,
  design: DesignNumbers,
): PackageSection[] {
  const vendors =
    standards.cooling.cduVendors.find((row) => row.topology === site.cduTopology)?.vendors ??
    [];
  const rackNotes: string[] = [];
  if (rack) {
    if (rack.heightMm || rack.widthMm || rack.depthMm) {
      rackNotes.push(
        `Hall rack envelope from the rack matrix: ${text(rack.heightMm)} mm high, ${text(rack.widthMm)} mm wide, ${text(rack.depthMm)} mm deep.`,
      );
    }
    if (rack.supplyAirC || rack.ashraeClass) {
      rackNotes.push(
        `Supply air ${text(rack.supplyAirC)} °C (max ${text(rack.supplyAirMaxC)}). ASHRAE ${text(rack.ashraeClass)}.`,
      );
    }
  }
  if (!rackNotes.length) {
    rackNotes.push('The rack matrix has no hall dimensions or supply-air figures yet.');
  }

  return [
    intro(site, PACKAGE_META.facility.audience),
    {
      heading: 'Electrical',
      blocks: [
        {
          kind: 'p',
          text: `Site power budget is ${site.powerBudgetMw} MW (${design.powerKw} kW). Feed standards below are the project power rows. Empty cells are not filled in yet.`,
        },
        {
          kind: 'table',
          headers: [
            'Rack type',
            'Voltage',
            'Amps',
            'Whip length',
            'PDU',
            'PDU connector',
            'Power shelf',
            'Shelf connector',
          ],
          rows: powerRows(standards),
        },
      ],
    },
    {
      heading: 'Mechanical',
      blocks: [
        {
          kind: 'p',
          text: `Cooling mode ${coolingModeLabel(site.coolingMode)}. Coolant ${text(site.coolant)}. CDU topology ${site.cduTopology}. ${design.cduCount} CDU${design.cduCount === 1 ? '' : 's'} (one per SU while a CDU topology is in use). Project coolant inlet ${standards.cooling.coolantInletC} °C, return max ${standards.cooling.coolantReturnMaxC} °C, redundancy ${standards.cooling.cduRedundancy}.`,
        },
        {
          kind: 'p',
          text:
            vendors.length > 0
              ? `CDU vendors for ${site.cduTopology}: ${vendors.join(', ')}.`
              : 'No CDU vendor is locked for this topology.',
        },
        {
          kind: 'p',
          text: `RDHX vendor convention is ${standards.cooling.rdhxVendor}. CDU connection ${text(standards.cooling.cduConnection) === '—' ? 'is not set' : standards.cooling.cduConnection}. Hose ${text(standards.cooling.cduHoseLength)} by ${text(standards.cooling.cduHoseDiameter)}, connector ${text(standards.cooling.cduConnectorValveType)}.`,
        },
      ],
    },
    {
      heading: 'Space',
      blocks: [
        {
          kind: 'table',
          headers: ['Role', 'Racks', 'Nodes or devices', 'Basis'],
          rows: spaceRows(site, design),
        },
        {
          kind: 'p',
          text: `Racks section cooling is ${site.racks?.cooling || 'not selected'}.`,
        },
        {
          kind: 'table',
          headers: ['Line', 'Quantity', 'Standard'],
          rows: (
            [
              ['gpu', 'GPU'],
              ['cpu', 'CPU'],
              ['storage', 'Storage'],
              ['edge', 'Edge'],
              ['demarc', 'Demarc'],
              ['eastWestNetwork', 'East-West network'],
              ['northSouthNetwork', 'North-South network'],
              ['expansion', 'Expansion'],
            ] as const
          ).map(([key, label]) => {
            const line = site.racks?.[key];
            if (line?.notApplicable) return [label, 'N/A', '—'];
            return [label, String(line?.quantity ?? 0), line?.standard || '—'];
          }),
        },
        ...rackNotes.map((text) => ({ kind: 'p' as const, text })),
      ],
    },
  ];
}

interface PlaneSpec {
  key: 'northSouth' | 'eastWest' | 'management';
  title: string;
  prefix: string;
  gateway: string;
  vlan: string;
  plan: NetworkSwitchPlan;
  role: string;
}

function planes(site: SiteBod, naming: PlaneNaming): PlaneSpec[] {
  return [
    {
      key: 'northSouth',
      title: naming.frontEnd || 'North-South',
      prefix: '10.16.0.0/16',
      gateway: '10.16.0.1',
      vlan: '100',
      plan: site.northSouth,
      role: naming.frontEndRole || 'Ethernet access to GPU, compute, and storage nodes',
    },
    {
      key: 'eastWest',
      title: naming.eastWest || 'East-West',
      prefix: '10.32.0.0/16',
      gateway: '10.32.0.1',
      vlan: '200',
      plan: site.eastWest,
      role: naming.eastWestRole || 'GPU-to-GPU',
    },
    {
      key: 'management',
      title: naming.management || 'Management',
      prefix: '10.255.0.0/16',
      gateway: '10.255.0.1',
      vlan: '10',
      plan: site.management,
      role: naming.managementRole || 'BMC and network-device management',
    },
  ];
}

function leafSubnets(prefixOctet: string, leafCount: number): string[][] {
  const rows: string[][] = [];
  const shown = Math.min(leafCount, 12);
  for (let i = 1; i <= shown; i += 1) {
    rows.push([
      `Leaf ${i}`,
      `10.${prefixOctet}.${i}.0/24`,
      `10.${prefixOctet}.${i}.1`,
      String(1000 + i),
    ]);
  }
  if (leafCount > shown) {
    rows.push(['…', `${leafCount - shown} more leaf subnets`, '—', '—']);
  }
  if (leafCount === 0) {
    rows.push(['—', 'No leaves on this plane', '—', '—']);
  }
  return rows;
}

function networkPackage(site: SiteBod, standards: ProjectStandards, design: DesignNumbers): PackageSection[] {
  const list = planes(site, standards.planeNaming);
  const topologyRows = list.map((plane) => [
    plane.title,
    String(plane.plan.leafCount),
    String(plane.plan.spineCount),
    String(plane.plan.superSpineCount),
    text(plane.plan.manufacturer),
    text(plane.plan.model),
    text(plane.plan.type),
  ]);
  const ipamRows = list.map((plane) => [
    plane.title,
    plane.prefix,
    plane.gateway,
    plane.vlan,
    plane.role,
  ]);
  const octets: Record<PlaneSpec['key'], string> = {
    northSouth: '16',
    eastWest: '32',
    management: '255',
  };
  const connectivity = [
    `${list[0].title}: ${design.nsLeaf} leaves, ${design.nsSpine} spines, ${design.nsSuperSpine} super spines. ${list[0].role}.`,
    `${list[1].title}: ${design.ewLeaf} leaves, ${design.ewSpine} spines, ${design.ewSuperSpine} super spines. ${list[1].role}.`,
    `${list[2].title}: ${design.mgmtLeaf} leaves, ${design.mgmtSpine} spines, ${design.mgmtSuperSpine} super spines. ${list[2].role}.`,
    design.gpuNodes != null
      ? `North-South access count follows ${design.gpuNodes} HGX nodes (${design.gpuCount ?? 0} GPUs, nodes × 8), plus ${site.cpu.nodeCount} CPU nodes and ${site.storage.nodeCount} storage nodes.`
      : design.gpuRacks != null
        ? `North-South access count follows ${design.gpuRacks} NVL72 racks (${design.gpuCount ?? 0} GPUs, racks × 72), plus ${site.cpu.rackCount} CPU racks and ${site.storage.rackCount} storage racks.`
        : design.gpuCount != null
          ? `GPU count is ${design.gpuCount}. ${design.basisNote}`
          : 'GPU count is not calculated until an HGX node count or an NVL72 rack count is entered.',
    site.eastWestFabric
      ? `East-West fabric: ${site.eastWestFabric}.`
      : 'East-West fabric is not selected.',
  ];

  const subnetSections: PackageSection[] = list.map((plane) => ({
    heading: `${plane.title} leaf subnets`,
    blocks: [
      {
        kind: 'table',
        headers: ['Leaf', 'Subnet', 'Gateway', 'VLAN'],
        rows: leafSubnets(octets[plane.key], plane.plan.leafCount),
      },
    ],
  }));

  return [
    intro(site, PACKAGE_META.network.audience),
    {
      heading: 'Topology',
      blocks: [
        {
          kind: 'p',
          text: 'Each plane is leaf / spine / super spine. Counts, manufacturer, and model come from the site inputs.',
        },
        {
          kind: 'table',
          headers: [
            'Plane',
            'Leaf',
            'Spine',
            'Super spine',
            'Manufacturer',
            'Model',
            'Type',
          ],
          rows: topologyRows,
        },
      ],
    },
    {
      heading: 'IPAM',
      blocks: [
        {
          kind: 'p',
          text: 'One prefix per plane. Each leaf takes the next /24 inside that prefix. This table is a design allocation, not a live IPAM database.',
        },
        {
          kind: 'table',
          headers: ['Plane', 'Prefix', 'Gateway', 'VLAN', 'Purpose'],
          rows: ipamRows,
        },
      ],
    },
    ...subnetSections,
    {
      heading: 'Connectivity',
      blocks: connectivity.map((text) => ({ kind: 'p' as const, text })),
    },
    {
      heading: 'Edge Network',
      blocks: [
        {
          kind: 'p',
          text: 'Edge tier, separate from Front-end, East-West, and Management.',
        },
        {
          kind: 'table',
          headers: ['Scope', 'Role', 'Technology', 'Topology', 'Racks', 'Notes'],
          rows: [[
            text(site.edgeNetwork.scope),
            text(site.edgeNetwork.role),
            text(site.edgeNetwork.technology),
            text(site.edgeNetwork.topology),
            String(site.edgeNetwork.rackCount),
            text(site.edgeNetwork.notes),
          ]],
        },
      ],
    },
    {
      heading: 'Netris',
      blocks: [
        {
          kind: 'p',
          text: 'Netris control plane for this site. Distinct from the Management plane.',
        },
        {
          kind: 'table',
          headers: [
            'Scope',
            'Version',
            'Deployment',
            'Controllers',
            'Softgate count',
            'Placement',
            'Notes',
          ],
          rows: [[
            text(site.netris.scope),
            text(site.netris.version),
            text(site.netris.deployment),
            String(site.netris.controllerCount),
            site.netris.softgateCount == null ? '' : String(site.netris.softgateCount),
            text(site.netris.placement),
            text(site.netris.notes),
          ]],
        },
      ],
    },
  ];
}

function deploymentPackage(site: SiteBod, standards: ProjectStandards, design: DesignNumbers): PackageSection[] {
  const gpuRackLine =
    design.gpuRacks != null
      ? `Set ${design.gpuRacks} GPU racks (${design.basisNote})`
      : design.gpuNodes != null
        ? `Set ${design.gpuNodes} GPU nodes. This SU baseline does not define a rack count, so take GPU rack quantity from the rack matrix.`
        : 'GPU rack quantity is not derived. Match a canonical SU baseline or fill the rack matrix.';
  const whip = standards.powerRacks
    .filter((row) => row.whipLength.trim())
    .map((row) => `${row.rackType || 'Rack'}: whip ${row.whipLength}`)
    .join('; ');

  return [
    intro(site, PACKAGE_META.deployment.audience),
    {
      heading: 'Rack',
      blocks: [
        {
          kind: 'list',
          items: [
            gpuRackLine,
            site.cpu.notApplicable
              ? 'CPU nodes are N/A'
              : `Set ${site.cpu.rackCount} CPU racks (${site.cpu.nodeCount} nodes)`,
            site.storage.notApplicable
              ? 'Storage nodes are N/A'
              : `Set ${site.storage.rackCount} storage racks (${site.storage.nodeCount} nodes, ${site.storage.capacityPb} PB)`,
            `Confirm hall power budget ${site.powerBudgetMw} MW before racks land`,
          ],
        },
      ],
    },
    {
      heading: 'Cable',
      blocks: [
        {
          kind: 'list',
          items: [
            `North-South: ${design.nsLeaf} leaves to ${design.nsSpine} spines (${design.nsSuperSpine} super spines)`,
            `East-West: ${design.ewLeaf} leaves to ${design.ewSpine} spines (${design.ewSuperSpine} super spines)`,
            `Management: ${design.mgmtLeaf} leaves to ${design.mgmtSpine} spines (${design.mgmtSuperSpine} super spines)`,
            `Pull ${design.leafCables} leaf cables (two per leaf across the three planes)`,
            whip ? `Power whips from standards — ${whip}` : 'Power whip lengths are still blank on the power standards',
          ],
        },
      ],
    },
    {
      heading: 'Test',
      blocks: [
        {
          kind: 'list',
          items: [
            `Power each landed rack within the ${site.powerBudgetMw} MW budget`,
            `Cooling loop in ${coolingModeLabel(site.coolingMode)} mode with coolant ${text(site.coolant)} at inlet ${standards.cooling.coolantInletC} °C`,
            design.cduCount > 0
              ? `Bring up ${design.cduCount} CDU${design.cduCount === 1 ? '' : 's'} (${site.cduTopology})`
              : 'No CDU in this cooling mode',
            'Link up North-South, East-West, and management leaves',
            design.gpuCount != null
              ? `Enumerate ${design.gpuCount} GPUs`
              : 'GPU enumeration waits on a canonical SU count',
          ],
        },
      ],
    },
    {
      heading: 'Acceptance',
      blocks: [
        {
          kind: 'list',
          items: [
            site.sla.trim() ? `SLA met: ${site.sla.trim()}` : 'SLA recorded on the site BoD',
            design.gpuCount != null
              ? `Delivered GPU count matches ${design.gpuCount}`
              : 'Delivered GPU count matches the foundation override',
            `Storage delivered at ${site.storage.capacityPb} PB`,
            site.status === 'approved'
              ? `Master Basis of Design approved by ${site.approvedBy || '—'} ${site.approvedAt ? formatWhen(site.approvedAt) : ''}`.trim()
              : 'Master Basis of Design is approved with a name and a time',
            site.validation?.failures?.length
              ? `Validation failures cleared (saved record still lists ${site.validation.failures.length})`
              : 'Saved record has no validation failures',
          ],
        },
      ],
    },
  ];
}

function sourceLabel(source: CatalogItem['quantitySource']): string {
  return QUANTITY_SOURCES.find((row) => row.value === source)?.label ?? source;
}

function procurementPackage(
  site: SiteBod,
  catalog: CatalogItem[],
  design: DesignNumbers,
): PackageSection[] {
  const rows: string[][] = [];
  for (const item of catalog) {
    const qty = quantityFor(item.quantitySource, design, site);
    if (qty === 0) continue;
    rows.push([
      text(item.role),
      text(item.partNumber),
      text(item.description),
      qty == null ? 'Not derived' : String(qty),
      sourceLabel(item.quantitySource),
    ]);
  }
  if (!rows.length) {
    rows.push(['—', '—', 'No catalog rows produced a quantity', '—', '—']);
  }
  return [
    intro(site, PACKAGE_META.procurement.audience),
    {
      heading: 'Bill of materials',
      blocks: [
        {
          kind: 'p',
          text: 'Quantities come from the site record. GPU count is HGX nodes × 8 or NVL72 racks × 72. SU baselines stay the canonical sizes. Part numbers come from the equipment catalog. Rows with quantity 0 are omitted. A blank quantity means that count is not part of this family, so no number was invented.',
        },
        {
          kind: 'table',
          headers: ['Role', 'Part number', 'Description', 'Quantity', 'Quantity basis'],
          rows,
        },
      ],
    },
  ];
}

export function buildPackage(
  id: PackageId,
  site: SiteBod,
  standards: ProjectStandards,
  catalog: CatalogItem[],
  rack: RackTypeMatrix | undefined,
): DesignPackage {
  const design = deriveDesign(site);
  const meta = PACKAGE_META[id];
  let sections: PackageSection[];
  if (id === 'facility') sections = facilityPackage(site, standards, rack, design);
  else if (id === 'network') sections = networkPackage(site, standards, design);
  else if (id === 'deployment') sections = deploymentPackage(site, standards, design);
  else sections = procurementPackage(site, catalog, design);

  const titleBlock: PackageSection = {
    heading: meta.title,
    blocks: [
      {
        kind: 'p',
        text: `${site.name || site.siteCode || site.id} — ${meta.audience}`,
      },
    ],
  };
  const all = [titleBlock, ...sections];
  return {
    id,
    title: meta.title,
    audience: meta.audience,
    filename: `${safeName(site)}-${meta.slug}.md`,
    markdown: `# ${meta.title}\n\n${markdownFrom(all)}`,
    sections: all,
  };
}

export function downloadMarkdown(filename: string, markdown: string): void {
  const blob = new Blob([markdown], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
