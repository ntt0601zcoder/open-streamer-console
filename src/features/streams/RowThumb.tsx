import { type JSX, useEffect, useRef, useState } from 'react';
import { ApiError, apiBlob } from '../../api/client';
import { Icon } from '../../ui/icons';

/** How often a row on screen reads its stream's thumbnail again. */
export const ROW_THUMB_MS = 60_000;

const pageVisible = () => document.visibilityState === 'visible';

/**
 * A stream's thumbnail in the Streams list: 64×36 (size card: the width
 * of a grid card, 16:9), decorative (the row's or card's link names the
 * stream), or a placeholder with the streams icon.
 *
 * A list can hold 1000 streams, so a row reads its shot only while it is
 * on screen (IntersectionObserver) and the tab is visible, and again every
 * ROW_THUMB_MS while both hold. Without IntersectionObserver it reads
 * nothing. A 404 (no shot yet, or the stream makes none) is the
 * placeholder. Each replaced object URL is revoked, and unmounting aborts
 * the read in flight and revokes the last one.
 */
export function RowThumb({ name, size = 'row' }: { name: string; size?: 'row' | 'card' }): JSX.Element {
  const box = useRef<HTMLSpanElement | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  const [visible, setVisible] = useState(pageVisible);
  const [url, setUrl] = useState<string | null>(null);
  // The current object URL and the start of the last read that finished, across runs of the read effect.
  // A read aborted mid-flight (the row scrolled away, the tab was hidden) does not count, so it is read again at once.
  const shot = useRef<{ url: string | null; at: number }>({ url: null, at: 0 });

  useEffect(() => {
    const el = box.current;
    if (el === null || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.target === el) setOnScreen(e.isIntersecting);
      },
      { rootMargin: '120px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const sync = () => setVisible(pageVisible());
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  useEffect(() => {
    if (!onScreen || !visible) return;
    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const started = Date.now();
      try {
        const blob = await apiBlob(`/api/v1/streams/${encodeURIComponent(name)}/thumbnail.jpg`, ac.signal);
        if (ac.signal.aborted) return;
        const next = URL.createObjectURL(blob);
        if (shot.current.url !== null) URL.revokeObjectURL(shot.current.url);
        shot.current.url = next;
        setUrl(next);
      } catch (err) {
        if (ac.signal.aborted) return;
        // No shot: the placeholder. Any other failure keeps the last shot, if there is one.
        if (err instanceof ApiError && err.status === 404 && shot.current.url !== null) {
          URL.revokeObjectURL(shot.current.url);
          shot.current.url = null;
          setUrl(null);
        }
      }
      if (ac.signal.aborted) return;
      shot.current.at = started;
      timer = setTimeout(() => void load(), ROW_THUMB_MS);
    };
    // Back on screen, or back on the tab: read at once if the last read is stale, else when it would be.
    const wait = shot.current.at === 0 ? 0 : shot.current.at + ROW_THUMB_MS - Date.now();
    if (wait <= 0) void load();
    else timer = setTimeout(() => void load(), wait);
    return () => {
      ac.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [name, onScreen, visible]);

  // The last object URL goes with the row.
  useEffect(
    () => () => {
      if (shot.current.url !== null) URL.revokeObjectURL(shot.current.url);
      shot.current.url = null;
    },
    [],
  );

  return (
    <span
      ref={box}
      className={size === 'card' ? 'row-thumb row-thumb--card' : 'row-thumb'}
      data-name={name}
      data-state={url === null ? 'none' : 'shot'}
    >
      {url === null ? <Icon name="streams" /> : <img src={url} alt="" width={64} height={36} decoding="async" />}
    </span>
  );
}
