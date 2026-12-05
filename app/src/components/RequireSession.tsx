import { useEffect, useState, type ReactNode } from 'react';
import { beginSiteHydration } from '../hooks/useStore';

function sendToLogin(): void {
  const here = `${window.location.pathname}${window.location.search}`;
  window.location.replace(`/login?next=${encodeURIComponent(here)}`);
}

/** Renders the workspace only after the server session cookie checks out. */
export function RequireSession({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    void fetch('/api/session', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => {
        if (!live) return;
        if (!res.ok) {
          sendToLogin();
          return;
        }
        beginSiteHydration();
        setReady(true);
      })
      .catch(() => {
        if (live) sendToLogin();
      });
    return () => {
      live = false;
    };
  }, []);

  if (!ready) {
    return (
      <div className="session-gate">
        <p>Checking session…</p>
      </div>
    );
  }
  return children;
}
