import { startIdleTimer } from '../api/idle';
import { currentSession } from '../api/session';

/**
 * The one running idle timer (R-CN7). The app restarts it on every
 * sign-in and stops it on sign-out; Settings restarts it when the setting
 * changes. startIdleTimer reads the stored minutes and does nothing at Off.
 */
let stop: (() => void) | null = null;

/** Stops any running timer, then starts one from the stored setting if signed in. */
export function restartIdle(): void {
  stopIdle();
  if (currentSession() !== null) stop = startIdleTimer();
}

export function stopIdle(): void {
  stop?.();
  stop = null;
}
