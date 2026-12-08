import { parseQuantity } from '../lib/transceivers';
import { OPTIC_TYPES, type OpticType, type TransceiverPlan } from '../types/models';

function QuantityField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: number | null;
  onChange: (next: number | null) => void;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        min={1}
        step={1}
        required
        value={value ?? ''}
        onChange={(e) => onChange(parseQuantity(e.target.value))}
      />
    </div>
  );
}

function OpticField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: OpticType;
  onChange: (next: OpticType) => void;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>Optic type</label>
      <select
        id={id}
        value={value}
        required
        onChange={(e) =>
          onChange(e.target.value === 'MMF' || e.target.value === 'SMF' ? e.target.value : '')
        }
      >
        {value === '' && <option value="">Select</option>}
        {OPTIC_TYPES.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

function NaFlag({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="field optional">
      <label className="choice" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        N/A
      </label>
    </div>
  );
}

/** North-South, East-West, and management-network transceiver inputs. */
export function TransceiverFields({
  value,
  onChange,
}: {
  value: TransceiverPlan;
  onChange: (next: TransceiverPlan) => void;
}) {
  const northSouth = value.northSouth;
  const eastWest = value.eastWest;
  return (
    <>
      <h3 className="panel-subhead">North-South</h3>
      <NaFlag
        id="xcvr-ns-na"
        checked={northSouth.notApplicable}
        onChange={(notApplicable) =>
          onChange({ ...value, northSouth: { ...northSouth, notApplicable } })
        }
      />
      {!northSouth.notApplicable && (
      <div className="grid-3">
        <QuantityField
          id="xcvr-ns-host-to-leaf"
          label="Quantity host to leaf"
          value={northSouth.hostToLeaf}
          onChange={(hostToLeaf) =>
            onChange({ ...value, northSouth: { ...northSouth, hostToLeaf } })
          }
        />
        <QuantityField
          id="xcvr-ns-leaf-to-spine"
          label="Quantity leaf to spine"
          value={northSouth.leafToSpine}
          onChange={(leafToSpine) =>
            onChange({ ...value, northSouth: { ...northSouth, leafToSpine } })
          }
        />
        <QuantityField
          id="xcvr-ns-spine-to-edge"
          label="Quantity spine to edge"
          value={northSouth.spineToEdge}
          onChange={(spineToEdge) =>
            onChange({ ...value, northSouth: { ...northSouth, spineToEdge } })
          }
        />
        <OpticField
          id="xcvr-ns-optic"
          value={northSouth.opticType}
          onChange={(opticType) =>
            onChange({ ...value, northSouth: { ...northSouth, opticType } })
          }
        />
      </div>
      )}
      <h3 className="panel-subhead">East-West</h3>
      <NaFlag
        id="xcvr-ew-na"
        checked={eastWest.notApplicable}
        onChange={(notApplicable) =>
          onChange({ ...value, eastWest: { ...eastWest, notApplicable } })
        }
      />
      {!eastWest.notApplicable && (
      <div className="grid-3">
        <QuantityField
          id="xcvr-ew-host-to-leaf"
          label="Quantity host to leaf"
          value={eastWest.hostToLeaf}
          onChange={(hostToLeaf) =>
            onChange({ ...value, eastWest: { ...eastWest, hostToLeaf } })
          }
        />
        <QuantityField
          id="xcvr-ew-leaf-to-spine"
          label="Quantity leaf to spine"
          value={eastWest.leafToSpine}
          onChange={(leafToSpine) =>
            onChange({ ...value, eastWest: { ...eastWest, leafToSpine } })
          }
        />
        <QuantityField
          id="xcvr-ew-spine-to-superspine"
          label="Quantity spine to superspine"
          value={eastWest.spineToSuperspine}
          onChange={(spineToSuperspine) =>
            onChange({ ...value, eastWest: { ...eastWest, spineToSuperspine } })
          }
        />
        <OpticField
          id="xcvr-ew-optic"
          value={eastWest.opticType}
          onChange={(opticType) =>
            onChange({ ...value, eastWest: { ...eastWest, opticType } })
          }
        />
      </div>
      )}
      <h3 className="panel-subhead">Management network</h3>
      <div className="grid-3">
        <QuantityField
          id="xcvr-mgmt-switch-to-aggregation"
          label="Quantity management switch to management aggregation"
          value={value.management.switchToAggregation}
          onChange={(switchToAggregation) =>
            onChange({ ...value, management: { switchToAggregation } })
          }
        />
      </div>
    </>
  );
}
