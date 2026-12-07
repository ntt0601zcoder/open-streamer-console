import { readPrefs } from '../lib/prefs';
import { signOut } from './session';

/**
 * Idle sign-out (R-CN7, I-6): off by default. With prefs.idleMinutes set,
 * that many minutes with no pointer, key or wheel input sign out with
 * 'idle'. It is a main-thread setTimeout, re-armed on input and created
 * after the console starts (so after Playwright's clock.install), never in
 * a Worker (R4-4). No test hook ships (R3-3).
 */
const INPUT = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

/** Starts the timer from the stored setting; returns its stop. */
export function startIdleTimer(): () => void {
  const minutes = readPrefs().idleMinutes;
  if (minutes === 0) return () => {};
  const ms = minutes * 60_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    for (const e of INPUT) window.removeEventListener(e, arm, true);
  };
  function fire() {
    stop();
    signOut('idle');
  }
  function arm() {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(fire, ms);
  }
  for (const e of INPUT) window.addEventListener(e, arm, { capture: true, passive: true });
  arm();
  return stop;
}
