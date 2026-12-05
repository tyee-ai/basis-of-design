import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { blankSiteBod } from '../data/seed';
import { useAppStore, useSiteSync, useStoreActions } from '../hooks/useStore';
import { SwitchPlanFields } from '../components/SwitchPlanFields';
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
import { evaluateSite } from '../lib/engineering';
import { formatWhen } from '../lib/revision';
import { downloadSiteArtifact } from '../storage/siteBodApi';
import { downloadJson } from '../lib/siteBodImport';
import {
  REVISION_LABEL,
  type CduTopology,
  type CoolingMode,
  type GpuRail,
  type SiteBod,
} from '../types/models';

const RAILS: GpuRail[] = ['Rack Server / HGX', 'Rack Scale (NVL72)'];

function siteFields(
  site: SiteBod,
): Omit<SiteBod, 'id' | 'createdAt' | 'updatedAt'> {
  return {
    templateId: site.templateId,
    name: site.name,
    siteCode: site.siteCode,
    location: site.location,
    powerBudgetMw: site.powerBudgetMw,
    gpuFamily: site.gpuFamily,
    gpuRail: site.gpuRail,
    suCount: site.suCount,
    suBaselineOverride: site.suBaselineOverride,
    northSouth: { ...site.northSouth },
    eastWest: { ...site.eastWest },
    management: { ...site.management },
    cpu: { ...site.cpu },
    storage: { ...site.storage },
    coolingMode: site.coolingMode,
    coolant: site.coolant,
    cduTopology: site.cduTopology,
    status: site.status,
    approvedBy: site.approvedBy,
    approvedAt: site.approvedAt,
    issuedAt: site.issuedAt,
    sla: site.sla,
    validation: site.validation,
    notes: site.notes,
    artifactLink: site.artifactLink ?? '',
    artifactFileName: site.artifactFileName ?? '',
    artifactBody: site.artifactBody ?? '',
    artifactBinaryBase64: site.artifactBinaryBase64 ?? '',
    artifactMimeType: site.artifactMimeType ?? '',
  };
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
        ? siteFields(existing)
        : {
            ...blankSiteBod(defaultTemplate),
            coolant: store.standards.cooling.coolant,
            cduTopology: store.standards.cooling.cduTopology,
            coolingMode: store.standards.cooling.coolingMode,
          },
  );
  const [approver, setApprover] = useState(existing?.approvedBy ?? '');
  const [toast, setToast] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showArtifact, setShowArtifact] = useState(() =>
    hasSiteArtifact(existing ?? {}),
  );
  const hasBinaryDocx =
    Boolean(form.artifactBinaryBase64) &&
    (isDocxFileName(form.artifactFileName ?? '') ||
      form.artifactMimeType === DOCX_MIME);

  const draftSite = useMemo<SiteBod>(
    () => ({
      ...form,
      id: existing?.id ?? 'draft',
      createdAt: existing?.createdAt ?? '',
      updatedAt: existing?.updatedAt ?? '',
    }),
    [form, existing],
  );
  const evaluation = useMemo(
    () => evaluateSite(draftSite, store.standards, store.catalog),
    [draftSite, store.standards, store.catalog],
  );
  const suHint = evaluation.design.baseline;
  const failureCount = evaluation.failures.length;

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function persist(
    patch: Partial<Omit<SiteBod, 'id' | 'createdAt' | 'updatedAt'>> = {},
  ) {
    if (saving) return;
    const next = { ...form, ...patch };
    if (next.status === 'approved' && failureCount > 0) {
      setToast('This site cannot be approved while validation failures remain.');
      return;
    }
    if (next.status === 'approved' && !next.approvedBy.trim()) {
      setToast('Enter who approved this Basis of Design.');
      return;
    }
    setSaving(true);
    try {
      const saved = await actions.upsertSiteBod(
        existing ? { ...next, id: existing.id } : next,
      );
      setForm(siteFields(saved));
      setApprover(saved.approvedBy);
      setToast(
        saved.status === 'approved'
          ? `Approved by ${saved.approvedBy}`
          : 'Site BoD saved on the server',
      );
      if (!existing) navigate(`/sites/${saved.id}`, { replace: true });
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not save site BoD');
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void persist();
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
            Requirements, engineering checks, and the Master Basis of Design.
            Facility, network, deployment, and procurement packages open from
            the saved record.
          </p>
        </div>
        <div className="actions">
          <Link className="btn" to="/sites">
            All site BoDs
          </Link>
          {existing && (
            <>
              <Link className="btn" to={`/sites/${existing.id}/facility`}>
                Facility
              </Link>
              <Link className="btn" to={`/sites/${existing.id}/network`}>
                Network
              </Link>
              <Link className="btn" to={`/sites/${existing.id}/deployment`}>
                Deployment
              </Link>
              <Link className="btn" to={`/sites/${existing.id}/procurement`}>
                Procurement
              </Link>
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
          <h2>Requirements</h2>
          <p className="panel-meta">
            Structured intake for GPU count, platform, site, capacity, and SLA.
            Site, platform, and capacity reuse the fields already on this BoD.
            GPU count is calculated from the SU count and the canonical
            baseline. The brief is the one unstructured input.
          </p>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="siteCode">Site</label>
              <input
                id="siteCode"
                value={form.siteCode}
                onChange={(e) => set('siteCode', e.target.value)}
                placeholder="YVR1"
                required
              />
            </div>
            <div className="field span-2">
              <label htmlFor="location">Site location</label>
              <input
                id="location"
                value={form.location}
                onChange={(e) => set('location', e.target.value)}
                placeholder="City, region, country"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="gpuFamily">Platform — GPU family</label>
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
              <label htmlFor="rail">Platform — GPU rail</label>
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
              <label htmlFor="power">Capacity — power (MW)</label>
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
              <label htmlFor="storCap">Capacity — storage (PB)</label>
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
            <div className="field span-2">
              <label htmlFor="sla">SLA</label>
              <input
                id="sla"
                value={form.sla}
                onChange={(e) => set('sla', e.target.value)}
                placeholder="99.9% availability, RTO 4 hours"
              />
            </div>
            <div className="field span-3">
              <label htmlFor="gpuCount">GPU count</label>
              <div id="gpuCount" className="derived" aria-live="polite">
                <strong>
                  {evaluation.design.gpuCount == null
                    ? '—'
                    : evaluation.design.gpuCount.toLocaleString('en-US')}
                </strong>
                <span>{evaluation.design.basisNote}</span>
              </div>
            </div>
            <div className="field span-3">
              <label htmlFor="notes">Unstructured brief</label>
              <textarea
                id="notes"
                value={form.notes}
                onChange={(e) => set('notes', e.target.value)}
                placeholder="Customer brief, constraints in their words, anything that is not a field above."
              />
            </div>
          </div>
        </div>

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
            <div className="field span-2">
              <label htmlFor="name">Project / BoD name</label>
              <input
                id="name"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="YVR1 Hall A HGX B300"
                required
              />
            </div>
          </div>
        </div>

        <div className="panel">
          <h2>Scalable units</h2>
          <p className="panel-meta">
            SU count is the engineering input. GPU count above multiplies it by
            the canonical baseline. An override records that foundation
            departed from that table. It does not invent a new size.
          </p>
          <div className="grid-3">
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
              <label>Canonical SU baseline</label>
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
            North-South, East-West, and management. Leaf / spine / super spine
            counts, manufacturer, and model. The network package reads these
            inputs.
          </p>
          <SwitchPlanFields
            idPrefix="ns"
            title="North-South"
            value={form.northSouth}
            onChange={(northSouth) => set('northSouth', northSouth)}
          />
          <SwitchPlanFields
            idPrefix="ew"
            title="East-West"
            value={form.eastWest}
            onChange={(eastWest) => set('eastWest', eastWest)}
          />
          <SwitchPlanFields
            idPrefix="mgmt"
            title="Management"
            value={form.management}
            onChange={(management) => set('management', management)}
          />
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

        <div className="panel" id="engineering-checks">
          <h2>Engineering checks</h2>
          <p className="panel-meta">
            Design rules are the project standards, the canonical SU baselines,
            and the equipment catalog. Calculations use the numbers already on
            this site. A failure blocks approval.
          </p>
          <ul className="checks">
            {evaluation.checks.map((item) => (
              <li key={item.id} className={item.passed ? 'ok' : 'bad'}>
                <span className="check-mark">{item.passed ? 'Pass' : 'Fail'}</span>
                <span>
                  <strong>{item.rule}</strong>
                  <span className="check-detail">{item.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="panel" id="master-revision">
          <h2>Master Basis of Design</h2>
          <p className="panel-meta">
            Revision is draft, issued, or approved. Approval records who
            approved it and when. Approval stays closed while any check above
            fails.
          </p>
          <p>
            <span className={`badge revision-${form.status}`}>
              {REVISION_LABEL[form.status]}
            </span>
            {form.status === 'approved' && form.approvedBy ? (
              <span>
                {' '}
                Approved by {form.approvedBy}
                {form.approvedAt ? ` · ${formatWhen(form.approvedAt)}` : ''}
              </span>
            ) : form.issuedAt ? (
              <span> Issued {formatWhen(form.issuedAt)}</span>
            ) : null}
          </p>
          {failureCount > 0 && (
            <p className="check-detail">
              {failureCount} {failureCount === 1 ? 'check fails' : 'checks fail'}.
              Issue is allowed. Approval waits until every check passes.
            </p>
          )}
          <div className="grid-3">
            <div className="field span-2">
              <label htmlFor="approvedBy">Approved by</label>
              <input
                id="approvedBy"
                value={approver}
                onChange={(e) => setApprover(e.target.value)}
                placeholder="Name of the approver"
                disabled={form.status === 'approved'}
              />
            </div>
          </div>
          <div className="actions" style={{ marginTop: '0.85rem' }}>
            <button
              type="button"
              className="btn"
              disabled={saving || form.status === 'issued'}
              onClick={() =>
                void persist({
                  status: 'issued',
                  issuedAt: form.issuedAt || new Date().toISOString(),
                  approvedBy: '',
                  approvedAt: '',
                })
              }
            >
              Issue
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving || failureCount > 0 || !approver.trim() || form.status === 'approved'}
              onClick={() =>
                void persist({
                  status: 'approved',
                  approvedBy: approver.trim(),
                  approvedAt: new Date().toISOString(),
                  issuedAt: form.issuedAt || new Date().toISOString(),
                })
              }
            >
              Approve
            </button>
            <button
              type="button"
              className="btn"
              disabled={saving || form.status === 'draft'}
              onClick={() => {
                setApprover('');
                void persist({
                  status: 'draft',
                  approvedBy: '',
                  approvedAt: '',
                });
              }}
            >
              Return to draft
            </button>
          </div>
          <div className="actions" style={{ marginTop: '0.85rem' }}>
            {existing ? (
              <>
                <Link className="btn" to={`/sites/${existing.id}/facility`}>
                  Facility package
                </Link>
                <Link className="btn" to={`/sites/${existing.id}/network`}>
                  Network package
                </Link>
                <Link className="btn" to={`/sites/${existing.id}/deployment`}>
                  Deployment package
                </Link>
                <Link className="btn" to={`/sites/${existing.id}/procurement`}>
                  Procurement package
                </Link>
              </>
            ) : (
              <p className="panel-meta" style={{ margin: 0 }}>
                Save the site BoD to open the four packages.
              </p>
            )}
          </div>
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
