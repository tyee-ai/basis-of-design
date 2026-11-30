import { Link, useParams } from 'react-router-dom';
import { marked } from 'marked';
import { useMemo } from 'react';
import { getModuleContent } from '../content/moduleCatalog';
import { useAppStore } from '../hooks/useStore';

marked.setOptions({ gfm: true, breaks: false });

export function ModuleView() {
  const { id, moduleId } = useParams();
  const { templates } = useAppStore();
  const template = templates.find((t) => t.id === id);
  const moduleMeta = template?.modules.find((m) => m.id === moduleId);
  const content = moduleId ? getModuleContent(moduleId) : undefined;

  const html = useMemo(() => {
    if (!content) return '';
    return marked.parse(content.markdown, { async: false }) as string;
  }, [content]);

  if (!template) {
    return (
      <div>
        <h1>Template not found</h1>
        <p>
          <Link to="/templates">Back to templates</Link>
        </p>
      </div>
    );
  }

  if (!content || !moduleMeta) {
    return (
      <div>
        <h1>Module not found</h1>
        <p>
          <Link to={`/templates/${template.id}`}>Back to {template.name}</Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>{moduleMeta.name}</h1>
          <p className="lede">{moduleMeta.description}</p>
        </div>
        <div className="actions">
          <Link className="btn" to={`/templates/${template.id}`}>
            Template modules
          </Link>
          {content.docxHref && (
            <a className="btn btn-primary" href={content.docxHref} download>
              Download docx
            </a>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-meta">
          Source: <span className="mono">{content.sourcePath}</span>
          {content.docxLabel ? (
            <>
              {' '}
              · Reference:{' '}
              <a href={content.docxHref}>
                <span className="mono">{content.docxLabel}</span>
              </a>
            </>
          ) : null}
          {moduleMeta.stub ? (
            <>
              {' '}
              · <span className="badge stub">Stub</span>
            </>
          ) : null}
        </div>
        <article
          className="md-body"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
}
