import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useAppStore, useSiteSync, useStoreActions } from '../hooks/useStore';
import { Toast } from '../components/Toast';
import {
  CDU_TOPOLOGIES,
  COOLING_MODES,
  FEED_SIDES,
  coolingModeLabel,
} from '../data/cooling';
import { blankCatalogItem, QUANTITY_SOURCES } from '../data/catalog';
import { blankPowerRack } from '../data/seed';
import {
  STANDARDS_SECTIONS,
  isStandardsSectionId,
  type StandardsSectionId,
} from '../nav/config';
import type {
  CatalogItem,
  CduTopology,
  CoolingMode,
  FeedSide,
  GpuRail,
  ProjectStandards,
  RackPowerStandard,
  SuBaseline,
} from '../types/models';

const RAILS: GpuRail[] = ['Rack Server / HGX', 'Rack Scale (NVL72)'];

/** Spec columns for one power-standards rack, in display order. */
const POWER_RACK_FIELDS: {
  key: keyof RackPowerStandard;
  label: string;
  placeholder: string;
  aria: (row: RackPowerStandard, index: number) => string;
}[] = [
  {
    key: 'rackType',
    label: 'Rack Type',
    placeholder: 'Rack type',
    aria: (_row, index) => `Rack type ${index + 1}`,
  },
  {
    key: 'voltage',
    label: 'Voltage',
    placeholder: 'e.g. 415 V, 3-phase',
    aria: (row) => `${row.rackType || 'Rack'} voltage`,
  },
  {
    key: 'amps',
    label: 'Amps',
    placeholder: 'e.g. 60 A',
    aria: (row) => `${row.rackType || 'Rack'} amps`,
  },
  {
    key: 'whipLength',
    label: 'Whip length',
    placeholder: 'e.g. 15 ft',
    aria: (row) => `${row.rackType || 'Rack'} whip length`,
  },
  {
    key: 'pdu',
    label: 'PDU',
    placeholder: 'e.g. metered rack PDU',
    aria: (row) => `${row.rackType || 'Rack'} PDU`,
  },
  {
    key: 'pduConnectorType',
    label: 'PDU connector type',
    placeholder: 'e.g. IEC 60309',
    aria: (row) => `${row.rackType || 'Rack'} PDU connector type`,
  },
  {
    key: 'powerShelf',
    label: 'Power Shelf',
    placeholder: 'e.g. in-rack power shelf',
    aria: (row) => `${row.rackType || 'Rack'} power shelf`,
  },
  {
    key: 'powerShelfConnectorType',
    label: 'Power shelf connector type',
    placeholder: 'e.g. busbar',
    aria: (row) => `${row.rackType || 'Rack'} power shelf connector type`,
  },
];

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
  'equipment-catalog': {
    title: 'Equipment catalog',
    lede:
      'Vendor-neutral parts. Procurement quantities are calculated from the site record and the canonical SU baselines. Part numbers are the ones you edit here, stored on the server.',
  },
  workflow: {
    title: 'Workflow',
    lede:
      'Requirements, engineering checks, then a draft / issued / approved Master Basis of Design.',
  },
};

export function Standards() {
  const { section } = useParams();
  const store = useAppStore();
  const sync = useSiteSync();
  const actions = useStoreActions();
  const [form, setForm] = useState<ProjectStandards>(() =>
    structuredClone(store.standards),
  );
  const [catalogDraft, setCatalogDraft] = useState<CatalogItem[] | null>(null);
  const catalog = catalogDraft ?? store.catalog;
  const [toast, setToast] = useState<string | null>(null);

  if (!section || !isStandardsSectionId(section)) {
    return <Navigate to="/standards/network-plane-naming" replace />;
  }

  const copy = SECTION_COPY[section];

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (section === 'equipment-catalog') {
      try {
        const saved = await actions.saveCatalog(catalog);
        setCatalogDraft(saved.map((item) => ({ ...item })));
        setToast('Equipment catalog saved on the server');
      } catch (err) {
        setToast(err instanceof Error ? err.message : 'Could not save the catalog');
      }
      return;
    }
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
            <ul className="power-standards">
              {form.powerRacks.map((row, i) => (
                <li key={i} className="power-rack">
                  <div className="power-rack-fields">
                    {POWER_RACK_FIELDS.map((field) => {
                      const id = `power-${i}-${field.key}`;
                      return (
                        <div className="field" key={field.key}>
                          <label htmlFor={id}>{field.label}</label>
                          <input
                            id={id}
                            aria-label={field.aria(row, i)}
                            value={row[field.key]}
                            placeholder={field.placeholder}
                            onChange={(e) =>
                              updatePowerRack(i, {
                                [field.key]: e.target.value,
                              })
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-danger"
                    onClick={() => removePowerRack(i)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {section === 'equipment-catalog' && (
          <div className="panel">
            <div className="section-title" style={{ marginTop: 0 }}>
              <h2 style={{ margin: 0 }}>Catalog</h2>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  setCatalogDraft([...catalog, blankCatalogItem()])
                }
              >
                Add part
              </button>
            </div>
            <p className="panel-meta">
              Each row is a vendor-neutral part. The quantity basis says which
              site number fills the procurement package. Saving writes{' '}
              <span className="mono">equipment-catalog.json</span> next to the
              site BoDs, so a container recreate keeps it.
            </p>
            {!sync.ready && <p>Loading the catalog from the server…</p>}
            <ul className="power-standards">
              {catalog.map((row, index) => (
                <li key={row.id} className="power-rack">
                  <div className="power-rack-fields">
                    <div className="field">
                      <label htmlFor={`cat-role-${row.id}`}>Role</label>
                      <input
                        id={`cat-role-${row.id}`}
                        value={row.role}
                        onChange={(e) =>
                          setCatalogDraft(
                            catalog.map((item, i) =>
                              i === index ? { ...item, role: e.target.value } : item,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`cat-part-${row.id}`}>Part number</label>
                      <input
                        id={`cat-part-${row.id}`}
                        value={row.partNumber}
                        onChange={(e) =>
                          setCatalogDraft(
                            catalog.map((item, i) =>
                              i === index
                                ? { ...item, partNumber: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`cat-src-${row.id}`}>Quantity basis</label>
                      <select
                        id={`cat-src-${row.id}`}
                        value={row.quantitySource}
                        onChange={(e) =>
                          setCatalogDraft(
                            catalog.map((item, i) =>
                              i === index
                                ? {
                                    ...item,
                                    quantitySource: e.target
                                      .value as CatalogItem['quantitySource'],
                                  }
                                : item,
                            ),
                          )
                        }
                      >
                        {QUANTITY_SOURCES.map((source) => (
                          <option key={source.value} value={source.value}>
                            {source.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor={`cat-desc-${row.id}`}>Description</label>
                      <input
                        id={`cat-desc-${row.id}`}
                        value={row.description}
                        onChange={(e) =>
                          setCatalogDraft(
                            catalog.map((item, i) =>
                              i === index
                                ? { ...item, description: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-danger"
                    onClick={() =>
                      setCatalogDraft(catalog.filter((_, i) => i !== index))
                    }
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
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
              The Master Basis of Design is draft, then issued, then approved.
              Approval records a name and a time on the site. It does not add
              another account. A site with validation failures cannot be approved.
            </p>
          </div>
        )}

        <div className="actions">
          <button type="submit" className="btn btn-primary">
            {section === 'equipment-catalog' ? 'Save catalog' : 'Save standards'}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              if (section === 'equipment-catalog') {
                setCatalogDraft(null);
              } else {
                setForm(structuredClone(store.standards));
              }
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
