import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { ApiError, apiBlob } from '../../api/client';
import { Icon } from '../../ui/icons';

/**
 * A decorative preview of an image asset (the control beside it names
 * the asset, so the image is alt=""). It is read with the session's
 * Authorization (an <img src> could not send it) and shown from an object
 * URL, on a checkerboard so a white or a black logo shows in either
 * theme. The URL is revoked and the read aborted on unmount and on a name
 * or version change. A 404, or fetch false (the asset list is off or
 * unreadable), shows the Assets icon and "Not in Assets"; another failure
 * says the preview could not be read.
 *
 * lazy (the Assets table) reads it only once it has come on screen
 * (IntersectionObserver; without one it reads nothing), and version (the
 * asset's ETag) reads it again after a replace.
 */
export function AssetPreview({
  name,
  size,
  fetch = true,
  lazy = false,
  version,
}: {
  name: string;
  size: number;
  fetch?: boolean;
  lazy?: boolean;
  version?: string;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [seen, setSeen] = useState(!lazy);
  const [shown, setShown] = useState<{ name: string; url: string } | null>(null);
  const [failed, setFailed] = useState<{ name: string; missing: boolean } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (seen || el === null || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: '120px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);

  useEffect(() => {
    if (!fetch || !seen || name === '') return;
    // version is read only to read the asset again after a replace.
    void version;
    const ac = new AbortController();
    let url: string | null = null;
    apiBlob(`/api/v1/assets/${encodeURIComponent(name)}`, ac.signal)
      .then((blob) => {
        if (ac.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setShown({ name, url });
      })
      .catch((err: unknown) => {
        if (ac.signal.aborted) return;
        setFailed({ name, missing: err instanceof ApiError && err.status === 404 });
      });
    return () => {
      ac.abort();
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [name, fetch, seen, version]);

  const style = { '--asset-preview-size': `${size}px` } as CSSProperties;
  const ok = fetch && shown !== null && shown.name === name;
  const fail = failed !== null && failed.name === name ? failed : null;
  const missing = !fetch || fail?.missing === true;
  return (
    <div
      ref={box}
      className="asset-preview"
      style={style}
      data-state={ok ? 'ok' : missing ? 'missing' : fail ? 'error' : 'loading'}
    >
      {ok ? (
        <img src={shown.url} alt="" />
      ) : missing || fail !== null ? (
        <span className="asset-preview-empty">
          <Icon name="assets" size={20} />
          {missing ? 'Not in Assets' : 'No preview'}
        </span>
      ) : null}
    </div>
  );
}
