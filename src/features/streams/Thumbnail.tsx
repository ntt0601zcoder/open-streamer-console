import { useEffect, useState } from 'react';
import { ApiError, apiBlob } from '../../api/client';

/** The shortest wait between two reads of the shot, whatever the stream's interval. */
export const THUMB_MIN_MS = 5_000;

/**
 * The stream's latest thumbnail. It is read with the session's
 * Authorization (an <img src> could not send it), shown from an object
 * URL, and read again every interval while the tab is visible. Each
 * replaced URL is revoked, and the last one on unmount.
 */
export function Thumbnail({ name, intervalSec }: { name: string; intervalSec: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'none' | 'error' | 'ok'>('loading');

  useEffect(() => {
    const ac = new AbortController();
    let current: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const every = Math.max(intervalSec * 1000, THUMB_MIN_MS);

    const load = async () => {
      if (!document.hidden) {
        try {
          const blob = await apiBlob(`/api/v1/streams/${encodeURIComponent(name)}/thumbnail.jpg`, ac.signal);
          if (ac.signal.aborted) return;
          const next = URL.createObjectURL(blob);
          if (current !== null) URL.revokeObjectURL(current);
          current = next;
          setUrl(next);
          setState('ok');
        } catch (err) {
          if (ac.signal.aborted) return;
          if (current === null) setState(err instanceof ApiError && err.status === 404 ? 'none' : 'error');
        }
      }
      if (!ac.signal.aborted) timer = setTimeout(() => void load(), every);
    };
    void load();

    return () => {
      ac.abort();
      if (timer !== undefined) clearTimeout(timer);
      if (current !== null) URL.revokeObjectURL(current);
    };
  }, [name, intervalSec]);

  return (
    <figure className="thumb">
      {state === 'ok' && url !== null ? (
        <img src={url} alt={`The latest thumbnail of ${name}`} />
      ) : (
        <div className="thumb-empty">
          {state === 'loading'
            ? 'Reading the thumbnail…'
            : state === 'none'
              ? 'No thumbnail yet.'
              : 'The thumbnail could not be read.'}
        </div>
      )}
    </figure>
  );
}
