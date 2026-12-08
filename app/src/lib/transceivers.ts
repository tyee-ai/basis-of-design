import type { OpticType, TransceiverPlan } from '../types/models';

export function emptyTransceivers(): TransceiverPlan {
  return {
    northSouth: {
      notApplicable: false,
      hostToLeaf: null,
      leafToSpine: null,
      spineToEdge: null,
      opticType: '',
    },
    eastWest: {
      notApplicable: false,
      hostToLeaf: null,
      leafToSpine: null,
      spineToSuperspine: null,
      opticType: '',
    },
    management: {
      switchToAggregation: null,
    },
  };
}

export function cloneTransceivers(plan: TransceiverPlan): TransceiverPlan {
  return {
    northSouth: { ...plan.northSouth },
    eastWest: { ...plan.eastWest },
    management: { ...plan.management },
  };
}

function plane(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

/** A stored quantity. Missing, blank, and non-numbers stay empty. */
export function quantityFrom(value: unknown): number | null {
  if (typeof value === 'boolean' || typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return value;
}

export function opticFrom(value: unknown): OpticType {
  return value === 'MMF' || value === 'SMF' ? value : '';
}

/** What the quantity box holds. Blank stays empty rather than becoming zero. */
export function parseQuantity(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Older records have no transceiver plan. Those open with empty quantities
 * and no optic type selected.
 */
export function migrateTransceivers(raw: unknown): TransceiverPlan {
  const source = plane(raw);
  const northSouth = plane(source.northSouth);
  const eastWest = plane(source.eastWest);
  const management = plane(source.management);
  return {
    northSouth: {
      notApplicable: northSouth.notApplicable === true,
      hostToLeaf: quantityFrom(northSouth.hostToLeaf),
      leafToSpine: quantityFrom(northSouth.leafToSpine),
      spineToEdge: quantityFrom(northSouth.spineToEdge),
      opticType: opticFrom(northSouth.opticType),
    },
    eastWest: {
      notApplicable: eastWest.notApplicable === true,
      hostToLeaf: quantityFrom(eastWest.hostToLeaf),
      leafToSpine: quantityFrom(eastWest.leafToSpine),
      spineToSuperspine: quantityFrom(eastWest.spineToSuperspine),
      opticType: opticFrom(eastWest.opticType),
    },
    management: {
      switchToAggregation: quantityFrom(management.switchToAggregation),
    },
  };
}
