import { startIdleTimer } from '../api/idle';
import { currentSession } from '../api/session';
import { readPrefs, subscribePrefs } from '../lib/prefs';

/**
 * The one running idle timer (R-CN7). The app starts it on every sign-in
 * and stops it on sign-out. A change of the setting, in this tab or another,
 * starts it again, counting from now. startIdleTimer reads the stored
 * minutes and does nothing at Off.
 */
let stop: (() => void) | null = null;

/** Stops any running timer, then starts one from the stored setting if signed in; fresh counts from now. */
function start(fresh: boolean): void {
  stopIdle();
  if (currentSession() === null) return;
  const minutes = readPrefs().idleMinutes;
  const stopTimer = startIdleTimer(fresh);
  const off = subscribePrefs(() => {
    if (readPrefs().idleMinutes !== minutes) start(true);
  });
  stop = () => {
    off();
    stopTimer();
  };
}

/** Starts the timer for the session just signed in. */
export function startIdle(): void {
  start(false);
}

/** Starts the timer again after its setting changed. */
export function restartIdle(): void {
  start(true);
}

export function stopIdle(): void {
  stop?.();
  stop = null;
}
