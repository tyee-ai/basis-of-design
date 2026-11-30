import { Link } from 'react-router-dom';
import { useAppStore, useStoreActions } from '../hooks/useStore';
import { downloadJson } from '../lib/siteBodImport';

export function Sites() {
  const { siteBods, templates } = useAppStore();
  const actions = useStoreActions();

  function templateName(id: string) {
    return templates.find((t) => t.id === id)?.name ?? id;
  }

  function exportOne(id: string, label: string) {
    const json = actions.exportSiteBodJson(id);
    const safe = (label || id).replace(/[^\w.-]+/g, '_');
    downloadJson(`${safe}-site-bod.json`, JSON.parse(json));
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Site BoDs</h1>
          <p className="lede">
            Site and cluster Basis of Design instances — create new from a
            template, or add an existing BoD via JSON import / register.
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

      {siteBods.length === 0 ? (
        <div className="empty">
          No site BoDs yet.{' '}
          <Link to="/sites/new">Create from a template</Link>
          {' · '}
          <Link to="/sites/import">Add an existing BoD</Link>.
        </div>
      ) : (
        <div className="list-rows">
          {siteBods.map((s) => (
            <div key={s.id} className="list-row">
              <div>
                <h3>
                  {s.name || 'Untitled'}{' '}
                  <span className="badge">{s.status}</span>
                  {(s.artifactBody || s.artifactLink) && (
                    <>
                      {' '}
                      <span
                        className="badge stub"
                        title="Has linked/attached BoD artifact"
                      >
                        Artifact
                      </span>
                    </>
                  )}
                </h3>
                <p>
                  {s.siteCode || '—'} · {s.location || 'No location'} ·{' '}
                  {s.gpuFamily} · {s.suCount} SU · {s.powerBudgetMw} MW
                </p>
                <p style={{ marginTop: '0.25rem' }}>
                  Template: {templateName(s.templateId)}
                </p>
              </div>
              <div className="actions">
                <Link className="btn" to={`/sites/${s.id}`}>
                  Edit
                </Link>
                <Link className="btn" to={`/rack-types?site=${s.id}`}>
                  Rack matrix
                </Link>
                <button
                  type="button"
                  className="btn"
                  onClick={() => exportOne(s.id, s.siteCode || s.name)}
                >
                  Export JSON
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => {
                    if (confirm(`Delete BoD “${s.name || s.siteCode}”?`)) {
                      actions.deleteSiteBod(s.id);
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
