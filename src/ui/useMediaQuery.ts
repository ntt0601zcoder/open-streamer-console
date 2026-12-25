import { useCallback, useSyncExternalStore } from 'react';

/** The reader's system asks for no motion that isn't needed. */
export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** Whether query matches now, following its changes; false where the browser has no matchMedia. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof matchMedia !== 'function') return () => {};
      const m = matchMedia(query);
      m.addEventListener('change', onChange);
      return () => m.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => typeof matchMedia === 'function' && matchMedia(query).matches);
}
