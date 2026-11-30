import { Link, useParams } from 'react-router-dom';
import { useAppStore } from '../hooks/useStore';

export function TemplateDetail() {
  const { id } = useParams();
  const { templates } = useAppStore();
  const template = templates.find((t) => t.id === id);

  if (!template) {
    return (
      <div>
        <h1>Template not found</h1>
        <p>
          <Link to="/templates">Back to templates</Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>{template.name}</h1>
          <p className="lede">{template.description}</p>
        </div>
        <div className="actions">
          <Link className="btn" to="/templates">
            All templates
          </Link>
          <Link
            className="btn btn-primary"
            to={`/sites/new?template=${template.id}`}
          >
            Create site BoD
          </Link>
        </div>
      </div>

      <div className="panel">
        <div className="panel-meta">
          Version {template.version}
          {template.seeded ? ' · seeded from docs/bod-template' : ''} · updated{' '}
          {new Date(template.updatedAt).toLocaleString()}
        </div>
        <h2>Modules</h2>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Module</th>
                <th>Description</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {template.modules.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.name}</strong>
                    <div className="mono" style={{ color: 'var(--ink-muted)' }}>
                      {m.id}
                    </div>
                  </td>
                  <td>{m.description}</td>
                  <td>
                    {m.stub ? (
                      <span className="badge stub">Stub</span>
                    ) : (
                      <span className="badge">In scope</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
