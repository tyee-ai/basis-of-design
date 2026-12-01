import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useAppStore, useStoreActions } from '../hooks/useStore';
import { Toast } from '../components/Toast';
import {
  CDU_TOPOLOGIES,
  COOLING_MODES,
  FEED_SIDES,
  coolingModeLabel,
} from '../data/cooling';
import { blankPowerRack } from '../data/seed';
import {
  STANDARDS_SECTIONS,
  isStandardsSectionId,
  type StandardsSectionId,
} from '../nav/config';
import type {
  CduTopology,
  CoolingMode,
  FeedSide,
  GpuRail,
  ProjectStandards,
  RackPowerStandard,
  SuBaseline,
} from '../types/models';

const RAILS: GpuRail[] = ['Rack Server / HGX', 'Rack Scale (NVL72)'];

function FeedSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: FeedSide;
  onChange: (value: FeedSide) => void;
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as FeedSide)}
    >
      {FEED_SIDES.map((side) => (
        <option key={side.value || 'unset'} value={side.value}>
          {side.label}
        </option>
      ))}
    </select>
  );
}

const SECTION_COPY: Record<
  StandardsSectionId,
  { title: string; lede: string }
> = {
  'network-plane-naming': {
    title: 'Network Plane Naming',
    lede: 'Canonical labels used across every BoD. Keep these stable.',
  },
  'su-baseline': {
    title: 'SU Baseline by GPU Family',
    lede:
      'Do not invent alternate SU sizes in site copies without an explicit foundation override.',
  },
  'data-center-cooling': {
    title: 'Data Center Cooling',
    lede:
      'Modes: liquid, air, hybrid, RDHX. CDU adds connector/valve, hose length, hose diameter, and top or bottom connection. RDHX adds connector type and top or bottom liquid and power feeds. Locked vendors: in-rack = Dell / Super Micro; end-of-row = Vertiv; RDHX = Motivair.',
  },
  power: {
    title: 'Power',
    lede:
      'Voltage, amps, whip length, PDU, PDU connector, power shelf, and power shelf connector for each rack type. Spec fields start empty until this project fills them in.',
  },
  workflow: {
    title: 'Workflow',
    lede: 'Canonical BoD workflow note for this project.',
  },
};

