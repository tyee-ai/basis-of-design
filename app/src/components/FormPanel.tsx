import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/** Input panel. Starts collapsed. The heading toggles the body. */
export function FormPanel({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const pendingField = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const onInvalid = (event: Event) => {
      if (!(event.target instanceof HTMLElement) || !section.contains(event.target)) {
        return;
      }
      const form = event.target.closest('form');
      const firstInvalid = form?.querySelector(':invalid');
      if (firstInvalid && firstInvalid !== event.target) return;
      pendingField.current = event.target;
      setOpen(true);
    };
    section.addEventListener('invalid', onInvalid, true);
    return () => section.removeEventListener('invalid', onInvalid, true);
  }, []);

  useEffect(() => {
    const field = pendingField.current;
    if (!open || !field) return;
    pendingField.current = null;
    field.focus();
    if (
      field instanceof HTMLInputElement ||
      field instanceof HTMLSelectElement ||
      field instanceof HTMLTextAreaElement
    ) {
      field.reportValidity();
    }
  }, [open]);

  return (
    <section ref={sectionRef} className={`panel form-panel${open ? ' open' : ''}`}>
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
