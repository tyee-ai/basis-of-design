import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { blankSiteBod } from '../data/seed';
import { useAppStore, useSiteSync, useStoreActions } from '../hooks/useStore';
import { Toast } from '../components/Toast';
import {
  CDU_TOPOLOGIES,
  COOLING_MODES,
  coolingModeLabel,
} from '../data/cooling';
import {
  DOCX_MIME,
  hasSiteArtifact,
  isDocxFileName,
} from '../lib/artifactBinary';
import { downloadSiteArtifact } from '../storage/siteBodApi';
import { downloadJson } from '../lib/siteBodImport';
import type {
  BodStatus,
  CduTopology,
  CoolingMode,
  GpuRail,
  SiteBod,
} from '../types/models';

const STATUSES: BodStatus[] = [
  'Draft',
  'Planning',
  'ARB pending',
  'ARB approved',
  'Issued for design',
  'Issued for construction',
];

const RAILS: GpuRail[] = ['Rack Server / HGX', 'Rack Scale (NVL72)'];

function lookupSuHint(
  standards: ReturnType<typeof useAppStore>['standards'],
  family: string,
  rail: GpuRail,
) {
  const match = standards.suBaselines.find(
    (b) =>
      b.rail === rail &&
      b.family.toLowerCase().includes(family.toLowerCase().split('/')[0].trim()),
  );
  if (!match) {
    return standards.suBaselines.find((b) =>
      b.family.toLowerCase().includes(family.toLowerCase()),
    );
  }
  return match;
}

export function SiteBodForm() {
  const sync = useSiteSync();
  if (!sync.ready) {
    return <div className="empty">Loading site BoDs…</div>;
  }
  if (sync.error) {
    return <div className="empty">{sync.error}</div>;
  }
  return <SiteBodEditor />;
}

