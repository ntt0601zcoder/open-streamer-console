import { readPrefs } from '../lib/prefs';
import { activityHeld, onActivityReleased } from './activity';
import { shareActivity, sharedActivity, signOut } from './session';

/**
 * Idle sign-out (R-CN7, I-6): off by default. With prefs.idleMinutes set,
 * that many minutes with no pointer, key or wheel input sign out with
 * 'idle'. It is a main-thread setTimeout, created after the console starts
 * (so after Playwright's clock.install), never in a Worker (R4-4). No test
 * hook ships (R3-3).
 *
 * The time of the last input is kept as Date.now(), and every input, every
 * firing of the timer and every visibilitychange first checks it. A
 * browser's timers pause while the machine sleeps, so a timer alone would
 * let the first input after a night asleep re-arm a session that should
 * have ended; the wall clock does not pause. An upload in flight
 * (activity.ts) counts as input until it ends.
 *
 * Every tab on a kept session counts together: each writes its inputs to
 * the session's entry, at most every SHARE_MS, and asks the entry before it
 * signs out. The entry stays with the browser closed, so the count goes on
 * over a reload; one past the limit is never resumed (sessionStore's endOf).
 */
const INPUT = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
/** The least time between two writes of this tab's activity for the others. */
export const SHARE_MS = 5_000;
/** How often the timer looks: an upload in flight must tell the other tabs well within the least limit. */
export const BEAT_MS = 60_000;

/**
 * Starts the timer from the stored setting; returns its stop. It counts from
 * the last activity in any tab, or, with fresh (the setting was just
 * changed, so nobody recorded any before), from now.
 */
export function startIdleTimer(fresh = false): () => void {
  const minutes = readPrefs().idleMinutes;
  if (minutes === 0) return () => {};
  const ms = minutes * 60_000;
  let last = fresh ? Date.now() : (sharedActivity() ?? Date.now());
  let shared = last;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let offReleased = () => {};
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    for (const e of INPUT) window.removeEventListener(e, arm, true);
    document.removeEventListener('visibilitychange', check);
    offReleased();
  };
  /** Notes activity in this tab now, and tells the other tabs unless it just did. */
  function active() {
    last = Date.now();
    if (last - shared < SHARE_MS && last >= shared) return;
    shared = last;
    shareActivity(last);
  }
  /** Signs out when ms have passed since the last input in any tab; says whether it did. */
  function expired(): boolean {
    if (stopped) return true;
    if (activityHeld()) {
      active();
      return false;
    }
    if (Date.now() - last < ms) return false;
    last = Math.max(last, sharedActivity() ?? last);
    if (Date.now() - last < ms) return false;
    stop();
    signOut('idle');
    return true;
  }
  /** Sets the timer for what is left of ms since the last input, or BEAT_MS. */
  function rearm() {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(fire, Math.min(BEAT_MS, Math.max(0, ms - (Date.now() - last))));
  }
  function fire() {
    timer = undefined;
    if (!expired()) rearm();
  }
  /** An input: checked first, so the first input after a sleep past ms signs out. */
  function arm() {
    if (expired()) return;
    active();
    if (timer === undefined) rearm();
  }
  function check() {
    if (!expired()) rearm();
  }
  for (const e of INPUT) window.addEventListener(e, arm, { capture: true, passive: true });
  document.addEventListener('visibilitychange', check);
  offReleased = onActivityReleased(() => {
    if (stopped) return;
    active();
    rearm();
  });
  if (fresh) shareActivity(last);
  rearm();
  return stop;
}
