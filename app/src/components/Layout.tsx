import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { BUILD_TIME, formatBuildTime } from '../lib/buildInfo';
import { pingSession } from '../lib/reachability';
import { NAV_ITEMS, type NavItem } from '../nav/config';

function pathMatchesGroup(pathname: string, item: NavItem): boolean {
  if (item.end) return pathname === item.to;
  if (item.to === '/') return pathname === '/';
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function NavGroup({ item }: { item: NavItem }) {
  const { pathname } = useLocation();
  const routeActive = pathMatchesGroup(pathname, item);
  const [expanded, setExpanded] = useState(routeActive);

  // Active child (or parent path) keeps the section expanded.
  useEffect(() => {
    if (routeActive) setExpanded(true);
  }, [routeActive, pathname]);

  if (!item.children?.length) {
    return (
      <NavLink
        to={item.to}
        end={item.end}
        className={({ isActive }) => (isActive ? 'active' : undefined)}
      >
        {item.label}
      </NavLink>
    );
  }

  const open = expanded;

  return (
    <div className={`nav-group${open ? ' open' : ''}`}>
      <div className="nav-parent">
        <button
          type="button"
          className={routeActive ? 'nav-parent-btn active' : 'nav-parent-btn'}
          aria-expanded={open}
          aria-controls={`nav-children-${item.to.replace(/\W+/g, '-')}`}
          onClick={() => setExpanded((v) => !v)}
        >
          {item.label}
          <span className="nav-chevron" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
        </button>
      </div>
      {open && (
        <div
          id={`nav-children-${item.to.replace(/\W+/g, '-')}`}
          className="nav-children"
          role="group"
          aria-label={`${item.label} sections`}
        >
          {item.children.map((child) => (
            <NavLink
              key={child.to}
              to={child.to}
              end={child.end}
              className={({ isActive }) =>
                isActive ? 'nav-child active' : 'nav-child'
              }
            >
              {child.label}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const [username, setUsername] = useState('');

  useEffect(() => {
    void fetch('/api/session', { cache: 'no-store', credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) return;
        const data: unknown = await res.json();
        if (
          data &&
          typeof data === 'object' &&
          'username' in data &&
          typeof data.username === 'string'
        ) {
          setUsername(data.username);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void pingSession();
    const t = window.setInterval(() => void pingSession(), 60_000);
    return () => window.clearInterval(t);
  }, []);

  async function onLogout() {
    try {
      await fetch('/api/logout', { method: 'POST', cache: 'no-store', credentials: 'same-origin' });
    } catch {
      // Leave the workspace even if the network call fails.
    }
    window.location.assign('/login');
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">Basis of Design</div>
          <div className="brand-sub">Site &amp; cluster workspace</div>
        </div>
        <nav className="nav">
          {NAV_ITEMS.map((item) => (
            <NavGroup key={item.to} item={item} />
          ))}
        </nav>
        <div className="nav-session">
          {username ? <div className="nav-user">Signed in as {username}</div> : null}
          <button type="button" className="nav-logout" onClick={() => void onLogout()}>
            Log out
          </button>
          <NavLink
            to="/reachability"
            className={({ isActive }) => (isActive ? 'nav-reachability active' : 'nav-reachability')}
          >
            Reachability
          </NavLink>
        </div>
        <div className="sidebar-foot">
          <div>Site BoDs and catalog on this server</div>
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
