import { NavLink, Outlet } from 'react-router-dom';

const links = [
  { to: '/', label: 'Overview', end: true },
  { to: '/templates', label: 'Templates' },
  { to: '/sites', label: 'Site BoDs' },
  { to: '/standards', label: 'Standards' },
  { to: '/rack-types', label: 'Rack types' },
];

export function Layout() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">Basis of Design</div>
          <div className="brand-sub">Site &amp; cluster workspace</div>
        </div>
        <nav className="nav">
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) => (isActive ? 'active' : undefined)}
            >
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          Local v1 · Auth &amp; ARB automation stubbed
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
