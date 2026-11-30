import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { BUILD_TIME, formatBuildTime } from '../lib/buildInfo';
import { pingSession } from '../lib/reachability';

const links = [
  { to: '/', label: 'Overview', end: true },
  { to: '/templates', label: 'Templates' },
  { to: '/sites', label: 'Site BoDs' },
  { to: '/standards', label: 'Standards' },
  { to: '/rack-types', label: 'Rack types' },
  { to: '/reachability', label: 'Reachability' },
];

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function Layout() {
  useEffect(() => {
    void pingSession();
    const t = window.setInterval(() => void pingSession(), 60_000);
    return () => window.clearInterval(t);
  }, []);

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
          <div>Local v1 · Auth &amp; ARB automation stubbed</div>
          <div className="build-stamp" title={BUILD_TIME}>
            Build {formatBuildTime(BUILD_TIME)}
          </div>
        </div>
      </aside>
      <main className="main">
        <ScrollToTop />
        <Outlet />
      </main>
    </div>
  );
}
