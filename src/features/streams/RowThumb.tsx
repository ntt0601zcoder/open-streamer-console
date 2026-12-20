import { type JSX, useEffect, useRef, useState } from 'react';
import { ApiError, apiBlob } from '../../api/client';
import { currentSession, onSession } from '../../api/session';
import { Icon } from '../../ui/icons';
import { observeVisible } from '../../ui/visibleObserver';

/** How often a row on screen reads its stream's thumbnail again. */
export const ROW_THUMB_MS = 60_000;
/** The longest wait between reads of a stream that answers 404 (it makes no shot). */
export const ROW_THUMB_MAX_MS = 600_000;

/** The wait before the next read after misses 404s in a row: ROW_THUMB_MS doubled per miss, at most ROW_THUMB_MAX_MS. */
export function thumbDelay(misses: number): number {
  return Math.min(ROW_THUMB_MS * 2 ** misses, ROW_THUMB_MAX_MS);
}

// The 404s in a row of each stream on each server, and when the last one's read started.
// Module-level, so a row re-rendered (a filter, a sort, the grid) keeps its wait; a sign-out forgets it.
const backoff = new Map<string, { misses: number; at: number }>();
onSession((s) => {
  if (s === null) backoff.clear();
});
const keyOf = (name: string) => `${currentSession()?.server.url ?? ''}\n${name}`;

const pageVisible = () => document.visibilityState === 'visible';

/**
 * A stream's thumbnail in the Streams list: 64×36 (size card: the width
 * of a grid card, 16:9), decorative (the row's or card's link names the
 * stream), or a placeholder with the streams icon.
 *
 * A list can hold 1000 streams, so a row reads its shot only while it is
 * on screen (the page's one IntersectionObserver, observeVisible) and the
 * tab is visible, and again every ROW_THUMB_MS while both hold. Without
 * IntersectionObserver it reads nothing. A 404 (no shot yet, or the stream
 * makes none) is the placeholder, and each 404 in a row doubles the wait
 * (thumbDelay, up to ROW_THUMB_MAX_MS), kept across remounts until a shot
 * or a sign-out. Each replaced object URL is revoked, and unmounting aborts
 * the read in flight and revokes the last one.
 */
export function RowThumb({ name, size = 'row' }: { name: string; size?: 'row' | 'card' }): JSX.Element {
  const box = useRef<HTMLSpanElement | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  const [visible, setVisible] = useState(pageVisible);
  const [url, setUrl] = useState<string | null>(null);
  // The current object URL and when the next read is due (0: at once), across runs of the read effect.
  // A read aborted mid-flight (the row scrolled away, the tab was hidden) does not count, so it is read again at once.
  const shot = useRef<{ url: string | null; due: number }>({ url: null, due: 0 });

  useEffect(() => {
    const el = box.current;
    if (el === null) return;
    return observeVisible(el, setOnScreen);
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
    const key = keyOf(name);
    const load = async () => {
      const started = Date.now();
      let delay = ROW_THUMB_MS;
      try {
        const blob = await apiBlob(`/api/v1/streams/${encodeURIComponent(name)}/thumbnail.jpg`, ac.signal);
        if (ac.signal.aborted) return;
        const next = URL.createObjectURL(blob);
        if (shot.current.url !== null) URL.revokeObjectURL(shot.current.url);
        shot.current.url = next;
        setUrl(next);
        backoff.delete(key);
      } catch (err) {
        if (ac.signal.aborted) return;
        // No shot: the placeholder, and a longer wait each time. Any other failure keeps the last shot, if
        // there is one, and ROW_THUMB_MS.
        if (err instanceof ApiError && err.status === 404) {
          const misses = (backoff.get(key)?.misses ?? 0) + 1;
          backoff.set(key, { misses, at: started });
          delay = thumbDelay(misses);
          if (shot.current.url !== null) {
            URL.revokeObjectURL(shot.current.url);
            shot.current.url = null;
            setUrl(null);
          }
        }
      }
      if (ac.signal.aborted) return;
      shot.current.due = started + delay;
      timer = setTimeout(() => void load(), delay);
    };
    // Back on screen, back on the tab, or remounted: read at once if the last read is stale, else when it is due.
    const missed = backoff.get(key);
    const due = Math.max(shot.current.due, missed === undefined ? 0 : missed.at + thumbDelay(missed.misses));
    const wait = due - Date.now();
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
