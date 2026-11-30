import { Link } from 'react-router-dom';
import { useAppStore, useStoreActions } from '../hooks/useStore';

export function Sites() {
  const { siteBods, templates } = useAppStore();
  const actions = useStoreActions();

  function templateName(id: string) {
    return templates.find((t) => t.id === id)?.name ?? id;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Site BoDs</h1>
          <p className="lede">
            Site and cluster Basis of Design instances created from a template.
          </p>
        </div>
        <div className="actions">
          <Link className="btn btn-primary" to="/sites/new">
            Create site BoD
          </Link>
        </div>
      </div>

      {siteBods.length === 0 ? (
        <div className="empty">
          No site BoDs yet.{' '}
          <Link to="/sites/new">Create from a template</Link>.
        </div>
      ) : (
        <div className="list-rows">
          {siteBods.map((s) => (
            <div key={s.id} className="list-row">
              <div>
                <h3>
                  {s.name || 'Untitled'}{' '}
                  <span className="badge">{s.status}</span>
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
                <Link
                  className="btn"
                  to={`/rack-types?site=${s.id}`}
                >
                  Rack matrix
                </Link>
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
