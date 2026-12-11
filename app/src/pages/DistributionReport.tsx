import { Link, useParams } from 'react-router-dom';
import { useAppStore, useSiteSync } from '../hooks/useStore';
import { SaveToDrive } from '../components/SaveToDrive';
import { downloadBodDocument } from '../lib/bodDocx';
import { downloadDistributionFormat, type DistributionFormat } from '../lib/distributionDownload';
import {
  buildDistributionReport,
  type ReportPart,
} from '../lib/distributionReport';

function ReportPartView({ part }: { part: ReportPart }) {
  const heading = part.heading ? <h3 className="panel-subhead">{part.heading}</h3> : null;
  if (part.kind === 'prose') {
    return (
      <div>
        {heading}
        <p className="report-prose">{part.text}</p>
      </div>
    );
  }
  if (part.kind === 'table') {
    return (
      <div>
        {heading}
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                {part.headers.map((header) => (
                  <th key={header}>{header}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {part.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  return (
    <div>
      {heading}
      <dl className="report-fields">
        {part.fields.map((field) => (
          <div key={field.label}>
            <dt>{field.label}</dt>
            <dd>{field.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function DistributionReport() {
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

  const templateName = store.templates.find((row) => row.id === site.templateId)?.name;
  const rack = store.rackMatrices.find((row) => row.siteBodId === site.id);
  const report = buildDistributionReport(site, {
    templateName,
    rack,
    standards: store.standards,
    catalog: store.catalog,
  });

  return (
    <div className="distribution-report" id="distribution-report">
      <div className="page-header">
        <div>
          <p className="breadcrumb">
            <Link to={`/sites/${site.id}`}>{site.name || site.siteCode || 'Site BoD'}</Link>
            <span aria-hidden="true"> / </span>
            <span>Distribution report</span>
          </p>
          <h1>Distribution report</h1>
          <p className="lede">{report.intro}</p>
        </div>
        <div className="actions no-print">
          <select
            className="download-format"
            aria-label="Download distribution report"
            value=""
            onChange={(event) => {
              const format = event.target.value;
              if (format !== 'pdf' && format !== 'docx' && format !== 'md') return;
              const full = buildDistributionReport(site, {
                templateName,
                rack,
                standards: store.standards,
                catalog: store.catalog,
                keepEmpty: true,
              });
              void downloadDistributionFormat(full, format as DistributionFormat).catch((err) => {
                alert(err instanceof Error ? err.message : 'Could not download the distribution report');
              });
            }}
          >
            <option value="">Download</option>
            <option value="pdf">PDF</option>
            <option value="docx">Word</option>
            <option value="md">Markdown</option>
          </select>
          <button
            type="button"
            className="btn"
            onClick={() => {
              void downloadBodDocument(site, rack).catch((err) => {
                alert(err instanceof Error ? err.message : 'Could not build the BoD document');
              });
            }}
          >
            BoD document
          </button>
          <SaveToDrive
            site={site}
            rack={rack}
            standards={store.standards}
            catalog={store.catalog}
            templateName={templateName}
          />
          <button type="button" className="btn" onClick={() => window.print()}>
            Print / Save PDF
          </button>
          <Link className="btn" to={`/sites/${site.id}`}>
            Back to site BoD
          </Link>
        </div>
      </div>

      {report.sections.map((section) => (
        <section className="panel" key={section.heading}>
          <h2>{section.heading}</h2>
          {section.parts.map((part, index) => (
            <ReportPartView key={`${section.heading}-${index}`} part={part} />
          ))}
        </section>
      ))}
    </div>
  );
}
