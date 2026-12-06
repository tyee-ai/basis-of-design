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
import { useAppStore, useSiteSync, useStoreActions } from '../hooks/useStore';
import {
  DOCX_MIME,
  arrayBufferToBase64,
  hasSiteArtifact,
  identityFromFileName,
  isDocxFileName,
} from '../lib/artifactBinary';
import {
  parseSiteBodFromDocument,
  scrapeIdentityFromMarkdown,
} from '../lib/siteBodDocument';
import {
  parseSiteBodImportJson,
  type ParsedSiteImport,
} from '../lib/siteBodImport';
import { siteRailForFamily } from '../lib/gpuPlatform';
import type {
  BodStatus,
  CduTopology,
  CoolingMode,
  SiteGpuRail,
} from '../types/models';
import type { ImportSiteMode } from '../storage/repository';

const STATUSES: BodStatus[] = ['draft', 'issued', 'approved'];

const RAILS: SiteGpuRail[] = ['HGX / NVL8 rack server', 'Rack Scale / NVL72'];

type Mode = 'import' | 'register';

type SourceKind = 'json' | 'markdown' | 'docx' | 'unknown';

function extOf(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m?.[1] ?? '';
}

function kindFromFile(file: File): SourceKind {
  const ext = extOf(file.name);
  if (ext === 'json' || file.type === 'application/json') return 'json';
  if (
    ext === 'md' ||
    ext === 'markdown' ||
    ext === 'txt' ||
    file.type === 'text/markdown' ||
    file.type === 'text/plain'
  ) {
    return 'markdown';
  }
  if (ext === 'docx' || file.type === DOCX_MIME) {
    return 'docx';
  }
  return 'unknown';
}

function looksLikeJson(text: string): boolean {
  const t = text.trim();
  return t.startsWith('{') || t.startsWith('[');
}

