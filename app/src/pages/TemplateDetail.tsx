import { Link, useParams } from 'react-router-dom';
import { getModuleContent } from '../content/moduleCatalog';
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

  const cpu = template.modules.find((m) => m.id === 'cpu-nodes');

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

      {cpu && (
        <div className="workflow-strip" style={{ marginTop: 0, marginBottom: '1rem' }}>
          <strong>CPU Node 2.0:</strong> open the blank module or download the
          source docx.{' '}
          <Link to={`/templates/${template.id}/modules/cpu-nodes`}>
            Open CPU Node 2.0
          </Link>
          {' · '}
          <a href="/docs/CPU_Node_2.0_BoD_Module_template.docx" download>
            Download docx
          </a>
        </div>
      )}

      <div className="panel">
        <div className="panel-meta">
          Version {template.version}
          {template.seeded ? ' · seeded from docs/bod-template' : ''} · updated{' '}
          {new Date(template.updatedAt).toLocaleString()}
        </div>
        <h2>Modules</h2>
        <p className="panel-meta">
          Click <strong>Open</strong> to view the fill-in template content in
          the app.
        </p>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Module</th>
                <th>Description</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {template.modules.map((m) => {
                const catalog = getModuleContent(m.id);
                return (
                  <tr key={m.id}>
                    <td>
                      <strong>{m.name}</strong>
                      <div
                        className="mono"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        {catalog?.sourcePath ?? m.id}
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
                    <td>
                      <div className="actions">
                        <Link
                          className="btn btn-primary"
                          to={`/templates/${template.id}/modules/${m.id}`}
                        >
                          Open
                        </Link>
                        {catalog?.docxHref ? (
                          <a className="btn" href={catalog.docxHref} download>
                            Docx
                          </a>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
