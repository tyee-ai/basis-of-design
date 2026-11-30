import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { blankSiteBod } from '../data/seed';
import {
  CDU_TOPOLOGIES,
  COOLING_MODES,
  coolingModeLabel,
} from '../data/cooling';
import { Toast } from '../components/Toast';
import { useAppStore, useStoreActions } from '../hooks/useStore';
import {
  parseSiteBodImportJson,
  scrapeIdentityFromMarkdown,
  type ParsedSiteImport,
} from '../lib/siteBodImport';
import type {
  BodStatus,
  CduTopology,
  CoolingMode,
  GpuRail,
} from '../types/models';
import type { ImportSiteMode } from '../storage/repository';

const STATUSES: BodStatus[] = [
  'Draft',
  'Planning',
  'ARB pending',
  'ARB approved',
  'Issued for design',
  'Issued for construction',
];

const RAILS: GpuRail[] = ['Rack Server / HGX', 'Rack Scale (NVL72)'];

type Mode = 'json' | 'register';

export function ImportSiteBod() {
  const store = useAppStore();
  const actions = useStoreActions();
  const navigate = useNavigate();
  const defaultTemplate = store.templates[0]?.id ?? '';

  const [mode, setMode] = useState<Mode>('json');
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  // JSON import
  const [jsonText, setJsonText] = useState('');
  const [importMode, setImportMode] = useState<ImportSiteMode>('always-new');
  const [preview, setPreview] = useState<ParsedSiteImport[] | null>(null);

  // Register existing
  const [form, setForm] = useState(() => ({
    ...blankSiteBod(defaultTemplate),
    status: 'Issued for design' as BodStatus,
  }));

  const templateOptions = store.templates;

  const previewSummary = useMemo(() => {
    if (!preview?.length) return null;
    return preview.map((p) => ({
      name: p.site.name || '(untitled)',
      siteCode: p.site.siteCode || '—',
      gpuFamily: p.site.gpuFamily,
      hasMatrix: Boolean(p.rackMatrix),
      hasArtifact: Boolean(p.site.artifactBody || p.site.artifactLink),
    }));
  }, [preview]);

  function setField<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function runParse(text: string) {
    setError(null);
    setWarnings([]);
    setPreview(null);
    if (!text.trim()) {
      setError('Paste JSON or choose a .json file first.');
      return;
    }
    try {
      const result = parseSiteBodImportJson(
        text,
        form.templateId || defaultTemplate,
      );
      setPreview(result.items);
      setWarnings(result.warnings);
      setJsonText(text);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to parse JSON');
    }
  }

  async function onJsonFile(file: File | null) {
    if (!file) return;
    const text = await file.text();
    runParse(text);
  }

  function onImportJson(e: FormEvent) {
    e.preventDefault();
    setError(null);
    let items = preview;
    if (!items?.length) {
      try {
        const result = parseSiteBodImportJson(
          jsonText,
          form.templateId || defaultTemplate,
        );
        items = result.items;
        setPreview(result.items);
        setWarnings(result.warnings);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to parse JSON');
        return;
      }
    }
    const created = items.map((item) =>
      actions.importSiteBod({
        site: {
          ...item.site,
          templateId:
            item.site.templateId &&
            store.templates.some((t) => t.id === item.site.templateId)
              ? item.site.templateId
              : defaultTemplate,
        },
        rackMatrix: item.rackMatrix,
        mode: importMode,
      }),
    );
    setToast(
      created.length === 1
        ? `Imported “${created[0].name || created[0].siteCode}”`
        : `Imported ${created.length} site BoDs`,
    );
    navigate(created.length === 1 ? `/sites/${created[0].id}` : '/sites');
  }

  async function onArtifactFile(file: File | null) {
    if (!file) return;
    const text = await file.text();
    const scraped = scrapeIdentityFromMarkdown(text);
    setForm((f) => ({
      ...f,
      name: f.name || scraped.name || file.name.replace(/\.[^.]+$/, ''),
      siteCode: f.siteCode || scraped.siteCode || '',
      location: f.location || scraped.location || '',
      gpuFamily: scraped.gpuFamily || f.gpuFamily,
      artifactFileName: file.name,
      artifactBody: text,
    }));
  }

  function onRegister(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.name.trim() || !form.siteCode.trim() || !form.location.trim()) {
      setError('Name, site code, and location are required.');
      return;
    }
    if (!form.templateId) {
      setError('Choose a template.');
      return;
    }
    const saved = actions.importSiteBod({
      site: form,
      mode: 'always-new',
    });
    setToast(`Added existing site BoD “${saved.name}”`);
    navigate(`/sites/${saved.id}`);
  }

  if (!templateOptions.length) {
    return (
      <div>
        <h1>No templates</h1>
        <p>
          Add a template first, then import a site BoD.{' '}
          <Link to="/templates">Go to templates</Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Add existing site BoD</h1>
          <p className="lede">
            Import a SiteBoD JSON export, or register an existing BoD with
            identity fields and an optional artifact (markdown / text / link).
          </p>
        </div>
        <div className="actions">
          <Link className="btn" to="/sites">
            All site BoDs
          </Link>
          <Link className="btn" to="/sites/new">
            Create new instead
          </Link>
        </div>
      </div>

      <div className="mode-tabs" role="tablist" aria-label="Add existing mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'json'}
          className={`mode-tab${mode === 'json' ? ' active' : ''}`}
          onClick={() => {
            setMode('json');
            setError(null);
          }}
        >
          Import JSON
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          className={`mode-tab${mode === 'register' ? ' active' : ''}`}
          onClick={() => {
            setMode('register');
            setError(null);
          }}
        >
          Register existing
        </button>
      </div>

      {error && (
        <div className="banner error" role="alert">
          {error}
        </div>
      )}
      {warnings.length > 0 && (
        <div className="banner warn" role="status">
          {warnings.join(' · ')}
        </div>
      )}

      {mode === 'json' ? (
        <form className="stack" onSubmit={onImportJson}>
          <div className="panel">
            <h2>Site BoD JSON</h2>
            <p className="panel-meta">
              Accepts a single <code>SiteBod</code>,{' '}
              <code>{'{ siteBod, rackMatrix? }'}</code>,{' '}
              <code>{'{ siteBods: [...] }'}</code>, a full workspace export, or
              an array. Export any site from its edit page or the Sites list.
            </p>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="jsonFile">Upload .json file</label>
                <input
                  id="jsonFile"
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => onJsonFile(e.target.files?.[0] ?? null)}
                />
              </div>
              <div className="field">
                <label htmlFor="importMode">If a match already exists</label>
                <select
                  id="importMode"
                  value={importMode}
                  onChange={(e) =>
                    setImportMode(e.target.value as ImportSiteMode)
                  }
                >
                  <option value="always-new">Always add as new site</option>
                  <option value="overwrite-by-id">
                    Overwrite when id matches
                  </option>
                  <option value="overwrite-by-site-code">
                    Overwrite when site code matches
                  </option>
                </select>
              </div>
              <div className="field span-2">
                <label htmlFor="jsonPaste">Or paste JSON</label>
                <textarea
                  id="jsonPaste"
                  className="mono-area"
                  rows={12}
                  value={jsonText}
                  onChange={(e) => {
                    setJsonText(e.target.value);
                    setPreview(null);
                  }}
                  placeholder='{ "siteBod": { "name": "YVR1 …", "siteCode": "YVR1", … } }'
                />
              </div>
            </div>
            <div className="actions" style={{ marginTop: '0.85rem' }}>
              <button
                type="button"
                className="btn"
                onClick={() => runParse(jsonText)}
              >
                Preview
              </button>
            </div>
          </div>

          {previewSummary && (
            <div className="panel">
              <h2>
                Preview · {previewSummary.length} site
                {previewSummary.length === 1 ? '' : 's'}
              </h2>
              <div className="list-rows">
                {previewSummary.map((row, i) => (
                  <div key={i} className="list-row">
                    <div>
                      <h3>{row.name}</h3>
                      <p>
                        {row.siteCode} · {row.gpuFamily}
                        {row.hasMatrix ? ' · includes rack matrix' : ''}
                        {row.hasArtifact ? ' · has artifact' : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="actions">
            <button type="submit" className="btn btn-primary">
              {preview?.length
                ? `Import ${preview.length} site BoD${preview.length === 1 ? '' : 's'}`
                : 'Parse & import'}
            </button>
          </div>
        </form>
      ) : (
        <form className="stack" onSubmit={onRegister}>
          <div className="panel">
            <h2>Identity</h2>
            <p className="panel-meta">
              Register a BoD that already exists on disk or in another tool so
              it appears in Sites and opens like any other site BoD.
            </p>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="template">Template</label>
                <select
                  id="template"
                  value={form.templateId}
                  onChange={(e) => setField('templateId', e.target.value)}
                  required
                >
                  {templateOptions.map((t) => (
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
                  onChange={(e) => setField('name', e.target.value)}
                  placeholder="YVR1 Hall A HGX B300"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="siteCode">Site / cluster code</label>
                <input
                  id="siteCode"
                  value={form.siteCode}
                  onChange={(e) => setField('siteCode', e.target.value)}
                  placeholder="YVR1"
                  required
                />
              </div>
              <div className="field span-2">
                <label htmlFor="location">Location</label>
                <input
                  id="location"
                  value={form.location}
                  onChange={(e) => setField('location', e.target.value)}
                  placeholder="City, region, country"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="status">Status</label>
                <select
                  id="status"
                  value={form.status}
                  onChange={(e) =>
                    setField('status', e.target.value as BodStatus)
                  }
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="panel">
            <h2>Design snapshot (optional)</h2>
            <p className="panel-meta">
              Fill what you know now — Front-end (N-S) / East-West / Management
              planes stay consistent with standards. You can edit fully after
              import.
            </p>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="gpuFamily">GPU family</label>
                <input
                  id="gpuFamily"
                  value={form.gpuFamily}
                  onChange={(e) => setField('gpuFamily', e.target.value)}
                  list="gpu-families-import"
                />
                <datalist id="gpu-families-import">
                  {store.standards.suBaselines.map((b) => (
                    <option
                      key={b.family}
                      value={b.family.split('/')[0].trim()}
                    />
                  ))}
                </datalist>
              </div>
              <div className="field">
                <label htmlFor="rail">GPU rail</label>
                <select
                  id="rail"
                  value={form.gpuRail}
                  onChange={(e) =>
                    setField('gpuRail', e.target.value as GpuRail)
                  }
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
                  value={form.suCount}
                  onChange={(e) =>
                    setField('suCount', Number(e.target.value) || 0)
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="power">Power budget (MW)</label>
                <input
                  id="power"
                  type="number"
                  min={0}
                  step={0.1}
                  value={form.powerBudgetMw}
                  onChange={(e) =>
                    setField('powerBudgetMw', Number(e.target.value) || 0)
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="cooling">Cooling mode</label>
                <select
                  id="cooling"
                  value={form.coolingMode}
                  onChange={(e) =>
                    setField('coolingMode', e.target.value as CoolingMode)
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
                <label htmlFor="cdu">CDU topology</label>
                <select
                  id="cdu"
                  value={form.cduTopology}
                  onChange={(e) =>
                    setField('cduTopology', e.target.value as CduTopology)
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
              Attach markdown/text from an existing BoD, and/or link a LAN path
              or URL. Stored locally with the site record.
            </p>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="artifactFile">Upload markdown / text</label>
                <input
                  id="artifactFile"
                  type="file"
                  accept=".md,.markdown,.txt,text/plain,text/markdown"
                  onChange={(e) =>
                    onArtifactFile(e.target.files?.[0] ?? null)
                  }
                />
                {form.artifactFileName ? (
                  <span className="field-hint">
                    Attached: {form.artifactFileName} (
                    {form.artifactBody?.length ?? 0} chars)
                  </span>
                ) : null}
              </div>
              <div className="field">
                <label htmlFor="artifactLink">Link or LAN path</label>
                <input
                  id="artifactLink"
                  value={form.artifactLink ?? ''}
                  onChange={(e) => setField('artifactLink', e.target.value)}
                  placeholder="\\\\files\\bod\\YVR1\\foundation.md or https://…"
                />
              </div>
              <div className="field span-2">
                <label htmlFor="artifactBody">Or paste artifact body</label>
                <textarea
                  id="artifactBody"
                  className="mono-area"
                  rows={10}
                  value={form.artifactBody ?? ''}
                  onChange={(e) => setField('artifactBody', e.target.value)}
                  placeholder="# Foundation BoD — YVR1 …"
                />
              </div>
              <div className="field span-2">
                <label htmlFor="notes">Notes</label>
                <textarea
                  id="notes"
                  value={form.notes}
                  onChange={(e) => setField('notes', e.target.value)}
                  placeholder="Source of this BoD, ARB status, caveats…"
                />
              </div>
            </div>
          </div>

          <div className="actions">
            <button type="submit" className="btn btn-primary">
              Add to Sites
            </button>
          </div>
        </form>
      )}

      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
