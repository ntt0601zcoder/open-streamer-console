import { type RefObject, useEffect } from 'react';

/** Keeps an .editor-savebar's height in --editor-savebar-h, which the page's scroll padding reads (editor.css): a focused control is never under the bar. */
export function useSaveBarHeight(bar: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = bar.current;
    if (el === null) return;
    const set = () => document.documentElement.style.setProperty('--editor-savebar-h', `${el.offsetHeight + 16}px`);
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--editor-savebar-h');
    };
  }, [bar]);
}
