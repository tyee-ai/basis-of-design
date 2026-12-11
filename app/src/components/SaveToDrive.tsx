import { useEffect, useState } from 'react';
import {
  DriveSaveError,
  buildSiteDriveFiles,
  cachedGoogleClientId,
  googleDriveSetupMessage,
  googleSignInLoadMessage,
  prepareGoogleDrive,
  requestGoogleSignIn,
  uploadDriveFiles,
  type SavedDriveFile,
} from '../lib/googleDrive';
import type { CatalogItem, ProjectStandards, RackTypeMatrix, SiteBod } from '../types/models';

const SAVED =
  'Saved to the Basis of Design folder in the Google account you just signed in with. Share that folder with anyone else who needs the files.';

type Ready = 'loading' | 'ready' | 'unconfigured' | 'unavailable';

/**
 * Uploads the Word BoD and the distribution report PDF.
 * Google asks the person who clicks to choose an account and sign in first.
 */
export function SaveToDrive({
  site,
  rack,
  standards,
  catalog,
  templateName,
}: {
  site: SiteBod;
  rack?: RackTypeMatrix;
  standards: ProjectStandards;
  catalog: CatalogItem[];
  templateName?: string;
}) {
  const [ready, setReady] = useState<Ready>('loading');
  const [setupError, setSetupError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [links, setLinks] = useState<SavedDriveFile[]>([]);

  useEffect(() => {
    let live = true;
    void prepareGoogleDrive()
      .then((state) => {
        if (live) setReady(state);
      })
      .catch((err: unknown) => {
        if (!live) return;
        setSetupError(err instanceof Error ? err.message : 'Could not start Google sign-in.');
        setReady('unavailable');
      });
    return () => {
      live = false;
    };
  }, []);

  function onClick() {
    if (busy) return;
    if (ready === 'loading') {
      setMessage('Google sign-in is still loading. Try again in a moment.');
      setLinks([]);
      return;
    }
    if (ready === 'unconfigured') {
      setMessage(googleDriveSetupMessage());
      setLinks([]);
      return;
    }
    if (ready !== 'ready') {
      setMessage(setupError || googleSignInLoadMessage());
      setLinks([]);
      return;
    }
    const clientId = cachedGoogleClientId();
    if (!clientId) {
      setMessage(googleDriveSetupMessage());
      setLinks([]);
      return;
    }
    setBusy(true);
    setMessage(null);
    setLinks([]);
    // Start the Google window in this click, before the documents are built.
    const signedIn = requestGoogleSignIn(clientId);
    void signedIn
      .then(async (token) => {
        const files = await buildSiteDriveFiles(site, rack, standards, catalog, templateName);
        return uploadDriveFiles(token, files);
      })
      .then((saved) => {
        setLinks(saved);
        setMessage(SAVED);
      })
      .catch((err: unknown) => {
        if (err instanceof DriveSaveError) setLinks(err.saved);
        setMessage(err instanceof Error ? err.message : 'Could not save to Google Drive.');
      })
      .finally(() => setBusy(false));
  }

  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={busy}
        title="Google asks you to sign in. The Word BoD and the distribution report are saved to that account."
        aria-label="Save the BoD document and distribution report to Google Drive"
        onClick={onClick}
      >
        {busy ? 'Saving to Google Drive…' : 'Save to Google Drive'}
      </button>
      {message ? (
        <div className="drive-save-status" role="status">
          <p>{message}</p>
          {links.length > 0 ? (
            <ul className="drive-save-links">
              {links.map((link) => (
                <li key={link.url}>
                  <a href={link.url} target="_blank" rel="noopener noreferrer">
                    {link.name}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
