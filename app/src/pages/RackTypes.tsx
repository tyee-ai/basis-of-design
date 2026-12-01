import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { emptyRackMatrix } from '../data/seed';
import { useAppStore, useSiteSync, useStoreActions } from '../hooks/useStore';
import { Toast } from '../components/Toast';
import {
  RACK_METRICS,
  RACK_ROLES,
  type RackMetric,
  type RackRole,
  type RackTypeMatrix,
} from '../types/models';

function numericMetrics(): Set<RackMetric> {
  return new Set(
    RACK_METRICS.filter((m) => m.key !== 'feedTopology').map((m) => m.key),
  );
}

function sumRow(
  matrix: RackTypeMatrix,
  metric: RackMetric,
): number | '' {
  if (metric === 'feedTopology' || metric === 'powerFactor') return '';
  let total = 0;
  let any = false;
  for (const role of RACK_ROLES) {
    const v = matrix.cells[metric]?.[role.key];
    if (v === undefined || v === '') continue;
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isNaN(n)) {
      total += n;
      any = true;
    }
  }
  return any ? total : '';
}

export function RackTypes() {
  const [params, setParams] = useSearchParams();
  const store = useAppStore();
  const sync = useSiteSync();
  const actions = useStoreActions();
  const siteParam = params.get('site') ?? '';
  const selectedId =
    siteParam || store.siteBods[0]?.id || '';

  const site = store.siteBods.find((s) => s.id === selectedId);

  const persisted = useMemo(
    () =>
      selectedId
        ? store.rackMatrices.find((m) => m.siteBodId === selectedId)
        : undefined,
    [store.rackMatrices, selectedId],
  );

  const [matrix, setMatrix] = useState<RackTypeMatrix | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const nums = numericMetrics();

  useEffect(() => {
    if (!selectedId || !site) {
      setMatrix(null);
      return;
    }
    if (persisted) {
      setMatrix(structuredClone(persisted));
    } else {
      setMatrix(
        emptyRackMatrix(
          selectedId,
          site.siteCode || site.name,
          site.gpuFamily,
        ),
      );
    }
  }, [selectedId, site, persisted]);

  function setCell(metric: RackMetric, role: RackRole, raw: string) {
    setMatrix((m) => {
      if (!m) return m;
      const next = structuredClone(m);
      const value =
        nums.has(metric) && raw !== ''
          ? Number(raw)
          : raw;
      next.cells[metric] = {
        ...next.cells[metric],
        [role]: value,
      };
      return next;
    });
  }

  async function save() {
    if (!matrix) return;
    try {
      const saved = await actions.saveRackMatrix({
        ...matrix,
        siteLabel: site?.siteCode || site?.name || matrix.siteLabel,
        gpuFamilyLabel: site?.gpuFamily || matrix.gpuFamilyLabel,
      });
      setMatrix(structuredClone(saved));
      setToast('Rack type matrix saved');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not save rack matrix');
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Rack types table</h1>
          <p className="lede">
            Hall-level rack-type summary matrix (foundation §3 / RACK_TYPE_BoD).
            Columns are rack roles; rows are planning parameters.
          </p>
        </div>
        <div className="actions">
          {site && (
            <Link className="btn" to={`/sites/${site.id}`}>
              Open site BoD
            </Link>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={!matrix}
            onClick={save}
          >
            Save matrix
          </button>
        </div>
      </div>

      {!sync.ready ? (
        <div className="empty">Loading site BoDs…</div>
      ) : sync.error ? (
        <div className="empty">{sync.error}</div>
      ) : store.siteBods.length === 0 ? (
        <div className="empty">
          Create a site BoD first to edit its rack-type matrix.{' '}
          <Link to="/sites/new">Create site BoD</Link>
        </div>
      ) : (
        <>
          <div className="panel" style={{ marginBottom: '1rem' }}>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="siteSelect">Data center / cluster</label>
                <select
                  id="siteSelect"
                  value={selectedId}
                  onChange={(e) => {
                    setParams(e.target.value ? { site: e.target.value } : {});
                  }}
                >
                  {store.siteBods.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.siteCode || s.name} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>GPU family column</label>
                <div
                  style={{
                    padding: '0.55rem 0.65rem',
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius)',
                    background: '#fff',
                  }}
                >
                  GPU ({site?.gpuFamily ?? '—'})
                </div>
              </div>
              <div className="field">
                <label>Shared hall fields</label>
                <div
                  style={{
                    padding: '0.55rem 0.65rem',
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius)',
                    background: '#fff',
                    fontSize: '0.85rem',
                    color: 'var(--ink-muted)',
                  }}
                >
                  Supply air, ASHRAE, envelope, voltage below table
                </div>
              </div>
            </div>
          </div>

          {matrix && (
            <>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Parameter</th>
                      {RACK_ROLES.map((r) => (
                        <th key={r.key}>
                          {r.key === 'gpu'
                            ? `GPU (${matrix.gpuFamilyLabel || '…'})`
                            : r.label}
                        </th>
                      ))}
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {RACK_METRICS.map((m) => (
                      <tr key={m.key}>
                        <td className="row-label">
                          {m.label}
                          {m.unit ? ` (${m.unit})` : ''}
                        </td>
                        {RACK_ROLES.map((r) => (
                          <td key={r.key}>
                            <input
                              value={matrix.cells[m.key]?.[r.key] ?? ''}
                              onChange={(e) =>
                                setCell(m.key, r.key, e.target.value)
                              }
                              inputMode={
                                nums.has(m.key) ? 'decimal' : 'text'
                              }
                            />
                          </td>
                        ))}
                        <td className="mono">
                          {sumRow(matrix, m.key) === ''
                            ? '—'
                            : sumRow(matrix, m.key)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="panel" style={{ marginTop: '1rem' }}>
                <h2>Shared hall parameters</h2>
                <div className="grid-3">
                  <div className="field span-2">
                    <label htmlFor="opBasis">Operational peak basis</label>
                    <input
                      id="opBasis"
                      value={matrix.operationalPeakBasis}
                      onChange={(e) =>
                        setMatrix({
                          ...matrix,
                          operationalPeakBasis: e.target.value,
                        })
                      }
                      placeholder="% of nameplate; state explicitly"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="ashrae">ASHRAE air class</label>
                    <input
                      id="ashrae"
                      value={matrix.ashraeClass}
                      onChange={(e) =>
                        setMatrix({ ...matrix, ashraeClass: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="sup">Target supply air (°C)</label>
                    <input
                      id="sup"
                      value={matrix.supplyAirC}
                      onChange={(e) =>
                        setMatrix({ ...matrix, supplyAirC: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="supMax">Max supply air (°C)</label>
                    <input
                      id="supMax"
                      value={matrix.supplyAirMaxC}
                      onChange={(e) =>
                        setMatrix({
                          ...matrix,
                          supplyAirMaxC: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="voltage">Voltage</label>
                    <input
                      id="voltage"
                      value={matrix.voltage}
                      onChange={(e) =>
                        setMatrix({ ...matrix, voltage: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="h">Height (mm)</label>
                    <input
                      id="h"
                      value={matrix.heightMm}
                      onChange={(e) =>
                        setMatrix({ ...matrix, heightMm: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="w">Width (mm)</label>
                    <input
                      id="w"
                      value={matrix.widthMm}
                      onChange={(e) =>
                        setMatrix({ ...matrix, widthMm: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="d">Depth (mm)</label>
                    <input
                      id="d"
                      value={matrix.depthMm}
                      onChange={(e) =>
                        setMatrix({ ...matrix, depthMm: e.target.value })
                      }
                    />
                  </div>
                </div>
              </div>
            </>
          )}
        </>
      )}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
