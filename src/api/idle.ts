import { readPrefs } from '../lib/prefs';
import { activityHeld, onActivityReleased } from './activity';
import { signOut } from './session';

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
 */
const INPUT = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

/** Starts the timer from the stored setting; returns its stop. */
export function startIdleTimer(): () => void {
  const minutes = readPrefs().idleMinutes;
  if (minutes === 0) return () => {};
  const ms = minutes * 60_000;
  let last = Date.now();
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
  /** Signs out when ms have passed since the last input; says whether it did. */
  function expired(): boolean {
    if (stopped) return true;
    if (activityHeld()) {
      last = Date.now();
      return false;
    }
    if (Date.now() - last < ms) return false;
    stop();
    signOut('idle');
    return true;
  }
  /** Sets the timer for what is left of ms since the last input. */
  function rearm() {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(fire, Math.max(0, ms - (Date.now() - last)));
  }
  function fire() {
    timer = undefined;
    if (!expired()) rearm();
  }
  /** An input: checked first, so the first input after a sleep past ms signs out. */
  function arm() {
    if (expired()) return;
    last = Date.now();
    if (timer === undefined) rearm();
  }
  function check() {
    if (!expired()) rearm();
  }
  for (const e of INPUT) window.addEventListener(e, arm, { capture: true, passive: true });
  document.addEventListener('visibilitychange', check);
  offReleased = onActivityReleased(() => {
    if (stopped) return;
    last = Date.now();
    rearm();
  });
  rearm();
  return stop;
}
