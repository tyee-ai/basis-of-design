import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { blankSiteBod } from '../data/seed';
import { useAppStore, useSiteSync, useStoreActions } from '../hooks/useStore';
import { FormPanel } from '../components/FormPanel';
import { RenameSite } from '../components/RenameSite';
import { SwitchPlanFields } from '../components/SwitchPlanFields';
import { TransceiverFields } from '../components/TransceiverFields';
import { Toast } from '../components/Toast';
import {
  GPU_FAMILIES,
  familyKind,
  kindFromRail,
  siteRailForFamily,
} from '../lib/gpuPlatform';
import {
  COOLING_MODES,
  DEFAULT_END_OF_ROW_CDU_VENDORS,
  DEFAULT_IN_RACK_CDU_VENDORS,
  DEFAULT_RDHX_VENDOR,
  SITE_CDU_TOPOLOGIES,
  coolingModeLabel,
  readSiteCoolingFields,
} from '../data/cooling';
import {
  DOCX_MIME,
  hasSiteArtifact,
  isDocxFileName,
} from '../lib/artifactBinary';
import { CHECK_STATUS_LABEL, evaluateSite } from '../lib/engineering';
import { HTTP_URL_PATTERN } from '../lib/httpUrl';
import { cloneSubnetVlanPlan, emptyBackendSubnetLine, emptySubnetLine } from '../lib/subnetVlans';
import { cloneTransceivers, migrateTransceivers } from '../lib/transceivers';
import { formatWhen } from '../lib/revision';
import { downloadSiteArtifact } from '../storage/siteBodApi';
import { SaveToDrive } from '../components/SaveToDrive';
import { downloadBodDocument } from '../lib/bodDocx';
import { downloadJson } from '../lib/siteBodImport';
import {
  BACKEND_SUBNET_ROLES,
  EDGE_SCOPES,
  NETRIS_DEPLOYMENTS,
  OEM_ODM_OPTIONS,
  PROJECT_TYPES,
  TARGET_USES,
  REVISION_LABEL,
  SUBNET_VLAN_GROUPS,
  type BackendSubnetRole,
  type CduTopology,
  type CoolingCapability,
  type CoolingMode,
  type FeedSide,
  type EdgeScope,
  type NetrisDeployment,
  type OemOdm,
  type ProjectType,
  type TargetUse,
  type RackCooling,
  type RackQuantity,
  type RackStandard,
  type SiteBod,
  type SubnetVlanGroupKey,
  type SubnetVlanLine,
} from '../types/models';

const COOLING_CAPABILITIES: CoolingCapability[] = ['liquid', 'liquid/air', 'air'];

const RACK_LINES = [
  ['gpu', 'GPU racks'],
  ['cpu', 'CPU racks'],
  ['storage', 'Storage racks'],
  ['edge', 'Edge racks'],
  ['demarc', 'Demarc racks'],
  ['eastWestNetwork', 'East-West network'],
  ['northSouthNetwork', 'North-South network'],
  ['expansion', 'Expansion'],
] as const;

const RACK_STANDARDS: RackStandard[] = ['19" rack', 'OCP v3 rack'];

function formatRackQuantity(value: RackQuantity): string {
  return value === 'N/A' ? 'N/A' : String(value);
}

/** A whole number, including 0, or N/A. Incomplete text is left uncommitted. */
function parseRackQuantity(raw: string): RackQuantity | null {
  const text = raw.trim();
  if (text.toLowerCase() === 'n/a') return 'N/A';
  if (/^\d+$/.test(text)) return Number(text);
  return null;
}

function RackQuantityInput({
  id,
  value,
  onChange,
}: {
  id: string;
  value: RackQuantity;
  onChange: (next: RackQuantity) => void;
}) {
  const [text, setText] = useState(() => formatRackQuantity(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(formatRackQuantity(value));
  }, [focused, value]);

  return (
    <input
      id={id}
      value={text}
      inputMode="text"
      autoComplete="off"
      placeholder="0 or N/A"
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        const parsed = parseRackQuantity(text);
        if (parsed == null) {
          setText(formatRackQuantity(value));
          return;
        }
        setText(formatRackQuantity(parsed));
        if (parsed !== value) onChange(parsed);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const parsed = parseRackQuantity(raw);
        if (parsed != null) onChange(parsed);
      }}
    />
  );
}
const RACK_COOLINGS: RackCooling[] = ['liquid', 'hybrid', 'air'];

function temperatureValue(value: number | null): string {
  return value == null ? '' : String(value);
}

function parseTemperature(raw: string): number | null {
  if (raw.trim() === '') return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function FeedField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: FeedSide;
  onChange: (next: FeedSide) => void;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        required
        onChange={(e) => onChange(e.target.value as FeedSide)}
      >
        {value === '' && <option value="">Select</option>}
        <option value="top">Top</option>
        <option value="bottom">Bottom</option>
      </select>
    </div>
  );
}

