import { useState } from 'react';
import type { ReactNode } from 'react';

/** Input panel. The heading toggles the body, the same way a nav parent does. */
export function FormPanel({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className={`panel form-panel${open ? ' open' : ''}`}>
      <h2 className="form-panel-heading">
        <button
          type="button"
          className="form-panel-toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
        >
          <span>{title}</span>
          <span className="nav-chevron" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
        </button>
      </h2>
      <div id={id} className="form-panel-body" hidden={!open}>
        <p className="required-note">* indicates required input</p>
        {children}
      </div>
    </section>
  );
}
