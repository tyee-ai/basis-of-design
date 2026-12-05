import { Link, useParams } from 'react-router-dom';
import { useAppStore, useSiteSync } from '../hooks/useStore';
import {
  buildPackage,
  downloadMarkdown,
  type PackageId,
} from '../lib/packages';
import { evaluateSite } from '../lib/engineering';

const COPY: Record<PackageId, string> = {
  facility: 'Electrical, mechanical, and space from the power, cooling, and rack data on this site.',
  network: 'Topology, IPAM, and connectivity from the North-South, East-West, and management inputs.',
  deployment: 'Rack, cable, test, and acceptance checklists for this site.',
  procurement: 'Bill of materials, quantities, and part numbers from the equipment catalog.',
};

export function SitePackage({ kind }: { kind: PackageId }) {
  const sync = useSiteSync();
  const { id } = useParams();
  const store = useAppStore();

  if (!sync.ready) return <div className="empty">Loading site BoDs…</div>;
  if (sync.error) return <div className="empty">{sync.error}</div>;

  const site = store.siteBods.find((row) => row.id === id);
  if (!site) {
    return (
      <div>
        <h1>Site BoD not found</h1>
        <p>
          <Link to="/sites">Back to site BoDs</Link>
        </p>
      </div>
    );
  }

  const rack = store.rackMatrices.find((row) => row.siteBodId === site.id);
  const pack = buildPackage(kind, site, store.standards, store.catalog, rack);
  const failures = evaluateSite(site, store.standards, store.catalog).failures;

  return (
    <div>
      <div className="page-header">
        <div>
          <p className="breadcrumb">
            <Link to={`/sites/${site.id}`}>{site.name || site.siteCode || 'Site BoD'}</Link>
            <span aria-hidden="true"> / </span>
            <span>{pack.title}</span>
          </p>
          <h1>{pack.title}</h1>
          <p className="lede">
            {pack.audience}. {COPY[kind]}
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => downloadMarkdown(pack.filename, pack.markdown)}
          >
            Download
          </button>
          <Link className="btn" to={`/sites/${site.id}`}>
            Back to site BoD
          </Link>
        </div>
      </div>

      {failures.length > 0 && (
        <div className="banner warn">
          This saved record still fails {failures.length} engineering{' '}
          {failures.length === 1 ? 'check' : 'checks'}. The package is generated
          anyway so the gaps are visible.
        </div>
      )}

      {pack.sections.map((section) => (
        <section className="panel" key={section.heading}>
          <h2>{section.heading}</h2>
          {section.blocks.map((block, index) => {
            if (block.kind === 'p') {
              return <p key={index}>{block.text}</p>;
            }
            if (block.kind === 'list') {
              return (
                <ul className="check-list" key={index}>
                  {(block.items ?? []).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              );
            }
            return (
              <div className="table-wrap" key={index}>
                <table className="data">
                  <thead>
                    <tr>
                      {(block.headers ?? []).map((header) => (
                        <th key={header}>{header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(block.rows ?? []).map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
