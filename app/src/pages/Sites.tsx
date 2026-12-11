import { Link } from 'react-router-dom';
import { RenameSite } from '../components/RenameSite';
import { SaveToDrive } from '../components/SaveToDrive';
import { useAppStore, useSiteSync, useStoreActions } from '../hooks/useStore';
import {
  DOCX_MIME,
  hasSiteArtifact,
  isDocxFileName,
} from '../lib/artifactBinary';
import { downloadBodDocument } from '../lib/bodDocx';
import { downloadJson } from '../lib/siteBodImport';
import { REVISION_LABEL } from '../types/models';
import { downloadSiteArtifact } from '../storage/siteBodApi';

export function Sites() {
  const { siteBods, templates, rackMatrices, standards, catalog } = useAppStore();
  const sync = useSiteSync();
  const actions = useStoreActions();

  function templateName(id: string) {
    return templates.find((t) => t.id === id)?.name ?? id;
  }

  function exportOne(id: string, label: string) {
    const json = actions.exportSiteBodJson(id);
    const safe = (label || id).replace(/[^\w.-]+/g, '_');
    downloadJson(`${safe}-site-bod.json`, JSON.parse(json));
  }

  function downloadDocx(s: (typeof siteBods)[number]) {
    void downloadSiteArtifact(
      s.id,
      s.artifactFileName || `${s.name || s.siteCode || 'site'}.docx`,
    ).catch((err) => {
      alert(err instanceof Error ? err.message : 'Could not download the file');
    });
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Site BoDs</h1>
          <p className="lede">
            Site and cluster Basis of Design instances, stored on this server
            so every browser sees the same list. Create from a template, or add
            an existing BoD (Word .docx kept as the original file, JSON, or
            register).
          </p>
        </div>
        <div className="actions">
          <Link className="btn" to="/sites/import">
            Add existing
          </Link>
          <Link className="btn btn-primary" to="/sites/new">
            Create site BoD
          </Link>
        </div>
      </div>

      {!sync.ready ? (
        <div className="empty">Loading site BoDs…</div>
      ) : sync.error ? (
        <div className="empty">{sync.error}</div>
      ) : siteBods.length === 0 ? (
        <div className="empty">
          No site BoDs yet.{' '}
          <Link to="/sites/new">Create from a template</Link>
          {' · '}
          <Link to="/sites/import">Add an existing BoD</Link>.
        </div>
      ) : (
        <div className="list-rows">
          {siteBods.map((s) => {
            const isDocx =
              Boolean(s.artifactBinaryBase64) &&
              (isDocxFileName(s.artifactFileName ?? '') ||
                s.artifactMimeType === DOCX_MIME);
            return (
              <div key={s.id} className="list-row">
                <div>
                  <h3>
                    {s.name || 'Untitled'}{' '}
                    <span className={`badge revision-${s.status}`}>
                      {REVISION_LABEL[s.status] ?? s.status}
                    </span>
                    {hasSiteArtifact(s) && (
                      <>
                        {' '}
                        <span
                          className="badge stub"
                          title={
                            isDocx
                              ? `Word artifact: ${s.artifactFileName || 'docx'}`
                              : 'Has linked/attached BoD artifact'
                          }
                        >
                          {isDocx ? 'Word' : 'Artifact'}
                        </span>
                      </>
                    )}
                  </h3>
                  <p>
                    {s.siteCode || '—'} · {s.location || 'No location'}
                    {s.gpuFamily ? ` · ${s.gpuFamily}` : ''}
                    {s.suCount ? ` · ${s.suCount} SU` : ''}
                    {s.powerBudgetMw ? ` · ${s.powerBudgetMw} MW` : ''}
                  </p>
                  <p style={{ marginTop: '0.25rem' }}>
                    Template: {templateName(s.templateId)}
                    {isDocx && s.artifactFileName
                      ? ` · ${s.artifactFileName}`
                      : ''}
                  </p>
                </div>
                <div className="actions">
                  <Link className="btn" to={`/sites/${s.id}`}>
                    Edit
                  </Link>
                  <RenameSite id={s.id} name={s.name} />
                  <Link className="btn" to={`/sites/${s.id}/distribution`}>
                    Distribution report
                  </Link>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const rack = rackMatrices.find((row) => row.siteBodId === s.id);
                      void downloadBodDocument(s, rack).catch((err) => {
                        alert(err instanceof Error ? err.message : 'Could not build the BoD document');
                      });
                    }}
                  >
                    BoD document
                  </button>
                  <SaveToDrive
                    site={s}
                    rack={rackMatrices.find((row) => row.siteBodId === s.id)}
                    standards={standards}
                    catalog={catalog}
                    templateName={templates.find((t) => t.id === s.templateId)?.name}
                  />
                  {isDocx ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => downloadDocx(s)}
                    >
                      Download .docx
                    </button>
                  ) : null}
                  <Link className="btn" to={`/rack-types?site=${s.id}`}>
                    Rack matrix
                  </Link>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => exportOne(s.id, s.name || s.siteCode)}
                  >
                    Export JSON
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      if (confirm(`Delete BoD “${s.name || s.siteCode}”?`)) {
                        void actions.deleteSiteBod(s.id).catch((err) => {
                          alert(
                            err instanceof Error
                              ? err.message
                              : 'Could not delete site BoD',
                          );
                        });
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
