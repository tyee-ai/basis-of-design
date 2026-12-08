import { useState } from 'react';
import type { FormEvent } from 'react';
import { useStoreActions } from '../hooks/useStore';
import type { SiteBod } from '../types/models';

/** Rename the saved project name. Stored files for this site lose the previous name. */
export function RenameSite({
  id,
  name,
  onRenamed,
}: {
  id: string;
  name: string;
  onRenamed?: (site: SiteBod) => void;
}) {
  const actions = useStoreActions();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(name);
  const [busy, setBusy] = useState(false);
  const label = name.trim() || 'this site BoD';

  if (!open) {
    return (
      <button
        type="button"
        className="btn"
        onClick={() => {
          setValue(name);
          setOpen(true);
        }}
      >
        Rename
      </button>
    );
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const next = value.trim();
    if (!next || busy) return;
    setBusy(true);
    void actions
      .renameSiteBod(id, next)
      .then((saved) => {
        setOpen(false);
        onRenamed?.(saved);
      })
      .catch((err: unknown) => {
        alert(err instanceof Error ? err.message : 'Could not rename site BoD');
      })
      .finally(() => setBusy(false));
  }

  return (
    <form className="rename-site" onSubmit={onSubmit}>
      <input
        aria-label={`New project name for ${label}`}
        value={value}
        autoFocus
        required
        disabled={busy}
        onChange={(event) => setValue(event.target.value)}
      />
      <button type="submit" className="btn btn-primary" disabled={busy || !value.trim()}>
        {busy ? 'Saving…' : 'Save name'}
      </button>
      <button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}
