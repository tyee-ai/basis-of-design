import type { NetworkSwitchPlan } from '../types/models';

export function SwitchPlanFields({
  idPrefix,
  title,
  value,
  onChange,
}: {
  idPrefix: string;
  title: string;
  value: NetworkSwitchPlan;
  onChange: (next: NetworkSwitchPlan) => void;
}) {
  function setCount(key: 'leafCount' | 'spineCount' | 'superSpineCount', raw: string) {
    onChange({ ...value, [key]: Number(raw) || 0 });
  }

  function setText(key: 'manufacturer' | 'model' | 'type' | 'notes', raw: string) {
    onChange({ ...value, [key]: raw });
  }

  return (
    <>
      <h3 className="panel-subhead">{title}</h3>
      <div className="grid-3">
        <div className="field">
          <label htmlFor={`${idPrefix}Leaf`}>Leaf count</label>
          <input
            id={`${idPrefix}Leaf`}
            type="number"
            min={0}
            value={value.leafCount}
            onChange={(e) => setCount('leafCount', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}Spine`}>Spine count</label>
          <input
            id={`${idPrefix}Spine`}
            type="number"
            min={0}
            value={value.spineCount}
            onChange={(e) => setCount('spineCount', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}SuperSpine`}>Super Spine count</label>
          <input
            id={`${idPrefix}SuperSpine`}
            type="number"
            min={0}
            value={value.superSpineCount}
            onChange={(e) => setCount('superSpineCount', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}Manufacturer`}>Manufacturer</label>
          <input
            id={`${idPrefix}Manufacturer`}
            value={value.manufacturer}
            onChange={(e) => setText('manufacturer', e.target.value)}
            placeholder="OEM / vendor"
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}Model`}>Switch model</label>
          <input
            id={`${idPrefix}Model`}
            value={value.model}
            onChange={(e) => setText('model', e.target.value)}
            placeholder="Model / SKU"
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}Type`}>Switch type</label>
          <input
            id={`${idPrefix}Type`}
            value={value.type}
            onChange={(e) => setText('type', e.target.value)}
            placeholder="Leaf / spine class"
          />
        </div>
        <div className="field span-3">
          <label htmlFor={`${idPrefix}Notes`}>Notes</label>
          <input
            id={`${idPrefix}Notes`}
            value={value.notes}
            onChange={(e) => setText('notes', e.target.value)}
          />
        </div>
      </div>
    </>
  );
}
