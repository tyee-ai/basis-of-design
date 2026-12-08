import type { BackendSubnetRole, SubnetVlanLine, SubnetVlanPlan } from '../types/models';
import { BACKEND_SUBNET_ROLES, SUBNET_VLAN_GROUPS } from '../types/models';

export function emptySubnetLine(): SubnetVlanLine {
  return { notApplicable: false, subnet: '', vlan: '' };
}

/** Backend lines start with an unselected device. Other groups do not carry a role. */
export function emptyBackendSubnetLine(): SubnetVlanLine {
  return { notApplicable: false, subnet: '', vlan: '', role: '' };
}

function backendRole(value: unknown): BackendSubnetRole {
  return (BACKEND_SUBNET_ROLES as readonly string[]).includes(value as string)
    ? (value as BackendSubnetRole)
    : '';
}

/** One empty IP subnet and VLAN line in each group. */
export function emptySubnetVlanPlan(): SubnetVlanPlan {
  return {
    frontEnd: [emptySubnetLine()],
    services: [emptySubnetLine()],
    storage: [emptySubnetLine()],
    backend: [emptyBackendSubnetLine()],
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

function lineFrom(value: unknown, backend: boolean): SubnetVlanLine | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const line: SubnetVlanLine = {
    notApplicable: row.notApplicable === true,
    subnet: typeof row.subnet === 'string' ? row.subnet : '',
    vlan: typeof row.vlan === 'string' ? row.vlan : '',
  };
  if (backend) line.role = backendRole(row.role);
  return line;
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
      const backend = group.key === 'backend';
      const lines = rows
        .map((row) => lineFrom(row, backend))
        .filter((line): line is SubnetVlanLine => line != null);
      const blank = backend ? emptyBackendSubnetLine() : emptySubnetLine();
      plan[group.key] = lines.length > 0 ? lines : [blank];
    }
  }
  if (!hadPlan) {
    const subnet = typeof legacy?.ipSubnet === 'string' ? legacy.ipSubnet : '';
    const vlan = typeof legacy?.vlan === 'string' ? legacy.vlan : '';
    if (subnet || vlan) {
      plan.frontEnd = [{ notApplicable: false, subnet, vlan }];
    }
  }
  return plan;
}