function siteFields(
  site: SiteBod,
): Omit<SiteBod, 'id' | 'createdAt' | 'updatedAt'> {
  return {
    templateId: site.templateId,
    name: site.name,
    preparedBy: site.preparedBy,
    projectType: site.projectType,
    projectDetail: site.projectDetail,
    targetUse: site.targetUse,
    rackElevation: site.rackElevation,
    rackLayout: site.rackLayout,
    p2pMatrix: site.p2pMatrix,
    siteCode: site.siteCode,
    location: site.location,
    powerBudgetMw: site.powerBudgetMw,
    coolingCapability: site.coolingCapability,
    gpuFamily: site.gpuFamily,
    oemOdm: site.oemOdm,
    gpuRail: site.gpuRail,
    hgxNodeCount: site.hgxNodeCount,
    nvl72RackCount: site.nvl72RackCount,
    gpuCount: site.gpuCount,
    gpuCountKept: site.gpuCountKept,
    eastWestFabric: site.eastWestFabric,
    racks: {
      gpu: { ...site.racks.gpu },
      cpu: { ...site.racks.cpu },
      storage: { ...site.racks.storage },
      edge: { ...site.racks.edge },
      demarc: { ...site.racks.demarc },
      eastWestNetwork: { ...site.racks.eastWestNetwork },
      northSouthNetwork: { ...site.racks.northSouthNetwork },
      expansion: { ...site.racks.expansion },
      cooling: site.racks.cooling,
    },
    suCount: site.suCount,
    suBaselineOverride: site.suBaselineOverride,
    northSouth: { ...site.northSouth },
    eastWest: { ...site.eastWest },
    management: { ...site.management },
    transceivers: cloneTransceivers(migrateTransceivers(site.transceivers)),
    subnetVlans: cloneSubnetVlanPlan(site.subnetVlans),
    cpu: { ...site.cpu },
    storage: { ...site.storage },
    edgeNetwork: { ...site.edgeNetwork },
    netris: { ...site.netris },
    coolingMode: site.coolingMode,
    coolant: site.coolant,
    cduTopology: site.cduTopology,
    ...readSiteCoolingFields(site),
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
  const location = useLocation();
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
            coolingMode: store.standards.cooling.coolingMode,
            inRackCduVendors: DEFAULT_IN_RACK_CDU_VENDORS,
            endOfRowCduVendors: DEFAULT_END_OF_ROW_CDU_VENDORS,
            rdhxVendor: DEFAULT_RDHX_VENDOR,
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

  useEffect(() => {
    const state = location.state as { showCheckErrors?: boolean } | null;
    if (!state?.showCheckErrors) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById('engineering-checks')?.scrollIntoView({ block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.state]);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function updateSubnetLine(
    group: SubnetVlanGroupKey,
    index: number,
    patch: Partial<SubnetVlanLine>,
  ) {
    setForm((current) => ({
      ...current,
      subnetVlans: {
        ...current.subnetVlans,
        [group]: current.subnetVlans[group].map((line, i) =>
          i === index ? { ...line, ...patch } : line,
        ),
      },
    }));
  }

  function addSubnetLine(group: SubnetVlanGroupKey) {
    setForm((current) => ({
      ...current,
      subnetVlans: {
        ...current.subnetVlans,
        [group]: [
          ...current.subnetVlans[group],
          group === 'backend' ? emptyBackendSubnetLine() : emptySubnetLine(),
        ],
      },
    }));
  }

  function removeSubnetLine(group: SubnetVlanGroupKey, index: number) {
    setForm((current) => {
      const lines = current.subnetVlans[group].filter((_, i) => i !== index);
      return {
        ...current,
        subnetVlans: {
          ...current.subnetVlans,
          [group]:
            lines.length > 0
              ? lines
              : [group === 'backend' ? emptyBackendSubnetLine() : emptySubnetLine()],
        },
      };
    });
  }

  const platformKind = familyKind(form.gpuFamily) ?? kindFromRail(form.gpuRail);
  const rackScale = platformKind === 'rack';
  const familyChoices = [...GPU_FAMILIES] as string[];
  if (form.gpuFamily && !familyChoices.includes(form.gpuFamily)) {
    familyChoices.push(form.gpuFamily);
  }

  function setFamily(gpuFamily: string) {
    const rail = siteRailForFamily(gpuFamily);
    setForm((f) => ({
      ...f,
      gpuFamily,
      gpuRail: rail ?? f.gpuRail,
    }));
  }

  function setGpuUnits(key: 'hgxNodeCount' | 'nvl72RackCount', raw: string) {
    const parsed = raw.trim() === '' ? null : Number(raw);
    setForm((f) => ({
      ...f,
      [key]: parsed == null || !Number.isFinite(parsed) ? null : Math.trunc(parsed),
      gpuCountKept: false,
    }));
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
      if (!existing) {
        navigate(`/sites/${saved.id}`, {
          replace: true,
          // Highlights follow the saved checks. A successful create does not clear them.
          state: failureCount > 0 ? { showCheckErrors: true } : null,
        });
      }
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
            Site information, engineering checks, and the Master Basis of Design.
            Facility, network, deployment, and procurement packages, the
            distribution report, and the Word BoD open from the saved record.
          </p>
        </div>
        <div className="actions">
          <Link className="btn" to="/sites">
            All site BoDs
          </Link>
          {existing && (
            <>
              <RenameSite
                id={existing.id}
                name={existing.name}
                onRenamed={(saved) => {
                  setForm(siteFields(saved));
                  setToast(`Renamed to “${saved.name}”`);
                }}
              />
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
              <Link className="btn" to={`/sites/${existing.id}/distribution`}>
                Distribution report
              </Link>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const rack = store.rackMatrices.find((row) => row.siteBodId === existing.id);
                  void downloadBodDocument(existing, rack).catch((err) => {
                    setToast(err instanceof Error ? err.message : 'Could not build the BoD document');
                  });
                }}
              >
                BoD document
              </button>
              <SaveToDrive
                site={existing}
                rack={store.rackMatrices.find((row) => row.siteBodId === existing.id)}
                standards={store.standards}
                catalog={store.catalog}
                templateName={store.templates.find((row) => row.id === existing.templateId)?.name}
              />
              <Link className="btn" to={`/rack-types?site=${existing.id}`}>
                Rack matrix
              </Link>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const json = actions.exportSiteBodJson(existing.id);
                  const safe = (existing.name || existing.siteCode || existing.id)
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

      <form key={location.key} className="stack" noValidate onSubmit={onSubmit}>
        <FormPanel id="panel-site-information" title="Site Information">
          <p className="panel-meta">
            Site code, location, capacity, and SLA.
          </p>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="siteCode">Site Code</label>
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
            <div className="field span-2">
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
              <label htmlFor="coolingCapability">Cooling capability</label>
              <select
                id="coolingCapability"
                value={form.coolingCapability}
                onChange={(e) =>
                  set('coolingCapability', e.target.value as CoolingCapability)
                }
              >
                {form.coolingCapability === '' && <option value="">Select</option>}
                {COOLING_CAPABILITIES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            <div className="field span-3">
              <label htmlFor="sla">SLA</label>
              <input
                id="sla"
                value={form.sla}
                onChange={(e) => set('sla', e.target.value)}
                placeholder="99.9% availability, RTO 4 hours"
              />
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
        </FormPanel>

        <FormPanel id="panel-identity" title="Site Project Name">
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
            <div className="field span-2">
              <label htmlFor="preparedBy">Prepared by</label>
              <input
                id="preparedBy"
                value={form.preparedBy}
                onChange={(e) => set('preparedBy', e.target.value)}
                placeholder="Name of the preparer"
                required
              />
            </div>
          </div>
        </FormPanel>

        <FormPanel id="panel-project-scope" title="Project Scope">
          <div className="grid-3">
            <div className="field">
              <label htmlFor="projectType">Type of project</label>
              <select
                id="projectType"
                value={form.projectType}
                onChange={(e) => set('projectType', e.target.value as ProjectType)}
                required
              >
                {form.projectType === '' && <option value="">Select</option>}
                {PROJECT_TYPES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            <section className="field span-3">
              <label htmlFor="projectDetail">Project detail</label>
              <textarea
                id="projectDetail"
                value={form.projectDetail}
                onChange={(e) => set('projectDetail', e.target.value)}
                required
              />
            </section>
            <div className="field">
              <label htmlFor="targetUse">Target use</label>
              <select
                id="targetUse"
                value={form.targetUse}
                onChange={(e) => set('targetUse', e.target.value as TargetUse)}
                required
              >
                {form.targetUse === '' && <option value="">Select</option>}
                {TARGET_USES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </FormPanel>

        <FormPanel id="panel-project-documentation" title="Project documentation">
          <div className="grid-3">
            <div className="field">
              <label htmlFor="rackElevation">Rack Elevation</label>
              <input
                id="rackElevation"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://"
                value={form.rackElevation}
                onChange={(e) => set('rackElevation', e.target.value.trim())}
                required
                pattern={HTTP_URL_PATTERN}
                title="Enter an http or https URL"
              />
            </div>
            <div className="field">
              <label htmlFor="rackLayout">Rack Layout</label>
              <input
                id="rackLayout"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://"
                value={form.rackLayout}
                onChange={(e) => set('rackLayout', e.target.value.trim())}
                required
                pattern={HTTP_URL_PATTERN}
                title="Enter an http or https URL"
              />
            </div>
            <div className="field">
              <label htmlFor="p2pMatrix">P2P Matrix</label>
              <input
                id="p2pMatrix"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://"
                value={form.p2pMatrix}
                onChange={(e) => set('p2pMatrix', e.target.value.trim())}
                required
                pattern={HTTP_URL_PATTERN}
                title="Enter an http or https URL"
              />
            </div>
          </div>
        </FormPanel>

        <FormPanel id="panel-gpu-family" title="GPU Family">
          <p className="panel-meta">
            The GPU rail follows the family. SU count stays the scalable-unit
            input. Baselines stay 32 nodes / 256 GPUs, 72 nodes / 576 GPUs, 16
            racks / 1152 GPUs, and 14 racks / 1008 GPUs. GPU count is HGX nodes
            × 8 or NVL72 racks × 72. An override records a foundation
            departure. It does not invent a new size.
          </p>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="gpuFamily">Platform — GPU family</label>
              <select
                id="gpuFamily"
                value={form.gpuFamily}
                onChange={(e) => setFamily(e.target.value)}
                required
              >
                {familyChoices.map((family) => (
                  <option key={family} value={family}>
                    {family}
                  </option>
                ))}
              </select>
            </div>
            <div className="field span-2">
              <div className="field-label" id="rail-label">
                Platform — GPU rail
              </div>
              <div id="rail" className="derived" aria-labelledby="rail-label">
                <strong>{form.gpuRail}</strong>
                <span>Set by the GPU family.</span>
              </div>
            </div>
            <div className="field span-3" style={{ maxWidth: '16rem' }}>
              <label htmlFor="oemOdm">OEM/ODM</label>
              <select
                id="oemOdm"
                value={form.oemOdm}
                onChange={(e) => set('oemOdm', e.target.value as OemOdm)}
                required
              >
                {form.oemOdm === '' && <option value="">Select</option>}
                {OEM_ODM_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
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
              <label htmlFor="suOverride">SU baseline override</label>
              <input
                id="suOverride"
                value={form.suBaselineOverride ?? ''}
                onChange={(e) => set('suBaselineOverride', e.target.value)}
                placeholder="Only if foundation records an explicit override"
              />
            </div>
            {rackScale ? (
              <div className="field">
                <label htmlFor="nvl72RackCount">NVL72 rack count</label>
                <input
                  id="nvl72RackCount"
                  type="number"
                  min={0}
                  step={1}
                  value={form.nvl72RackCount ?? ''}
                  onChange={(e) => setGpuUnits('nvl72RackCount', e.target.value)}
                />
                <p className="field-hint">GPU count = racks × 72</p>
              </div>
            ) : (
              <div className="field">
                <label htmlFor="hgxNodeCount">HGX node count</label>
                <input
                  id="hgxNodeCount"
                  type="number"
                  min={0}
                  step={1}
                  value={form.hgxNodeCount ?? ''}
                  onChange={(e) => setGpuUnits('hgxNodeCount', e.target.value)}
                />
                <p className="field-hint">GPU count = nodes × 8</p>
              </div>
            )}
            <div className="field span-2">
              <div className="field-label" id="gpu-count-label">
                GPU count
              </div>
              <div
                id="gpuCount"
                className="derived"
                aria-live="polite"
                aria-labelledby="gpu-count-label"
              >
                <strong>
                  {evaluation.design.gpuCount == null
                    ? '—'
                    : evaluation.design.gpuCount.toLocaleString('en-US')}
                </strong>
                <span>{evaluation.design.basisNote}</span>
              </div>
            </div>
          </div>
        </FormPanel>

        <FormPanel id="panel-network" title="Network switches">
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
            fabric={form.eastWestFabric}
            onFabricChange={(eastWestFabric) => set('eastWestFabric', eastWestFabric)}
          />
          <SwitchPlanFields
            idPrefix="mgmt"
            title="Management"
            value={form.management}
            onChange={(management) => set('management', management)}
          />
        </FormPanel>

        <FormPanel id="panel-transceivers" title="Transceivers">
          <p className="panel-meta">
            Quantities for each hop. Optic type is MMF or SMF, with no default.
            Check N/A on North-South, East-West, or both. A checked plane does
            not need quantities or an optic type. Management network stays a
            quantity and has no optic type.
          </p>
          <TransceiverFields
            value={form.transceivers}
            onChange={(transceivers) => set('transceivers', transceivers)}
          />
        </FormPanel>

        <FormPanel id="panel-ip-subnet-vlan" title="IP Subnet and VLAN">
          <p className="panel-meta">
            Check N/A on a line when that subnet does not apply. The other
            fields on that line, including Backend device, stay hidden and are
            not required. Unchecking shows them again.
          </p>
          {SUBNET_VLAN_GROUPS.map((group) => (
            <section key={group.key} className="subnet-group">
              <h3 className="panel-subhead">{group.label}</h3>
              {form.subnetVlans[group.key].map((line, index) => (
                <div
                  className={
                    group.key === 'backend' && !line.notApplicable
                      ? 'subnet-line has-device'
                      : 'subnet-line'
                  }
                  key={`${group.key}-${index}`}
                >
                  <div className="field optional">
                    <label className="choice" htmlFor={`subnet-na-${group.key}-${index}`}>
                      <input
                        id={`subnet-na-${group.key}-${index}`}
                        type="checkbox"
                        checked={line.notApplicable}
                        onChange={(e) =>
                          updateSubnetLine(group.key, index, {
                            notApplicable: e.target.checked,
                          })
                        }
                      />
                      N/A
                    </label>
                  </div>
                  {!line.notApplicable && (
                    <>
                  <div className="field">
                    <label htmlFor={`subnet-${group.key}-${index}`}>IP subnet</label>
                    <input
                      id={`subnet-${group.key}-${index}`}
                      value={line.subnet}
                      onChange={(e) =>
                        updateSubnetLine(group.key, index, { subnet: e.target.value })
                      }
                      placeholder="10.0.0.0/24"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`vlan-${group.key}-${index}`}>VLAN</label>
                    <input
                      id={`vlan-${group.key}-${index}`}
                      value={line.vlan}
                      onChange={(e) =>
                        updateSubnetLine(group.key, index, { vlan: e.target.value })
                      }
                      placeholder="100"
                    />
                  </div>
                  {group.key === 'backend' && (
                    <div className="field">
                      <label htmlFor={`device-${group.key}-${index}`}>Device</label>
                      <select
                        id={`device-${group.key}-${index}`}
                        required
                        value={line.role ?? ''}
                        onChange={(e) =>
                          updateSubnetLine(group.key, index, {
                            role: e.target.value as BackendSubnetRole,
                          })
                        }
                      >
                        {(line.role ?? '') === '' && <option value="">Select</option>}
                        {BACKEND_SUBNET_ROLES.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                    </>
                  )}
                  {form.subnetVlans[group.key].length > 1 ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      aria-label={`Remove ${group.label} line ${index + 1}`}
                      onClick={() => removeSubnetLine(group.key, index)}
                    >
                      Remove
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              ))}
              <button
                type="button"
                className="btn subnet-add"
                aria-label={`Add ${group.label} line`}
                onClick={() => addSubnetLine(group.key)}
              >
                Add line
              </button>
            </section>
          ))}
        </FormPanel>

        <FormPanel id="panel-cpu-storage" title="CPU & storage">
          <p className="panel-meta">
            Check N/A for CPU nodes, storage nodes, or both. A checked group
            hides the rest of that group. Unchecking shows the fields again.
          </p>
          <h3 className="panel-subhead">CPU nodes</h3>
          <div className="field optional">
            <label className="choice" htmlFor="cpuNa">
              <input
                id="cpuNa"
                type="checkbox"
                checked={form.cpu.notApplicable}
                onChange={(e) =>
                  set('cpu', { ...form.cpu, notApplicable: e.target.checked })
                }
              />
              N/A
            </label>
          </div>
          {!form.cpu.notApplicable && (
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
            <div className="field">
              <label htmlFor="cpuVendor">CPU vendor</label>
              <input
                id="cpuVendor"
                value={form.cpu.vendor}
                onChange={(e) =>
                  set('cpu', { ...form.cpu, vendor: e.target.value })
                }
                placeholder="OEM / vendor"
              />
            </div>
            <div className="field span-3">
              <label htmlFor="cpuStandardVersion">CPU current standard version</label>
              <input
                id="cpuStandardVersion"
                value={form.cpu.currentStandardVersion}
                onChange={(e) =>
                  set('cpu', {
                    ...form.cpu,
                    currentStandardVersion: e.target.value,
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
          </div>
          )}
          <h3 className="panel-subhead">Storage nodes</h3>
          <div className="field optional">
            <label className="choice" htmlFor="storageNa">
              <input
                id="storageNa"
                type="checkbox"
                checked={form.storage.notApplicable}
                onChange={(e) =>
                  set('storage', {
                    ...form.storage,
                    notApplicable: e.target.checked,
                  })
                }
              />
              N/A
            </label>
          </div>
          {!form.storage.notApplicable && (
          <div className="grid-3">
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
            <div className="field">
              <label htmlFor="storCap">Total storage (PB)</label>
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
              <label htmlFor="storVendor">Storage vendor</label>
              <input
                id="storVendor"
                value={form.storage.vendor}
                onChange={(e) =>
                  set('storage', { ...form.storage, vendor: e.target.value })
                }
                placeholder="OEM / vendor"
              />
            </div>
            <div className="field span-2">
              <label htmlFor="storStandardVersion">
                Storage current standard version
              </label>
              <input
                id="storStandardVersion"
                value={form.storage.currentStandardVersion}
                onChange={(e) =>
                  set('storage', {
                    ...form.storage,
                    currentStandardVersion: e.target.value,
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
          )}
        </FormPanel>

        <FormPanel id="panel-edge-network" title="Edge Network">
          <p className="panel-meta">
            Edge tier, separate from Front-end (North-South), East-West, and
            Management. Choose Not in scope when the site has no edge.
          </p>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="edgeScope">Scope</label>
              <select
                id="edgeScope"
                value={form.edgeNetwork.scope}
                onChange={(e) =>
                  set('edgeNetwork', {
                    ...form.edgeNetwork,
                    scope: e.target.value as EdgeScope,
                  })
                }
              >
                {form.edgeNetwork.scope === '' && <option value="">Select</option>}
                {EDGE_SCOPES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="edgeRole">Edge role</label>
              <input
                id="edgeRole"
                value={form.edgeNetwork.role}
                onChange={(e) =>
                  set('edgeNetwork', { ...form.edgeNetwork, role: e.target.value })
                }
                placeholder="Internet edge, WAN, security edge"
              />
            </div>
            <div className="field">
              <label htmlFor="edgeTechnology">Technology</label>
              <input
                id="edgeTechnology"
                value={form.edgeNetwork.technology}
                onChange={(e) =>
                  set('edgeNetwork', {
                    ...form.edgeNetwork,
                    technology: e.target.value,
                  })
                }
                placeholder="Ethernet 100 GbE"
              />
            </div>
            <div className="field">
              <label htmlFor="edgeTopology">Topology</label>
              <input
                id="edgeTopology"
                value={form.edgeNetwork.topology}
                onChange={(e) =>
                  set('edgeNetwork', {
                    ...form.edgeNetwork,
                    topology: e.target.value,
                  })
                }
                placeholder="Border pair"
              />
            </div>
            <div className="field">
              <label htmlFor="edgeRackCount">Rack count</label>
              <input
                id="edgeRackCount"
                type="number"
                min={0}
                step={1}
                value={form.edgeNetwork.rackCount}
                onChange={(e) =>
                  set('edgeNetwork', {
                    ...form.edgeNetwork,
                    rackCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field span-3">
              <label htmlFor="edgeNotes">Notes</label>
              <input
                id="edgeNotes"
                value={form.edgeNetwork.notes}
                onChange={(e) =>
                  set('edgeNetwork', { ...form.edgeNetwork, notes: e.target.value })
                }
              />
            </div>
          </div>
        </FormPanel>

        <FormPanel id="panel-netris" title="Netris">
          <p className="panel-meta">
            Netris control plane for this site. Distinct from the Management
            plane (BMC and device out-of-band).
          </p>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="netrisScope">Scope</label>
              <select
                id="netrisScope"
                value={form.netris.scope}
                onChange={(e) =>
                  set('netris', {
                    ...form.netris,
                    scope: e.target.value as EdgeScope,
                  })
                }
              >
                {form.netris.scope === '' && <option value="">Select</option>}
                {EDGE_SCOPES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="netrisVersion">Version</label>
              <input
                id="netrisVersion"
                value={form.netris.version}
                onChange={(e) =>
                  set('netris', { ...form.netris, version: e.target.value })
                }
                placeholder="Netris version on this site"
              />
            </div>
            <div className="field">
              <label htmlFor="netrisDeployment">Deployment</label>
              <select
                id="netrisDeployment"
                value={form.netris.deployment}
                onChange={(e) =>
                  set('netris', {
                    ...form.netris,
                    deployment: e.target.value as NetrisDeployment,
                  })
                }
              >
                {form.netris.deployment === '' && <option value="">Select</option>}
                {NETRIS_DEPLOYMENTS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="netrisControllers">Controller count</label>
              <input
                id="netrisControllers"
                type="number"
                min={0}
                step={1}
                value={form.netris.controllerCount}
                onChange={(e) =>
                  set('netris', {
                    ...form.netris,
                    controllerCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="netrisSoftgates">Softgate count</label>
              <input
                id="netrisSoftgates"
                type="number"
                min={0}
                step={1}
                required
                value={form.netris.softgateCount ?? ''}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  const parsed = raw === '' ? null : Number(raw);
                  set('netris', {
                    ...form.netris,
                    softgateCount: parsed != null && Number.isFinite(parsed) ? parsed : null,
                  });
                }}
              />
            </div>
            <div className="field span-2">
              <label htmlFor="netrisPlacement">Placement</label>
              <input
                id="netrisPlacement"
                value={form.netris.placement}
                onChange={(e) =>
                  set('netris', { ...form.netris, placement: e.target.value })
                }
                placeholder="Controller rack or host"
              />
            </div>
            <div className="field span-3">
              <label htmlFor="netrisNotes">Notes</label>
              <input
                id="netrisNotes"
                value={form.netris.notes}
                onChange={(e) =>
                  set('netris', { ...form.netris, notes: e.target.value })
                }
              />
            </div>
          </div>
        </FormPanel>

        <FormPanel id="panel-racks" title="Racks">
          <p className="panel-meta">
            Check N/A when that rack type does not apply. Quantity, rack type,
            and cooling stay hidden and are not required while N/A is checked.
            Otherwise quantity is a whole number, including 0, or N/A, and each
            line has a rack standard and a cooling of liquid, liquid/air, or
            air. The cooling under the lines stays liquid, hybrid, or air.
          </p>
          <div className="rack-line rack-head" aria-hidden="true">
            <span />
            <span>N/A</span>
            <span>Quantity</span>
            <span>Rack type</span>
            <span>Cooling</span>
          </div>
          {RACK_LINES.map(([key, label]) => {
            const line = form.racks[key];
            const skipped = line.notApplicable;
            return (
            <div className={skipped ? 'rack-line is-na' : 'rack-line'} key={key}>
              <label htmlFor={skipped ? `rack-${key}-na` : `rack-${key}-qty`}>{label}</label>
              <div className="rack-control">
                <span className="rack-caption">N/A</span>
                <label className="choice" htmlFor={`rack-${key}-na`}>
                  <input
                    id={`rack-${key}-na`}
                    type="checkbox"
                    checked={skipped}
                    onChange={(e) =>
                      set('racks', {
                        ...form.racks,
                        [key]: { ...line, notApplicable: e.target.checked },
                      })
                    }
                  />
                  N/A
                </label>
              </div>
              <div className="rack-control" hidden={skipped}>
                <span className="rack-caption">Quantity</span>
                <RackQuantityInput
                  id={`rack-${key}-qty`}
                  value={line.quantity}
                  onChange={(quantity) =>
                    set('racks', {
                      ...form.racks,
                      [key]: { ...form.racks[key], quantity },
                    })
                  }
                />
              </div>
              <div className="rack-control" hidden={skipped}>
                <span className="rack-caption">Rack type</span>
                <select
                  id={`rack-${key}-standard`}
                  aria-label={`${label} rack type`}
                  value={line.standard}
                  onChange={(e) =>
                    set('racks', {
                      ...form.racks,
                      [key]: {
                        ...form.racks[key],
                        standard: e.target.value as RackStandard,
                      },
                    })
                  }
                >
                  {line.standard === '' && <option value="">Select</option>}
                  {RACK_STANDARDS.map((standard) => (
                    <option key={standard} value={standard}>
                      {standard}
                    </option>
                  ))}
                </select>
              </div>
              <div className="rack-control" hidden={skipped}>
                <span className="rack-caption">Cooling</span>
                <select
                  id={`rack-${key}-cooling`}
                  aria-label={`${label} cooling`}
                  value={line.cooling}
                  onChange={(e) =>
                    set('racks', {
                      ...form.racks,
                      [key]: {
                        ...form.racks[key],
                        cooling: e.target.value as CoolingCapability,
                      },
                    })
                  }
                >
                  {line.cooling === '' && <option value="">Select</option>}
                  {COOLING_CAPABILITIES.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            );
          })}
          <div className="field" style={{ maxWidth: '16rem' }}>
            <label htmlFor="rackCooling">Cooling</label>
            <select
              id="rackCooling"
              value={form.racks.cooling}
              onChange={(e) =>
                set('racks', {
                  ...form.racks,
                  cooling: e.target.value as RackCooling,
                })
              }
            >
              {form.racks.cooling === '' && <option value="">Select</option>}
              {RACK_COOLINGS.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </select>
          </div>
        </FormPanel>

        <FormPanel id="panel-cooling" title="Cooling - Site Implementation">
          <h3 className="panel-subhead">
            {form.coolingMode === 'air' ? 'Cooling mode' : 'Coolant & CDU'}
          </h3>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="cooling">Default cooling mode</label>
              <select
                id="cooling"
                value={form.coolingMode}
                required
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
            {form.coolingMode !== 'air' && (
            <>
            <div className="field">
              <label htmlFor="coolant">Coolant</label>
              <input
                id="coolant"
                value={form.coolant}
                required
                placeholder="e.g. PG25"
                onChange={(e) => set('coolant', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="cdu">Default CDU topology</label>
              <select
                id="cdu"
                value={form.cduTopology}
                required
                onChange={(e) =>
                  set('cduTopology', e.target.value as CduTopology)
                }
              >
                {form.cduTopology === '' && <option value="">Select</option>}
                {SITE_CDU_TOPOLOGIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                {form.cduTopology &&
                  !SITE_CDU_TOPOLOGIES.includes(form.cduTopology) && (
                    <option value={form.cduTopology}>{form.cduTopology}</option>
                  )}
              </select>
            </div>
            <div className="field">
              <label htmlFor="cduRedundancy">CDU redundancy</label>
              <input
                id="cduRedundancy"
                value={form.cduRedundancy}
                required
                placeholder="e.g. N+1"
                onChange={(e) => set('cduRedundancy', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="coolantInlet">Coolant inlet (°C)</label>
              <input
                id="coolantInlet"
                type="number"
                value={temperatureValue(form.coolantInletC)}
                required
                placeholder="e.g. 25"
                onChange={(e) => set('coolantInletC', parseTemperature(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="coolantReturn">Return max (°C)</label>
              <input
                id="coolantReturn"
                type="number"
                value={temperatureValue(form.coolantReturnMaxC)}
                required
                placeholder="e.g. 45"
                onChange={(e) =>
                  set('coolantReturnMaxC', parseTemperature(e.target.value))
                }
              />
            </div>
            </>
            )}
          </div>

          {form.coolingMode !== 'air' && (
          <>
          <h3 className="panel-subhead">CDU connection</h3>
          <p className="panel-meta">
            Connector or valve type, hose length, hose diameter, and whether
            the connection is on the top or the bottom. Put the unit in the
            length and diameter (for example 2 m, 1 in).
          </p>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="cduConnector">Connector / valve type</label>
              <input
                id="cduConnector"
                value={form.cduConnectorValveType}
                required
                placeholder="e.g. UQD, FD83"
                onChange={(e) => set('cduConnectorValveType', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="cduHoseLength">Hose length</label>
              <input
                id="cduHoseLength"
                value={form.cduHoseLength}
                required
                placeholder="e.g. 2 m"
                onChange={(e) => set('cduHoseLength', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="cduHoseDiameter">Hose diameter</label>
              <input
                id="cduHoseDiameter"
                value={form.cduHoseDiameter}
                required
                placeholder="e.g. 1 in"
                onChange={(e) => set('cduHoseDiameter', e.target.value)}
              />
            </div>
            <FeedField
              id="cduConnection"
              label="Connection"
              value={form.cduConnection}
              onChange={(cduConnection) => set('cduConnection', cduConnection)}
            />
          </div>

          <h3 className="panel-subhead">CDU vendors by topology</h3>
          <p className="panel-meta">
            Locked convention: in-rack = Dell or Super Micro; end-of-row =
            Vertiv; RDHX = Motivair. A new site starts with those values.
            They stay editable on this site record.
          </p>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="inRackVendors">In-rack vendors</label>
              <input
                id="inRackVendors"
                value={form.inRackCduVendors}
                required
                placeholder="e.g. Dell, Super Micro"
                onChange={(e) => set('inRackCduVendors', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="endOfRowVendors">End-of-row vendors</label>
              <input
                id="endOfRowVendors"
                value={form.endOfRowCduVendors}
                required
                placeholder="e.g. Vertiv"
                onChange={(e) => set('endOfRowCduVendors', e.target.value)}
              />
            </div>
          </div>

          <h3 className="panel-subhead">RDHX</h3>
          <p className="panel-meta">
            Rear-door heat exchanger. Liquid feed and power feed are each top
            or bottom.
          </p>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="rdhxVendor">RDHX vendor</label>
              <input
                id="rdhxVendor"
                value={form.rdhxVendor}
                required
                placeholder="e.g. Motivair"
                onChange={(e) => set('rdhxVendor', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="rdhxConnector">Connector type</label>
              <input
                id="rdhxConnector"
                value={form.rdhxConnectorType}
                required
                placeholder="e.g. UQD"
                onChange={(e) => set('rdhxConnectorType', e.target.value)}
              />
            </div>
            <FeedField
              id="rdhxLiquidFeed"
              label="Liquid feed"
              value={form.rdhxLiquidFeed}
              onChange={(rdhxLiquidFeed) => set('rdhxLiquidFeed', rdhxLiquidFeed)}
            />
            <FeedField
              id="rdhxPowerFeed"
              label="Power feed"
              value={form.rdhxPowerFeed}
              onChange={(rdhxPowerFeed) => set('rdhxPowerFeed', rdhxPowerFeed)}
            />
          </div>
          </>
          )}

          <h3 className="panel-subhead">Air cooling</h3>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="airInlet">Inlet temperature</label>
              <input
                id="airInlet"
                value={form.airInletTemperature}
                required
                onChange={(e) => set('airInletTemperature', e.target.value)}
              />
            </div>
            <div className="field optional">
              <label htmlFor="airCfm">CFM requirements</label>
              <input
                id="airCfm"
                value={form.airCfmRequirements}
                onChange={(e) => set('airCfmRequirements', e.target.value)}
              />
            </div>
            <div className="field span-3 optional">
              <label htmlFor="coolingNotes">Notes</label>
              <input
                id="coolingNotes"
                value={form.coolingNotes}
                onChange={(e) => set('coolingNotes', e.target.value)}
              />
            </div>
          </div>
        </FormPanel>

        <FormPanel id="panel-artifact" title="Existing BoD artifact">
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
                            `${form.name || form.siteCode || 'site'}.docx`,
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
        </FormPanel>

        <div className="panel" id="engineering-checks">
          <h2>Engineering checks</h2>
          <p className="panel-meta">
            One line for each section on this form. N/A is pass. A line is
            pass when every part of that section is N/A or valid, fail when
            the data does not match the standard, or failed - incomplete when
            nothing is entered. Create
            saves the site while lines are still fail or failed - incomplete,
            and those lines stay highlighted so they can be fixed later.
            Approval stays closed until every line is pass.
          </p>
          <ul className="checks">
            {evaluation.checks.map((item) => (
              <li
                key={item.id}
                className={
                  item.status === 'pass'
                    ? 'ok'
                    : item.status === 'fail'
                      ? 'bad highlighted'
                      : 'incomplete highlighted'
                }
                data-check={item.id}
                data-status={item.status}
                data-highlighted={item.status === 'pass' ? 'false' : 'true'}
              >
                <span className="check-mark">{CHECK_STATUS_LABEL[item.status]}</span>
                <span>
                  <strong>{item.rule}</strong>
                  <span className="check-detail">{item.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <FormPanel id="master-revision" title="Master Basis of Design">
          <p className="panel-meta">
            Revision is draft, issued, or approved. Approval records who
            approved it and when. Approval stays closed while any check above
            is not pass.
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
              {failureCount}{' '}
              {failureCount === 1 ? 'check is not passing' : 'checks are not passing'}.
              Create still saves this site. Issue is allowed. Highlighted lines
              stay until they pass. Approval waits until every check passes.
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
                <Link className="btn" to={`/sites/${existing.id}/distribution`}>
                  Distribution report
                </Link>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const rack = store.rackMatrices.find((row) => row.siteBodId === existing.id);
                    void downloadBodDocument(existing, rack).catch((err) => {
                      setToast(
                        err instanceof Error ? err.message : 'Could not build the BoD document',
                      );
                    });
                  }}
                >
                  BoD document
                </button>
              </>
            ) : (
              <p className="panel-meta" style={{ margin: 0 }}>
                Save the site BoD to open the four packages, the distribution
                report, and the BoD document.
              </p>
            )}
          </div>
        </FormPanel>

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