export function Standards() {
  const { section } = useParams();
  const store = useAppStore();
  const actions = useStoreActions();
  const [form, setForm] = useState<ProjectStandards>(() =>
    structuredClone(store.standards),
  );
  const [toast, setToast] = useState<string | null>(null);

  if (!section || !isStandardsSectionId(section)) {
    return <Navigate to="/standards/network-plane-naming" replace />;
  }

  const copy = SECTION_COPY[section];

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const saved = actions.saveStandards(form);
    setForm(structuredClone(saved));
    setToast('Standards saved');
  }

  function updateBaseline(index: number, patch: Partial<SuBaseline>) {
    setForm((f) => {
      const suBaselines = f.suBaselines.map((b, i) =>
        i === index ? { ...b, ...patch } : b,
      );
      return { ...f, suBaselines };
    });
  }

  function addBaseline() {
    setForm((f) => ({
      ...f,
      suBaselines: [
        ...f.suBaselines,
        {
          rail: 'Rack Server / HGX',
          family: '',
          nodesPerSu: 0,
          gpusPerSu: 0,
        },
      ],
    }));
  }

  function removeBaseline(index: number) {
    setForm((f) => ({
      ...f,
      suBaselines: f.suBaselines.filter((_, i) => i !== index),
    }));
  }

  function updatePowerRack(index: number, patch: Partial<RackPowerStandard>) {
    setForm((f) => ({
      ...f,
      powerRacks: f.powerRacks.map((row, i) =>
        i === index ? { ...row, ...patch } : row,
      ),
    }));
  }

  function addPowerRack() {
    setForm((f) => ({
      ...f,
      powerRacks: [...f.powerRacks, blankPowerRack()],
    }));
  }

  function removePowerRack(index: number) {
    setForm((f) => ({
      ...f,
      powerRacks: f.powerRacks.filter((_, i) => i !== index),
    }));
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <p className="breadcrumb">
            <Link to="/standards/network-plane-naming">Standards</Link>
            <span aria-hidden="true"> / </span>
            <span>{copy.title}</span>
          </p>
          <h1>{copy.title}</h1>
          <p className="lede">{copy.lede}</p>
        </div>
      </div>

      <nav className="section-tabs" aria-label="Standards sections">
        {STANDARDS_SECTIONS.map((s) => (
          <Link
            key={s.id}
            to={s.to}
            className={s.id === section ? 'active' : undefined}
          >
            {s.label}
          </Link>
        ))}
      </nav>

      <form className="stack" onSubmit={onSubmit}>
        {section === 'network-plane-naming' && (
          <div className="panel">
            <h2>Network Plane Naming</h2>
            <p className="panel-meta">
              Canonical labels used across every BoD. Site UI uses{' '}
              <strong>North-South</strong> (historically Front-end / N-S). Keep
              East-West and Management stable.
            </p>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="fe">North-South label</label>
                <input
                  id="fe"
                  value={form.planeNaming.frontEnd}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      planeNaming: {
                        ...form.planeNaming,
                        frontEnd: e.target.value,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="feRole">North-South role</label>
                <input
                  id="feRole"
                  value={form.planeNaming.frontEndRole}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      planeNaming: {
                        ...form.planeNaming,
                        frontEndRole: e.target.value,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="ew">East-West label</label>
                <input
                  id="ew"
                  value={form.planeNaming.eastWest}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      planeNaming: {
                        ...form.planeNaming,
                        eastWest: e.target.value,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="ewRole">East-West role</label>
                <input
                  id="ewRole"
                  value={form.planeNaming.eastWestRole}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      planeNaming: {
                        ...form.planeNaming,
                        eastWestRole: e.target.value,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="mgmt">Management label</label>
                <input
                  id="mgmt"
                  value={form.planeNaming.management}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      planeNaming: {
                        ...form.planeNaming,
                        management: e.target.value,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="mgmtRole">Management role</label>
                <input
                  id="mgmtRole"
                  value={form.planeNaming.managementRole}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      planeNaming: {
                        ...form.planeNaming,
                        managementRole: e.target.value,
                      },
                    })
                  }
                />
              </div>
            </div>
          </div>
        )}

        {section === 'su-baseline' && (
          <div className="panel">
            <div className="section-title" style={{ marginTop: 0 }}>
              <h2 style={{ margin: 0 }}>SU baselines by GPU family</h2>
              <button type="button" className="btn" onClick={addBaseline}>
                Add row
              </button>
            </div>
            <p className="panel-meta">
              Do not invent alternate SU sizes in site copies without an
              explicit foundation override.
            </p>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Rail</th>
                    <th>Family</th>
                    <th>Nodes / SU</th>
                    <th>Racks / SU</th>
                    <th>GPUs / SU</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {form.suBaselines.map((b, i) => (
                    <tr key={i}>
                      <td>
                        <select
                          value={b.rail}
                          onChange={(e) =>
                            updateBaseline(i, {
                              rail: e.target.value as GpuRail,
                            })
                          }
                        >
                          {RAILS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          value={b.family}
                          onChange={(e) =>
                            updateBaseline(i, { family: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={b.nodesPerSu ?? ''}
                          onChange={(e) =>
                            updateBaseline(i, {
                              nodesPerSu: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={b.racksPerSu ?? ''}
                          onChange={(e) =>
                            updateBaseline(i, {
                              racksPerSu: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={b.gpusPerSu}
                          onChange={(e) =>
                            updateBaseline(i, {
                              gpusPerSu: Number(e.target.value) || 0,
                            })
                          }
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-danger"
                          onClick={() => removeBaseline(i)}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'data-center-cooling' && (
          <div className="panel">
            <h2>Data Center Cooling</h2>
            <p className="panel-meta">
              Modes: liquid, air, hybrid, RDHX. Locked vendors stay: in-rack =
              Dell / Super Micro; end-of-row = Vertiv; RDHX = Motivair.
              Connection and hose fields start empty until this project fills
              them. Save writes them with the other standards.
            </p>

            <h3 className="panel-subhead">Coolant &amp; CDU</h3>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="cMode">Default cooling mode</label>
                <select
                  id="cMode"
                  value={form.cooling.coolingMode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: {
                        ...form.cooling,
                        coolingMode: e.target.value as CoolingMode,
                      },
                    })
                  }
                >
                  {COOLING_MODES.map((c) => (
                    <option key={c} value={c}>
                      {coolingModeLabel(c)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="coolant">Coolant</label>
                <input
                  id="coolant"
                  value={form.cooling.coolant}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: { ...form.cooling, coolant: e.target.value },
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="cdu">Default CDU topology</label>
                <select
                  id="cdu"
                  value={form.cooling.cduTopology}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: {
                        ...form.cooling,
                        cduTopology: e.target.value as CduTopology,
                      },
                    })
                  }
                >
                  {CDU_TOPOLOGIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="cduRed">CDU redundancy</label>
                <input
                  id="cduRed"
                  value={form.cooling.cduRedundancy}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: {
                        ...form.cooling,
                        cduRedundancy: e.target.value,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="inlet">Coolant inlet (°C)</label>
                <input
                  id="inlet"
                  type="number"
                  value={form.cooling.coolantInletC}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: {
                        ...form.cooling,
                        coolantInletC: Number(e.target.value) || 0,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="ret">Return max (°C)</label>
                <input
                  id="ret"
                  type="number"
                  value={form.cooling.coolantReturnMaxC}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: {
                        ...form.cooling,
                        coolantReturnMaxC: Number(e.target.value) || 0,
                      },
                    })
                  }
                />
              </div>
            </div>

            <h3 className="panel-subhead">CDU connection</h3>
            <p className="panel-meta">
              Connector or valve type, hose length, hose diameter, and whether
              the CDU connection is on the top or the bottom. Put the unit in
              the length and diameter (for example 2 m, 1 in).
            </p>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="cduConnector">Connector / valve type</label>
                <input
                  id="cduConnector"
                  value={form.cooling.cduConnectorValveType}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: {
                        ...form.cooling,
                        cduConnectorValveType: e.target.value,
                      },
                    })
                  }
                  placeholder="e.g. UQD, FD83"
                />
              </div>
              <div className="field">
                <label htmlFor="cduHoseLength">Hose length</label>
                <input
                  id="cduHoseLength"
                  value={form.cooling.cduHoseLength}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: {
                        ...form.cooling,
                        cduHoseLength: e.target.value,
                      },
                    })
                  }
                  placeholder="e.g. 2 m"
                />
              </div>
              <div className="field">
                <label htmlFor="cduHoseDiameter">Hose diameter</label>
                <input
                  id="cduHoseDiameter"
                  value={form.cooling.cduHoseDiameter}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: {
                        ...form.cooling,
                        cduHoseDiameter: e.target.value,
                      },
                    })
                  }
                  placeholder="e.g. 1 in"
                />
              </div>
              <div className="field">
                <label htmlFor="cduConnection">Connection</label>
                <FeedSelect
                  id="cduConnection"
                  value={form.cooling.cduConnection}
                  onChange={(cduConnection) =>
                    setForm({
                      ...form,
                      cooling: { ...form.cooling, cduConnection },
                    })
                  }
                />
              </div>
            </div>

            <div className="section-title">
              <h3
                style={{
                  fontFamily: 'var(--font-ui)',
                  fontSize: '1rem',
                  margin: 0,
                }}
              >
                CDU vendors by topology
              </h3>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Topology</th>
                    <th>Vendors (comma-separated)</th>
                  </tr>
                </thead>
                <tbody>
                  {form.cooling.cduVendors.map((row, i) => (
                    <tr key={row.topology}>
                      <td>
                        <select
                          value={row.topology}
                          onChange={(e) => {
                            const topology = e.target.value as CduTopology;
                            setForm((f) => ({
                              ...f,
                              cooling: {
                                ...f.cooling,
                                cduVendors: f.cooling.cduVendors.map((r, j) =>
                                  j === i ? { ...r, topology } : r,
                                ),
                              },
                            }));
                          }}
                        >
                          {CDU_TOPOLOGIES.filter(
                            (t) =>
                              t === row.topology ||
                              t === 'in-rack' ||
                              t === 'end-of-row' ||
                              t === 'perimeter',
                          ).map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          value={row.vendors.join(', ')}
                          onChange={(e) => {
                            const vendors = e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            setForm((f) => ({
                              ...f,
                              cooling: {
                                ...f.cooling,
                                cduVendors: f.cooling.cduVendors.map((r, j) =>
                                  j === i ? { ...r, vendors } : r,
                                ),
                              },
                            }));
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className="panel-subhead">RDHX</h3>
            <p className="panel-meta">
              Rear-door heat exchanger mode is first-class alongside liquid /
              air / hybrid. Current project vendor convention: Motivair.
              Liquid feed and power feed are each top or bottom.
            </p>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="rdhxVendor">RDHX vendor</label>
                <input
                  id="rdhxVendor"
                  value={form.cooling.rdhxVendor}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: {
                        ...form.cooling,
                        rdhxVendor: e.target.value,
                      },
                    })
                  }
                  placeholder="Motivair"
                />
              </div>
              <div className="field">
                <label htmlFor="rdhxConnector">Connector type</label>
                <input
                  id="rdhxConnector"
                  value={form.cooling.rdhxConnectorType}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cooling: {
                        ...form.cooling,
                        rdhxConnectorType: e.target.value,
                      },
                    })
                  }
                  placeholder="e.g. UQD"
                />
              </div>
              <div className="field">
                <label htmlFor="rdhxLiquidFeed">Liquid feed</label>
                <FeedSelect
                  id="rdhxLiquidFeed"
                  value={form.cooling.rdhxLiquidFeed}
                  onChange={(rdhxLiquidFeed) =>
                    setForm({
                      ...form,
                      cooling: { ...form.cooling, rdhxLiquidFeed },
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="rdhxPowerFeed">Power feed</label>
                <FeedSelect
                  id="rdhxPowerFeed"
                  value={form.cooling.rdhxPowerFeed}
                  onChange={(rdhxPowerFeed) =>
                    setForm({
                      ...form,
                      cooling: { ...form.cooling, rdhxPowerFeed },
                    })
                  }
                />
              </div>
            </div>
          </div>
        )}

        {section === 'power' && (
          <div className="panel">
            <div className="section-title" style={{ marginTop: 0 }}>
              <h2 style={{ margin: 0 }}>Power by rack type</h2>
              <button type="button" className="btn" onClick={addPowerRack}>
                Add row
              </button>
            </div>
            <p className="panel-meta">
              One row each for GPU, CPU, Storage, Edge, and Network. Voltage,
              amps, whip length, PDU, PDU connector type, power shelf, and
              power shelf connector type start empty until you fill them. Save
              writes them with the other standards.
            </p>
            <div className="table-wrap">
              <table className="data power-standards">
                <thead>
                  <tr>
                    <th>Rack Type</th>
                    <th>Voltage</th>
                    <th>Amps</th>
                    <th>Whip length</th>
                    <th>PDU</th>
                    <th>PDU connector type</th>
                    <th>Power Shelf</th>
                    <th>Power shelf connector type</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {form.powerRacks.map((row, i) => (
                    <tr key={i}>
                      <td>
                        <input
                          aria-label={`Rack type ${i + 1}`}
                          value={row.rackType}
                          placeholder="Rack type"
                          onChange={(e) =>
                            updatePowerRack(i, { rackType: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`${row.rackType || 'Rack'} voltage`}
                          value={row.voltage}
                          placeholder="e.g. 415 V, 3-phase"
                          onChange={(e) =>
                            updatePowerRack(i, { voltage: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`${row.rackType || 'Rack'} amps`}
                          value={row.amps}
                          placeholder="e.g. 60 A"
                          onChange={(e) =>
                            updatePowerRack(i, { amps: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`${row.rackType || 'Rack'} whip length`}
                          value={row.whipLength}
                          placeholder="e.g. 15 ft"
                          onChange={(e) =>
                            updatePowerRack(i, { whipLength: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`${row.rackType || 'Rack'} PDU`}
                          value={row.pdu}
                          placeholder="e.g. metered rack PDU"
                          onChange={(e) =>
                            updatePowerRack(i, { pdu: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`${row.rackType || 'Rack'} PDU connector type`}
                          value={row.pduConnectorType}
                          placeholder="e.g. IEC 60309"
                          onChange={(e) =>
                            updatePowerRack(i, {
                              pduConnectorType: e.target.value,
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`${row.rackType || 'Rack'} power shelf`}
                          value={row.powerShelf}
                          placeholder="e.g. in-rack power shelf"
                          onChange={(e) =>
                            updatePowerRack(i, { powerShelf: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`${row.rackType || 'Rack'} power shelf connector type`}
                          value={row.powerShelfConnectorType}
                          placeholder="e.g. busbar"
                          onChange={(e) =>
                            updatePowerRack(i, {
                              powerShelfConnectorType: e.target.value,
                            })
                          }
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-danger"
                          onClick={() => removePowerRack(i)}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'workflow' && (
          <div className="panel">
            <h2>Workflow note</h2>
            <div className="field">
              <label htmlFor="workflow">Canonical BoD workflow</label>
              <textarea
                id="workflow"
                value={form.workflowNote}
                onChange={(e) =>
                  setForm({ ...form, workflowNote: e.target.value })
                }
              />
            </div>
            <p className="panel-meta" style={{ marginTop: '0.75rem' }}>
              Auth / multi-user sync / ARB automation — out of scope for v1
              <span className="badge warn" style={{ marginLeft: '0.5rem' }}>
                Stub
              </span>
            </p>
          </div>
        )}

        <div className="actions">
          <button type="submit" className="btn btn-primary">
            Save standards
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setForm(structuredClone(store.standards));
              setToast('Reverted unsaved edits');
            }}
          >
            Discard edits
          </button>
        </div>
      </form>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
