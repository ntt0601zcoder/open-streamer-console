/**
 * One IntersectionObserver per rootMargin for the whole page, shared by
 * every element that asks whether it is on screen (a list of 1000 rows
 * makes one observer, not 1000). Entries reach their element's callback
 * through a WeakMap; an observer that watches nothing is disconnected and
 * dropped, and the next watch makes a new one.
 */

interface Shared {
  io: IntersectionObserver;
  watchers: WeakMap<Element, (visible: boolean) => void>;
  count: number;
}

const shared = new Map<string, Shared>();

/**
 * Watches el on the page's observer for rootMargin (default '120px 0px':
 * a little before it scrolls into view) and calls onChange with whether it
 * is on screen; returns the unwatch. Without IntersectionObserver it
 * watches nothing. An element has one watcher: a second watch of el takes
 * it over (the first's unwatch then does nothing), and gets no entry of
 * its own until el next crosses the margin.
 */
export function observeVisible(
  el: Element,
  onChange: (visible: boolean) => void,
  rootMargin = '120px 0px',
): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => {};
  let s = shared.get(rootMargin);
  if (s === undefined) {
    const watchers = new WeakMap<Element, (visible: boolean) => void>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) watchers.get(e.target)?.(e.isIntersecting);
      },
      { rootMargin },
    );
    s = { io, watchers, count: 0 };
    shared.set(rootMargin, s);
  }
  const mine = s;
  if (!mine.watchers.has(el)) mine.count++;
  mine.watchers.set(el, onChange);
  mine.io.observe(el);
  return () => {
    // Only this watch's own callback goes: twice, or after another watch of el took over, is a no-op.
    if (mine.watchers.get(el) !== onChange) return;
    mine.watchers.delete(el);
    mine.io.unobserve(el);
    mine.count--;
    if (mine.count === 0) {
      mine.io.disconnect();
      if (shared.get(rootMargin) === mine) shared.delete(rootMargin);
    }
  };
}
