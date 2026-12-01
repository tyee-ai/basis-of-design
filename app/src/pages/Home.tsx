import { Link } from 'react-router-dom';
import { useAppStore, useSiteSync } from '../hooks/useStore';

export function Home() {
  const store = useAppStore();
  const sync = useSiteSync();

  return (
    <div>
      <div className="home-hero">
        <h1>Basis of Design workspace</h1>
        <p className="lede">
          Browse templates, create a site or cluster BoD from project fields,
          keep standards aligned, and fill the rack-type matrix. Site BoDs are
          stored on this server. Templates and standards stay in this browser.
        </p>
      </div>

      <div className="feature-grid">
        <Link className="feature-link" to="/templates">
          <h2>Templates</h2>
          <p>
            {store.templates.length} template
            {store.templates.length === 1 ? '' : 's'} · select or add a BoD
            module set
          </p>
        </Link>
        <Link className="feature-link" to="/sites/new">
          <h2>Create site BoD</h2>
          <p>
            Location, power, GPU family, SUs, North-South / East-West switches,
            CPU, storage
          </p>
        </Link>
        <Link className="feature-link" to="/sites/import">
          <h2>Add existing site BoD</h2>
          <p>
            Import Word (.docx kept as-is), SiteBoD JSON / Markdown, or register
            identity + artifact
          </p>
        </Link>
        <Link className="feature-link" to="/standards">
          <h2>Standards &amp; defaults</h2>
          <p>
            Plane naming, SU baselines, Data Center Cooling (incl. RDHX), Power
          </p>
        </Link>
        <Link className="feature-link" to="/rack-types">
          <h2>Rack types table</h2>
          <p>
            Hall-level matrix by rack role — foundation §3 / RACK_TYPE_BoD
          </p>
        </Link>
      </div>

      <div className="workflow-strip">
        <strong>Workflow:</strong> {store.standards.workflowNote}
        <span className="badge warn" style={{ marginLeft: '0.75rem' }}>
          ARB — stub
        </span>
      </div>

      <div className="section-title">
        <h2 style={{ fontFamily: 'var(--font-ui)', fontSize: '1.05rem' }}>
          Recent site BoDs
        </h2>
        <Link to="/sites">View all</Link>
      </div>
      {!sync.ready ? (
        <div className="empty">Loading site BoDs…</div>
      ) : sync.error ? (
        <div className="empty">{sync.error}</div>
      ) : store.siteBods.length === 0 ? (
        <div className="empty">
          No site BoDs yet.{' '}
          <Link to="/sites/new">Create one from a template</Link>
          {' · '}
          <Link to="/sites/import">Add an existing BoD</Link>.
        </div>
      ) : (
        <div className="list-rows">
          {store.siteBods.slice(0, 5).map((s) => (
            <Link key={s.id} className="list-row" to={`/sites/${s.id}`}>
              <div>
                <h3>
                  {s.name || s.siteCode || 'Untitled'}{' '}
                  <span className="badge">{s.status}</span>
                </h3>
                <p>
                  {s.location || '—'} · {s.gpuFamily} · {s.suCount} SU
                  {s.suCount === 1 ? '' : 's'} · {s.powerBudgetMw} MW
                </p>
              </div>
              <span className="mono">{s.siteCode || s.id}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
