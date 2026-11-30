import { useEffect, useState } from 'react';
import { formatBuildTime } from '../lib/buildInfo';
import {
  fetchReachability,
  pingSession,
  type ReachabilityPayload,
} from '../lib/reachability';

function fmtTs(epoch: number | null | undefined): string {
  if (!epoch) return '—';
  return new Date(epoch * 1000).toLocaleString();
}

export function Reachability() {
  const [data, setData] = useState<ReachabilityPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    await pingSession();
    const payload = await fetchReachability();
    if (!payload) {
      setError(
        'Reachability API unavailable. Use the Docker/nginx deploy (LAN) so /api/reachability is proxied.',
      );
      setData(null);
    } else {
      setError(null);
      setData(payload);
    }
    setLoading(false);
  }

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => void refresh(), 15000);
    return () => window.clearInterval(t);
  }, []);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Reachability</h1>
          <p className="lede">
            LAN debug view: browser sessions and source IPs hitting this host
            (nginx access log + ping). Safe for home-lab use — not an auth
            system.
          </p>
        </div>
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="panel">
          <p style={{ margin: 0, color: 'var(--warn)' }}>{error}</p>
          <p className="panel-meta" style={{ marginTop: '0.5rem', marginBottom: 0 }}>
            Local <span className="mono">npm run dev</span> has no status
            sidecar. Rebuild with{' '}
            <span className="mono">docker compose up --build -d</span>.
          </p>
        </div>
      )}

      {data && (
        <>
          <div className="panel">
            <h2>Summary</h2>
            <div className="grid-3">
              <div className="field">
                <label>Active sessions (~15 min)</label>
                <div className="mono" style={{ fontSize: '1.25rem' }}>
                  {data.activeSessionCount}
                </div>
              </div>
              <div className="field">
                <label>Sessions tracked</label>
                <div className="mono" style={{ fontSize: '1.25rem' }}>
                  {data.sessionCount}
                </div>
              </div>
              <div className="field">
                <label>Unique source IPs</label>
                <div className="mono" style={{ fontSize: '1.25rem' }}>
                  {data.uniqueIpCount}
                </div>
              </div>
              <div className="field span-3">
                <label>Server build time</label>
                <div>
                  {formatBuildTime(data.buildTime)}{' '}
                  <span className="mono" style={{ color: 'var(--ink-muted)' }}>
                    ({data.buildTime})
                  </span>
                </div>
              </div>
            </div>
            {loading && (
              <p className="panel-meta" style={{ marginBottom: 0 }}>
                Refreshing…
              </p>
            )}
          </div>

          <div className="panel">
            <h2>Source IPs</h2>
            <p className="panel-meta">
              Combined from nginx access log and browser pings (
              <span className="mono">X-Real-IP</span>).
            </p>
            {data.sourceIps.length === 0 ? (
              <div className="empty">No IPs recorded yet.</div>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>IP</th>
                      <th>Access log hits</th>
                      <th>Ping hits</th>
                      <th>Sessions</th>
                      <th>Last ping</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sourceIps.map((row) => (
                      <tr key={row.ip}>
                        <td className="mono">{row.ip}</td>
                        <td>{row.accessLogHits}</td>
                        <td>{row.pingHits}</td>
                        <td>{row.sessionCount}</td>
                        <td>{fmtTs(row.lastSeen)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="panel">
            <h2>Browser sessions</h2>
            <p className="panel-meta">
              Tab-scoped IDs in <span className="mono">sessionStorage</span>;
              expire after 8 hours idle.
            </p>
            {data.sessions.length === 0 ? (
              <div className="empty">No sessions yet — open the app from another device.</div>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Session</th>
                      <th>IP</th>
                      <th>Hits</th>
                      <th>First</th>
                      <th>Last</th>
                      <th>Active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sessions.map((s) => (
                      <tr key={s.sessionId}>
                        <td className="mono">{s.sessionId.slice(0, 8)}…</td>
                        <td className="mono">{s.ip}</td>
                        <td>{s.hits}</td>
                        <td>{fmtTs(s.firstSeen)}</td>
                        <td>{fmtTs(s.lastSeen)}</td>
                        <td>
                          {s.active ? (
                            <span className="badge">Active</span>
                          ) : (
                            <span className="badge stub">Idle</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
