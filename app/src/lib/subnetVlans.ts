import type { SubnetVlanLine, SubnetVlanPlan } from '../types/models';
import { SUBNET_VLAN_GROUPS } from '../types/models';

export function emptySubnetLine(): SubnetVlanLine {
  return { subnet: '', vlan: '' };
}

/** One empty IP subnet and VLAN line in each group. */
export function emptySubnetVlanPlan(): SubnetVlanPlan {
  return {
    frontEnd: [emptySubnetLine()],
    services: [emptySubnetLine()],
    storage: [emptySubnetLine()],
    backend: [emptySubnetLine()],
    management: [emptySubnetLine()],
  };
}

export function cloneSubnetVlanPlan(plan: SubnetVlanPlan): SubnetVlanPlan {
  const copy = {} as SubnetVlanPlan;
  for (const group of SUBNET_VLAN_GROUPS) {
    copy[group.key] = plan[group.key].map((line) => ({ ...line }));
  }
  return copy;
}

function lineFrom(value: unknown): SubnetVlanLine | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  return {
    subnet: typeof row.subnet === 'string' ? row.subnet : '',
    vlan: typeof row.vlan === 'string' ? row.vlan : '',
  };
}

/**
 * Five groups, each with at least one line.
 * A record that only has the earlier single pair keeps that pair on Front End.
 */
export function migrateSubnetVlans(
  raw: unknown,
  legacy?: { ipSubnet?: unknown; vlan?: unknown },
): SubnetVlanPlan {
  const plan = emptySubnetVlanPlan();
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  let hadPlan = false;
  if (source) {
    for (const group of SUBNET_VLAN_GROUPS) {
      const rows = source[group.key];
      if (!Array.isArray(rows)) continue;
      hadPlan = true;
      const lines = rows
        .map(lineFrom)
        .filter((line): line is SubnetVlanLine => line != null);
      plan[group.key] = lines.length > 0 ? lines : [emptySubnetLine()];
    }
  }
  if (!hadPlan) {
    const subnet = typeof legacy?.ipSubnet === 'string' ? legacy.ipSubnet : '';
    const vlan = typeof legacy?.vlan === 'string' ? legacy.vlan : '';
    if (subnet || vlan) {
      plan.frontEnd = [{ subnet, vlan }];
    }
  }
  return plan;
}
