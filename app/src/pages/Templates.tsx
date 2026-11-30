import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CANONICAL_MODULES } from '../data/seed';
import { useAppStore, useStoreActions } from '../hooks/useStore';
import { Toast } from '../components/Toast';

export function Templates() {
  const { templates } = useAppStore();
  const actions = useStoreActions();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [version, setVersion] = useState('1.0');
  const [toast, setToast] = useState<string | null>(null);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    actions.upsertTemplate({
      name: name.trim(),
      description: description.trim(),
      version: version.trim() || '1.0',
      modules: CANONICAL_MODULES,
    });
    setName('');
    setDescription('');
    setVersion('1.0');
    setShowForm(false);
    setToast('Template added');
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Templates</h1>
          <p className="lede">
            Browse and select a BoD template set. Seeded canonical template
            mirrors <span className="mono">docs/bod-template</span>. Open a
            set, then open a module (e.g. <strong>CPU Node 2.0</strong>) to read
            it in the app.
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowForm((v) => !v)}
          >
            {showForm ? 'Cancel' : 'Add template'}
          </button>
        </div>
      </div>

      {showForm && (
        <form className="panel" onSubmit={onSubmit}>
          <h2>New template</h2>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="tmpl-name">Name</label>
              <input
                id="tmpl-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. HGX greenfield v2"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="tmpl-ver">Version</label>
              <input
                id="tmpl-ver"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
              />
            </div>
            <div className="field span-2">
              <label htmlFor="tmpl-desc">Description</label>
              <textarea
                id="tmpl-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What this template covers"
              />
            </div>
          </div>
          <p className="panel-meta" style={{ marginTop: '0.75rem' }}>
            New templates start with the canonical module set (foundation +
            network, storage, CPU, GPU, edge stub, control-plane stub).
          </p>
          <div className="actions">
            <button type="submit" className="btn btn-primary">
              Save template
            </button>
          </div>
        </form>
      )}

      <div className="list-rows" style={{ marginTop: showForm ? '1rem' : 0 }}>
        {templates.map((t) => (
          <div key={t.id} className="list-row">
            <div>
              <h3>
                {t.name}{' '}
                {t.seeded && <span className="badge">Seeded</span>}{' '}
                <span className="badge">v{t.version}</span>
              </h3>
              <p>{t.description}</p>
              <p style={{ marginTop: '0.35rem' }}>
                {t.modules.length} modules ·{' '}
                {t.modules.filter((m) => m.stub).length} stub
                {t.modules.filter((m) => m.stub).length === 1 ? '' : 's'}
                {t.modules.some((m) => m.id === 'cpu-nodes') ? (
                  <>
                    {' '}
                    ·{' '}
                    <Link to={`/templates/${t.id}/modules/cpu-nodes`}>
                      CPU Node 2.0
                    </Link>
                  </>
                ) : null}
              </p>
            </div>
            <div className="actions">
              <Link className="btn" to={`/templates/${t.id}`}>
                Open
              </Link>
              <Link
                className="btn btn-primary"
                to={`/sites/new?template=${t.id}`}
              >
                Use
              </Link>
              {!t.seeded && (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => {
                    actions.deleteTemplate(t.id);
                    setToast('Template removed');
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