export function ImportSiteBod() {
  const store = useAppStore();
  const sync = useSiteSync();
  const actions = useStoreActions();
  const navigate = useNavigate();
  const defaultTemplate = store.templates[0]?.id ?? '';

  const [mode, setMode] = useState<Mode>('import');
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const [pasteText, setPasteText] = useState('');
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [sourceKind, setSourceKind] = useState<SourceKind>('unknown');
  const [importMode, setImportMode] = useState<ImportSiteMode>('always-new');
  const [preview, setPreview] = useState<ParsedSiteImport[] | null>(null);

  const [form, setForm] = useState(() => ({
    ...blankSiteBod(defaultTemplate),
    status: 'issued' as BodStatus,
  }));

  const templateOptions = store.templates;

  const previewSummary = useMemo(() => {
    if (!preview?.length) return null;
    return preview.map((p) => ({
      name: p.site.name || '(untitled)',
      siteCode: p.site.siteCode || '—',
      gpuFamily: p.site.gpuFamily,
      hasMatrix: Boolean(p.rackMatrix),
      hasArtifact: hasSiteArtifact(p.site),
      isDocx: Boolean(
        p.site.artifactBinaryBase64 &&
          (isDocxFileName(p.site.artifactFileName ?? '') ||
            p.site.artifactMimeType === DOCX_MIME),
      ),
      fileName: p.site.artifactFileName || '',
    }));
  }, [preview]);

  function setField<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function applyParseResult(
    result: { items: ParsedSiteImport[]; warnings: string[] },
    kind: SourceKind,
    label: string,
    paste?: string,
  ) {
    setPreview(result.items);
    setWarnings(result.warnings);
    setSourceKind(kind);
    setSourceLabel(label);
    if (paste != null) setPasteText(paste);
  }

  function parseTextPayload(
    text: string,
    kindHint: SourceKind,
    fileName?: string,
  ) {
    const templateId = form.templateId || defaultTemplate;
    if (kindHint === 'json' || (kindHint === 'unknown' && looksLikeJson(text))) {
      return {
        result: parseSiteBodImportJson(text, templateId),
        kind: 'json' as SourceKind,
      };
    }
    return {
      result: parseSiteBodFromDocument(text, {
        defaultTemplateId: templateId,
        fileName,
        attachArtifact: true,
      }),
      kind: kindHint === 'unknown' ? ('markdown' as SourceKind) : kindHint,
    };
  }

  function runParsePaste() {
    setError(null);
    setWarnings([]);
    setPreview(null);
    if (!pasteText.trim()) {
      setError('Paste JSON or Markdown, or choose a file first.');
      return;
    }
    try {
      const hint: SourceKind = looksLikeJson(pasteText) ? 'json' : 'markdown';
      const { result, kind } = parseTextPayload(pasteText, hint);
      applyParseResult(
        result,
        kind,
        kind === 'json' ? 'pasted JSON' : 'pasted Markdown',
        pasteText,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to parse input');
    }
  }

  async function onImportFile(file: File | null) {
    if (!file) return;
    setError(null);
    setWarnings([]);
    setPreview(null);
    setBusy(true);
    try {
      const kind = kindFromFile(file);
      if (kind === 'unknown') {
        setError(
          'Unsupported file. Use .json, .md / .markdown / .txt, or .docx.',
        );
        return;
      }

      if (kind === 'json') {
        const text = await file.text();
        const result = parseSiteBodImportJson(
          text,
          form.templateId || defaultTemplate,
        );
        applyParseResult(result, 'json', file.name, text);
        return;
      }

      if (kind === 'markdown') {
        const text = await file.text();
        const result = parseSiteBodFromDocument(text, {
          defaultTemplateId: form.templateId || defaultTemplate,
          fileName: file.name,
          attachArtifact: true,
        });
        applyParseResult(result, 'markdown', file.name, text);
        return;
      }

      // Word (.docx): keep original bytes — no markdown/JSON content extraction.
      const buffer = await file.arrayBuffer();
      const base64 = arrayBufferToBase64(buffer);
      const { name, siteCode } = identityFromFileName(file.name);
      const site = {
        ...blankSiteBod(form.templateId || defaultTemplate),
        name,
        siteCode,
        status: 'issued' as BodStatus,
        artifactFileName: file.name,
        artifactBinaryBase64: base64,
        artifactMimeType: DOCX_MIME,
        artifactBody: '',
        notes: `Imported Word site BoD (original .docx stored as artifact).`,
      };
      applyParseResult(
        {
          items: [{ site, sourceSiteCode: siteCode || undefined }],
          warnings: [
            'Word BoD kept as .docx — no content extracted into fields. Confirm name/site code below.',
          ],
        },
        'docx',
        file.name,
        '',
      );
      setPasteText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to read file');
    } finally {
      setBusy(false);
    }
  }

  function updateDocxMeta(field: 'name' | 'siteCode', value: string) {
    setPreview((prev) => {
      if (!prev?.length) return prev;
      const [first, ...rest] = prev;
      return [
        {
          ...first,
          site: { ...first.site, [field]: value },
          sourceSiteCode:
            field === 'siteCode' ? value || undefined : first.sourceSiteCode,
        },
        ...rest,
      ];
    });
  }

  async function onImportSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!sync.ready) {
      setError('Still loading site BoDs from the server.');
      return;
    }
    if (sync.error) {
      setError(sync.error);
      return;
    }
    let items = preview;
    if (!items?.length) {
      if (!pasteText.trim()) {
        setError('Upload a file or paste JSON / Markdown, then Preview.');
        return;
      }
      try {
        const hint: SourceKind = looksLikeJson(pasteText) ? 'json' : 'markdown';
        const { result, kind } = parseTextPayload(pasteText, hint);
        items = result.items;
        applyParseResult(
          result,
          kind,
          kind === 'json' ? 'pasted JSON' : 'pasted Markdown',
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to parse input');
        return;
      }
    }

    if (sourceKind === 'docx') {
      const first = items[0]?.site;
      if (!first?.name?.trim() || !first?.siteCode?.trim()) {
        setError('Name and site code are required for a Word import.');
        return;
      }
      if (!first.artifactBinaryBase64) {
        setError('Missing .docx artifact bytes — re-upload the Word file.');
        return;
      }
    }

    setBusy(true);
    try {
      const created = [];
      for (const item of items) {
        created.push(
          await actions.importSiteBod({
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
      }
      setToast(
        created.length === 1
          ? `Imported “${created[0].name || created[0].siteCode}”`
          : `Imported ${created.length} site BoDs`,
      );
      navigate(created.length === 1 ? `/sites/${created[0].id}` : '/sites');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import site BoD');
    } finally {
      setBusy(false);
    }
  }

  async function onArtifactFile(file: File | null) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const kind = kindFromFile(file);
      if (kind === 'docx') {
        const buffer = await file.arrayBuffer();
        const base64 = arrayBufferToBase64(buffer);
        const { name, siteCode } = identityFromFileName(file.name);
        setForm((f) => ({
          ...f,
          name: f.name || name,
          siteCode: f.siteCode || siteCode,
          artifactFileName: file.name,
          artifactBinaryBase64: base64,
          artifactMimeType: DOCX_MIME,
          artifactBody: '',
        }));
        return;
      }

      const text = await file.text();
      if (!text.trim()) {
        setError('Could not read text from that file.');
        return;
      }
      const scraped = scrapeIdentityFromMarkdown(
        looksLikeJson(text) ? '' : text,
      );
      setForm((f) => ({
        ...f,
        name: f.name || scraped.name || file.name.replace(/\.[^.]+$/, ''),
        siteCode: f.siteCode || scraped.siteCode || '',
        location: f.location || scraped.location || '',
        gpuFamily: scraped.gpuFamily || f.gpuFamily,
        artifactFileName: file.name,
        artifactBody: text,
        artifactBinaryBase64: '',
        artifactMimeType: '',
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to read artifact file');
    } finally {
      setBusy(false);
    }
  }

  async function onRegister(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (sync.error) {
      setError(sync.error);
      return;
    }
    if (!form.name.trim() || !form.siteCode.trim() || !form.location.trim()) {
      setError('Name, site code, and location are required.');
      return;
    }
    if (!form.templateId) {
      setError('Choose a template.');
      return;
    }
    setBusy(true);
    try {
      const saved = await actions.importSiteBod({
        site: form,
        mode: 'always-new',
      });
      setToast(`Added existing site BoD “${saved.name}”`);
      navigate(`/sites/${saved.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add site BoD');
    } finally {
      setBusy(false);
    }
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
            Import SiteBoD JSON or Markdown, attach a Word (.docx) as the site
            artifact (kept as-is), or register identity fields and an artifact.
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
          aria-selected={mode === 'import'}
          className={`mode-tab${mode === 'import' ? ' active' : ''}`}
          onClick={() => {
            setMode('import');
            setError(null);
          }}
        >
          Import file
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

      {mode === 'import' ? (
        <form className="stack" onSubmit={onImportSubmit}>
          <div className="panel">
            <h2>Upload or paste</h2>
            <p className="panel-meta">
              <strong>Word (.docx)</strong> — original file stored as the site
              artifact (open/download as .docx). Only name/site code from the
              filename (editable). No content extraction into Markdown or JSON.{' '}
              <strong>JSON</strong> — SiteBoD / store export.{' '}
              <strong>Markdown</strong> (.md / .txt) — best-effort field mapping;
              full text attached as artifact.
            </p>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="importFile">
                  Upload .docx / .json / .md
                </label>
                <input
                  id="importFile"
                  type="file"
                  accept=".json,.md,.markdown,.txt,.docx,application/json,text/markdown,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  disabled={busy}
                  onChange={(e) => onImportFile(e.target.files?.[0] ?? null)}
                />
                {sourceLabel ? (
                  <span className="field-hint">
                    Source: {sourceLabel}
                    {sourceKind !== 'unknown' ? ` (${sourceKind})` : ''}
                  </span>
                ) : null}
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
              {sourceKind !== 'docx' ? (
                <div className="field span-2">
                  <label htmlFor="pasteBox">Or paste JSON / Markdown</label>
                  <textarea
                    id="pasteBox"
                    className="mono-area"
                    rows={12}
                    value={pasteText}
                    onChange={(e) => {
                      setPasteText(e.target.value);
                      setPreview(null);
                      setSourceLabel(null);
                      setSourceKind('unknown');
                    }}
                    placeholder={
                      '{ "siteBod": { … } }   or   # Foundation BoD — YVR1 …'
                    }
                  />
                </div>
              ) : null}
            </div>
            {sourceKind !== 'docx' ? (
              <div className="actions" style={{ marginTop: '0.85rem' }}>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={runParsePaste}
                >
                  Preview
                </button>
              </div>
            ) : null}
          </div>

          {sourceKind === 'docx' && preview?.[0] ? (
            <div className="panel">
              <h2>Word site BoD · metadata</h2>
              <p className="panel-meta">
                Artifact: <strong>{preview[0].site.artifactFileName}</strong>{' '}
                (original .docx,{' '}
                {Math.round(
                  ((preview[0].site.artifactBinaryBase64?.length ?? 0) * 3) / 4 /
                    1024,
                )}{' '}
                KB). Design fields stay blank until you edit the site later.
              </p>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="docxTemplate">Template</label>
                  <select
                    id="docxTemplate"
                    value={preview[0].site.templateId || defaultTemplate}
                    onChange={(e) => {
                      const templateId = e.target.value;
                      setPreview((prev) => {
                        if (!prev?.length) return prev;
                        const [first, ...rest] = prev;
                        return [
                          { ...first, site: { ...first.site, templateId } },
                          ...rest,
                        ];
                      });
                    }}
                  >
                    {templateOptions.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="docxName">Project / BoD name</label>
                  <input
                    id="docxName"
                    value={preview[0].site.name}
                    onChange={(e) => updateDocxMeta('name', e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="docxCode">Site / cluster code</label>
                  <input
                    id="docxCode"
                    value={preview[0].site.siteCode}
                    onChange={(e) => updateDocxMeta('siteCode', e.target.value)}
                    required
                  />
                </div>
              </div>
            </div>
          ) : null}

          {previewSummary && sourceKind !== 'docx' ? (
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
                        {row.hasArtifact
                          ? row.isDocx
                            ? ` · Word artifact (${row.fileName})`
                            : ' · has artifact'
                          : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {preview?.length
                ? sourceKind === 'docx'
                  ? 'Import Word site BoD'
                  : `Import ${preview.length} site BoD${preview.length === 1 ? '' : 's'}`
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
                      {s === 'draft' ? 'Draft' : s === 'issued' ? 'Issued' : 'Approved'}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="panel">
            <h2>Design snapshot (optional)</h2>
            <p className="panel-meta">
              Fill what you know now — North-South / East-West / Management
              planes stay consistent with standards. You can edit fully after
              import.
            </p>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="gpuFamily">GPU family</label>
                <input
                  id="gpuFamily"
                  value={form.gpuFamily}
                  onChange={(e) => {
                    const gpuFamily = e.target.value;
                    const rail = siteRailForFamily(gpuFamily);
                    setForm((f) => ({
                      ...f,
                      gpuFamily,
                      gpuRail: rail ?? f.gpuRail,
                    }));
                  }}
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
                    setField('gpuRail', e.target.value as SiteGpuRail)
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
                  {form.cduTopology === '' && <option value="">Select</option>}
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
              Attach .docx (kept as Word), .md / .txt, and/or link a LAN path.
              Word files are stored as the original binary — not converted.
            </p>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="artifactFile">
                  Upload Word / markdown / text
                </label>
                <input
                  id="artifactFile"
                  type="file"
                  accept=".md,.markdown,.txt,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  disabled={busy}
                  onChange={(e) =>
                    onArtifactFile(e.target.files?.[0] ?? null)
                  }
                />
                {form.artifactFileName ? (
                  <span className="field-hint">
                    Attached: {form.artifactFileName}
                    {form.artifactBinaryBase64
                      ? ` (binary · ${Math.round(
                          (form.artifactBinaryBase64.length * 3) / 4 / 1024,
                        )} KB)`
                      : ` (${form.artifactBody?.length ?? 0} chars)`}
                  </span>
                ) : null}
              </div>
              <div className="field">
                <label htmlFor="artifactLink">Link or LAN path</label>
                <input
                  id="artifactLink"
                  value={form.artifactLink ?? ''}
                  onChange={(e) => setField('artifactLink', e.target.value)}
                  placeholder="\\\\files\\bod\\YVR1\\foundation.docx or https://…"
                />
              </div>
              {!form.artifactBinaryBase64 ? (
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
              ) : null}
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
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Add to Sites
            </button>
          </div>
        </form>
      )}

      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
