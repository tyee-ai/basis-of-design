import { CANONICAL_MODULES } from '../data/seed';

export type NavChild = {
  to: string;
  label: string;
  end?: boolean;
};

export type NavItem = {
  to: string;
  label: string;
  end?: boolean;
  /** When set, sidebar shows expandable children under this item. */
  children?: NavChild[];
};

/** Canonical template id used for Templates → module sidebar links. */
export const SIDEBAR_TEMPLATE_ID = 'tmpl-canonical';

export const STANDARDS_SECTIONS = [
  {
    id: 'network-plane-naming',
    to: '/standards/network-plane-naming',
    label: 'Network Plane Naming',
  },
  {
    id: 'su-baseline',
    to: '/standards/su-baseline',
    label: 'SU Baseline by GPU Family',
  },
  {
    id: 'data-center-cooling',
    to: '/standards/data-center-cooling',
    label: 'Data Center Cooling',
  },
  {
    id: 'power',
    to: '/standards/power',
    label: 'Power',
  },
  {
    id: 'equipment-catalog',
    to: '/standards/equipment-catalog',
    label: 'Equipment catalog',
  },
  {
    id: 'workflow',
    to: '/standards/workflow',
    label: 'Workflow',
  },
] as const;

export type StandardsSectionId = (typeof STANDARDS_SECTIONS)[number]['id'];

export function isStandardsSectionId(id: string): id is StandardsSectionId {
  return STANDARDS_SECTIONS.some((s) => s.id === id);
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Overview', end: true },
  {
    to: '/templates',
    label: 'Templates',
    children: CANONICAL_MODULES.map((m) => ({
      to: `/templates/${SIDEBAR_TEMPLATE_ID}/modules/${m.id}`,
      label: m.name,
    })),
  },
  { to: '/sites', label: 'Site BoDs' },
  { to: '/reachability', label: 'Reachability' },
  {
    to: '/standards',
    label: 'Standards',
    children: STANDARDS_SECTIONS.map((s) => ({
      to: s.to,
      label: s.label,
    })),
  },
  { to: '/rack-types', label: 'Rack types' },
];
