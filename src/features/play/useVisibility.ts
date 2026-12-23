import { useEffect, useState } from 'react';
import { HIDDEN_STOP_MS } from './live';

/**
 * Whether a player may run, by the page's visibility (issue
 * open-streamer#61). It is inactive until the page has been visible, so a
 * page opened in a background tab starts nothing. Once started, a short
 * hide keeps it running; hiddenMs hidden without a break turns it inactive
 * with pausedHidden, and the page's return resets both.
 */
export function useActiveWhileVisible(hiddenMs = HIDDEN_STOP_MS): { active: boolean; pausedHidden: boolean } {
  const [seen, setSeen] = useState(() => document.visibilityState === 'visible');
  const [pausedHidden, setPausedHidden] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let started = document.visibilityState === 'visible';
    const sync = () => {
      if (document.visibilityState === 'visible') {
        clearTimeout(timer);
        timer = undefined;
        started = true;
        setSeen(true);
        setPausedHidden(false);
      } else if (started && timer === undefined) {
        timer = setTimeout(() => setPausedHidden(true), hiddenMs);
      }
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      clearTimeout(timer);
    };
  }, [hiddenMs]);

  return { active: seen && !pausedHidden, pausedHidden };
}