function SiteBodEditor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const store = useAppStore();
  const actions = useStoreActions();
  const existing = id ? store.siteBods.find((s) => s.id === id) : undefined;
  const defaultTemplate =
    params.get('template') ||
    existing?.templateId ||
    store.templates[0]?.id ||
    '';

  const [form, setForm] = useState<Omit<SiteBod, 'id' | 'createdAt' | 'updatedAt'>>(
    () =>
      existing
        ? {
            templateId: existing.templateId,
            name: existing.name,
            siteCode: existing.siteCode,
            location: existing.location,
            powerBudgetMw: existing.powerBudgetMw,
            gpuFamily: existing.gpuFamily,
            gpuRail: existing.gpuRail,
            suCount: existing.suCount,
            suBaselineOverride: existing.suBaselineOverride,
            northSouth: { ...existing.northSouth },
            eastWest: { ...existing.eastWest },
            cpu: { ...existing.cpu },
            storage: { ...existing.storage },
            coolingMode: existing.coolingMode,
            coolant: existing.coolant,
            cduTopology: existing.cduTopology,
            status: existing.status,
            notes: existing.notes,
            artifactLink: existing.artifactLink ?? '',
            artifactFileName: existing.artifactFileName ?? '',
            artifactBody: existing.artifactBody ?? '',
            artifactBinaryBase64: existing.artifactBinaryBase64 ?? '',
            artifactMimeType: existing.artifactMimeType ?? '',
          }
        : {
            ...blankSiteBod(defaultTemplate),
            coolant: store.standards.cooling.coolant,
            cduTopology: store.standards.cooling.cduTopology,
            coolingMode: store.standards.cooling.coolingMode,
          },
  );
  const [toast, setToast] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showArtifact, setShowArtifact] = useState(() =>
    hasSiteArtifact(existing ?? {}),
  );
  const hasBinaryDocx =
    Boolean(form.artifactBinaryBase64) &&
    (isDocxFileName(form.artifactFileName ?? '') ||
      form.artifactMimeType === DOCX_MIME);

  const suHint = useMemo(
    () => lookupSuHint(store.standards, form.gpuFamily, form.gpuRail),
    [store.standards, form.gpuFamily, form.gpuRail],
  );

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const saved = await actions.upsertSiteBod(
        existing ? { ...form, id: existing.id } : form,
      );
      setToast('Site BoD saved on the server');
      navigate(`/sites/${saved.id}`, { replace: true });
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not save site BoD');
    } finally {
      setSaving(false);
    }
  }

  if (id && !existing) {
    return (
      <div>
        <h1>Site BoD not found</h1>
        <p>
          <Link to="/sites">Back to site BoDs</Link>
        </p>
      </div>
    );
  }

  if (!store.templates.length) {
    return (
      <div>
        <h1>No templates</h1>
        <p>
          Add a template first, then create a site BoD.{' '}
          <Link to="/templates">Go to templates</Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>{existing ? 'Edit site BoD' : 'Create site BoD'}</h1>
          <p className="lede">
            Project field model: location, power, GPU, SUs, North-South /
            East-West switch roles, CPU, storage — then roll into foundation +
            modules.
          </p>
        </div>
        <div className="actions">
          <Link className="btn" to="/sites">
            All site BoDs
          </Link>
          {existing && (
            <>
              <Link className="btn" to={`/rack-types?site=${existing.id}`}>
                Rack matrix
              </Link>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const json = actions.exportSiteBodJson(existing.id);
                  const safe = (existing.siteCode || existing.name || existing.id)
                    .replace(/[^\w.-]+/g, '_');
                  downloadJson(`${safe}-site-bod.json`, JSON.parse(json));
                  setToast('Exported site BoD JSON');
                }}
              >
                Export JSON
              </button>
            </>
          )}
        </div>
      </div>

      <form className="stack" onSubmit={onSubmit}>
        <div className="panel">
          <h2>Identity</h2>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="template">Template</label>
              <select
                id="template"
                value={form.templateId}
                onChange={(e) => set('templateId', e.target.value)}
                required
              >
                {store.templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="name">Project / BoD name</label>
              <input
                id="name"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="YVR1 Hall A HGX B300"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="siteCode">Site / cluster code</label>
              <input
                id="siteCode"
                value={form.siteCode}
                onChange={(e) => set('siteCode', e.target.value)}
                placeholder="YVR1"
                required
              />
            </div>
            <div className="field span-2">
              <label htmlFor="location">Location</label>
              <input
                id="location"
                value={form.location}
                onChange={(e) => set('location', e.target.value)}
                placeholder="City, region, country"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="status">Status</label>
              <select
                id="status"
                value={form.status}
                onChange={(e) => set('status', e.target.value as BodStatus)}
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                    {s.startsWith('ARB') ? ' (stub)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="panel">
          <h2>Power &amp; GPU / SU</h2>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="power">Power budget (MW)</label>
              <input
                id="power"
                type="number"
                min={0}
                step={0.1}
                value={form.powerBudgetMw}
                onChange={(e) =>
                  set('powerBudgetMw', Number(e.target.value) || 0)
                }
              />
            </div>
            <div className="field">
              <label htmlFor="gpuFamily">GPU family</label>
              <input
                id="gpuFamily"
                value={form.gpuFamily}
                onChange={(e) => set('gpuFamily', e.target.value)}
                list="gpu-families"
                required
              />
              <datalist id="gpu-families">
                {store.standards.suBaselines.map((b) => (
                  <option key={b.family} value={b.family.split('/')[0].trim()} />
                ))}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="rail">GPU rail</label>
              <select
                id="rail"
                value={form.gpuRail}
                onChange={(e) => set('gpuRail', e.target.value as GpuRail)}
              >
                {RAILS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="suCount">SU count</label>
              <input
                id="suCount"
                type="number"
                min={0}
                step={1}
                value={form.suCount}
                onChange={(e) => set('suCount', Number(e.target.value) || 0)}
              />
            </div>
            <div className="field span-2">
              <label>SU baseline (from standards)</label>
              <div
                style={{
                  padding: '0.55rem 0.65rem',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: '#fff',
                  fontSize: '0.9rem',
                }}
              >
                {suHint ? (
                  <>
                    {suHint.family} ·{' '}
                    {suHint.nodesPerSu != null
                      ? `${suHint.nodesPerSu} nodes`
                      : `${suHint.racksPerSu} racks`}{' '}
                    / {suHint.gpusPerSu} GPUs per SU
                  </>
                ) : (
                  <span style={{ color: 'var(--ink-muted)' }}>
                    No matching baseline — set an override or update standards
                  </span>
                )}
              </div>
            </div>
            <div className="field span-3">
              <label htmlFor="suOverride">SU baseline override (optional)</label>
              <input
                id="suOverride"
                value={form.suBaselineOverride ?? ''}
                onChange={(e) => set('suBaselineOverride', e.target.value)}
                placeholder="Only if foundation records an explicit override"
              />
            </div>
          </div>
        </div>

        <div className="panel">
          <h2>Network switches</h2>
          <p className="panel-meta">
            Planes: North-South · East-West — Leaf / Spine / Super Spine counts
            plus manufacturer and switch model per plane.
          </p>

          <h3 className="panel-subhead">North-South</h3>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="nsLeaf">Leaf count</label>
              <input
                id="nsLeaf"
                type="number"
                min={0}
                value={form.northSouth.leafCount}
                onChange={(e) =>
                  set('northSouth', {
                    ...form.northSouth,
                    leafCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="nsSpine">Spine count</label>
              <input
                id="nsSpine"
                type="number"
                min={0}
                value={form.northSouth.spineCount}
                onChange={(e) =>
                  set('northSouth', {
                    ...form.northSouth,
                    spineCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="nsSuperSpine">Super Spine count</label>
              <input
                id="nsSuperSpine"
                type="number"
                min={0}
                value={form.northSouth.superSpineCount}
                onChange={(e) =>
                  set('northSouth', {
                    ...form.northSouth,
                    superSpineCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="nsManufacturer">Manufacturer</label>
              <input
                id="nsManufacturer"
                value={form.northSouth.manufacturer}
                onChange={(e) =>
                  set('northSouth', {
                    ...form.northSouth,
                    manufacturer: e.target.value,
                  })
                }
                placeholder="OEM / vendor"
              />
            </div>
            <div className="field">
              <label htmlFor="nsModel">Switch model</label>
              <input
                id="nsModel"
                value={form.northSouth.model}
                onChange={(e) =>
                  set('northSouth', {
                    ...form.northSouth,
                    model: e.target.value,
                  })
                }
                placeholder="Model / SKU"
              />
            </div>
            <div className="field">
              <label htmlFor="nsType">Switch type</label>
              <input
                id="nsType"
                value={form.northSouth.type}
                onChange={(e) =>
                  set('northSouth', {
                    ...form.northSouth,
                    type: e.target.value,
                  })
                }
                placeholder="Leaf / border SKU class (vendor-neutral)"
              />
            </div>
            <div className="field span-3">
              <label htmlFor="nsNotes">Notes</label>
              <input
                id="nsNotes"
                value={form.northSouth.notes}
                onChange={(e) =>
                  set('northSouth', {
                    ...form.northSouth,
                    notes: e.target.value,
                  })
                }
              />
            </div>
          </div>

          <h3 className="panel-subhead">East-West</h3>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="ewLeaf">Leaf count</label>
              <input
                id="ewLeaf"
                type="number"
                min={0}
                value={form.eastWest.leafCount}
                onChange={(e) =>
                  set('eastWest', {
                    ...form.eastWest,
                    leafCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="ewSpine">Spine count</label>
              <input
                id="ewSpine"
                type="number"
                min={0}
                value={form.eastWest.spineCount}
                onChange={(e) =>
                  set('eastWest', {
                    ...form.eastWest,
                    spineCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="ewSuperSpine">Super Spine count</label>
              <input
                id="ewSuperSpine"
                type="number"
                min={0}
                value={form.eastWest.superSpineCount}
                onChange={(e) =>
                  set('eastWest', {
                    ...form.eastWest,
                    superSpineCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="ewManufacturer">Manufacturer</label>
              <input
                id="ewManufacturer"
                value={form.eastWest.manufacturer}
                onChange={(e) =>
                  set('eastWest', {
                    ...form.eastWest,
                    manufacturer: e.target.value,
                  })
                }
                placeholder="OEM / vendor"
              />
            </div>
            <div className="field">
              <label htmlFor="ewModel">Switch model</label>
              <input
                id="ewModel"
                value={form.eastWest.model}
                onChange={(e) =>
                  set('eastWest', {
                    ...form.eastWest,
                    model: e.target.value,
                  })
                }
                placeholder="Model / SKU"
              />
            </div>
            <div className="field">
              <label htmlFor="ewType">Switch type</label>
              <input
                id="ewType"
                value={form.eastWest.type}
                onChange={(e) =>
                  set('eastWest', {
                    ...form.eastWest,
                    type: e.target.value,
                  })
                }
                placeholder="IB or Ethernet/RoCEv2 leaf class"
              />
            </div>
            <div className="field span-3">
              <label htmlFor="ewNotes">Notes</label>
              <input
                id="ewNotes"
                value={form.eastWest.notes}
                onChange={(e) =>
                  set('eastWest', {
                    ...form.eastWest,
                    notes: e.target.value,
                  })
                }
              />
            </div>
          </div>
        </div>

        <div className="panel">
          <h2>CPU &amp; storage</h2>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="cpuNodes">CPU nodes</label>
              <input
                id="cpuNodes"
                type="number"
                min={0}
                value={form.cpu.nodeCount}
                onChange={(e) =>
                  set('cpu', {
                    ...form.cpu,
                    nodeCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="cpuRacks">CPU racks</label>
              <input
                id="cpuRacks"
                type="number"
                min={0}
                value={form.cpu.rackCount}
                onChange={(e) =>
                  set('cpu', {
                    ...form.cpu,
                    rackCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field span-3">
              <label htmlFor="cpuNotes">CPU notes</label>
              <input
                id="cpuNotes"
                value={form.cpu.notes}
                onChange={(e) =>
                  set('cpu', { ...form.cpu, notes: e.target.value })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="storNodes">Storage nodes</label>
              <input
                id="storNodes"
                type="number"
                min={0}
                value={form.storage.nodeCount}
                onChange={(e) =>
                  set('storage', {
                    ...form.storage,
                    nodeCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="storCap">Storage capacity (PB)</label>
              <input
                id="storCap"
                type="number"
                min={0}
                step={0.1}
                value={form.storage.capacityPb}
                onChange={(e) =>
                  set('storage', {
                    ...form.storage,
                    capacityPb: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="storRacks">Storage racks</label>
              <input
                id="storRacks"
                type="number"
                min={0}
                value={form.storage.rackCount}
                onChange={(e) =>
                  set('storage', {
                    ...form.storage,
                    rackCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field span-3">
              <label htmlFor="storNotes">Storage notes</label>
              <input
                id="storNotes"
                value={form.storage.notes}
                onChange={(e) =>
                  set('storage', {
                    ...form.storage,
                    notes: e.target.value,
                  })
                }
              />
            </div>
          </div>
        </div>

        <div className="panel">
          <h2>Cooling defaults (this site)</h2>
          <p className="panel-meta">
            Modes include RDHX (vendor: {store.standards.cooling.rdhxVendor}).
            CDU vendors —{' '}
            {store.standards.cooling.cduVendors
              .map((r) => `${r.topology}: ${r.vendors.join(' / ')}`)
              .join('; ') || 'see Standards'}
            .
          </p>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="cooling">Cooling mode</label>
              <select
                id="cooling"
                value={form.coolingMode}
                onChange={(e) =>
                  set('coolingMode', e.target.value as CoolingMode)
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
                value={form.coolant}
                onChange={(e) => set('coolant', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="cdu">CDU topology</label>
              <select
                id="cdu"
                value={form.cduTopology}
                onChange={(e) =>
                  set('cduTopology', e.target.value as CduTopology)
                }
              >
                {CDU_TOPOLOGIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="field span-3">
              <label htmlFor="notes">Notes</label>
              <textarea
                id="notes"
                value={form.notes}
                onChange={(e) => set('notes', e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="panel">
          <h2>Existing BoD artifact</h2>
          <p className="panel-meta">
            Optional link, Word (.docx kept as binary), or markdown/text for a
            BoD that already exists outside this form.{' '}
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '0.15rem 0.5rem', fontSize: '0.85rem' }}
              onClick={() => setShowArtifact((v) => !v)}
            >
              {showArtifact ? 'Hide' : 'Show'}
            </button>
          </p>
          {showArtifact && (
            <div className="grid-2">
              <div className="field">
                <label htmlFor="artifactLink">Link or LAN path</label>
                <input
                  id="artifactLink"
                  value={form.artifactLink ?? ''}
                  onChange={(e) => set('artifactLink', e.target.value)}
                  placeholder="\\\\files\\bod\\YVR1\\… or https://…"
                />
              </div>
              <div className="field">
                <label htmlFor="artifactFileName">Artifact file name</label>
                <input
                  id="artifactFileName"
                  value={form.artifactFileName ?? ''}
                  onChange={(e) => set('artifactFileName', e.target.value)}
                  placeholder="foundation-yvr1.docx"
                />
              </div>
              {hasBinaryDocx ? (
                <div className="field span-2">
                  <p className="panel-meta" style={{ marginBottom: '0.5rem' }}>
                    Original Word document stored on the server as .docx (
                    {Math.round(
                      ((form.artifactBinaryBase64?.length ?? 0) * 3) / 4 / 1024,
                    )}{' '}
                    KB) — not converted to Markdown or JSON.
                  </p>
                  <div className="actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        if (!existing) return;
                        void downloadSiteArtifact(
                          existing.id,
                          form.artifactFileName ||
                            `${form.siteCode || form.name || 'site'}.docx`,
                        ).catch((err) => {
                          setToast(
                            err instanceof Error
                              ? err.message
                              : 'Could not download the file',
                          );
                        });
                      }}
                    >
                      Download / open .docx
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          artifactBinaryBase64: '',
                          artifactMimeType: '',
                          artifactFileName: '',
                        }))
                      }
                    >
                      Remove Word artifact
                    </button>
                  </div>
                </div>
              ) : (
                <div className="field span-2">
                  <label htmlFor="artifactBody">
                    Artifact body (markdown / text)
                  </label>
                  <textarea
                    id="artifactBody"
                    className="mono-area"
                    rows={8}
                    value={form.artifactBody ?? ''}
                    onChange={(e) => set('artifactBody', e.target.value)}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving
              ? 'Saving…'
              : existing
                ? 'Save changes'
                : 'Create site BoD'}
          </button>
        </div>
      </form>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
