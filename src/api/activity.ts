/**
 * Work the user started that counts as activity for the idle sign-out
 * (R-CN7, m8): an upload in flight. While one is held, idle.ts never signs
 * out, and its end counts as input. client.ts holds one for each upload, so
 * a long VOD upload is not cut by the idle timer.
 */
let held = 0;
const listeners = new Set<() => void>();

/** Holds activity until the returned release is called; calling it again does nothing. */
export function holdActivity(): () => void {
  held++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    held--;
    for (const cb of [...listeners]) cb();
  };
}

/** Whether any work holds activity now. */
export function activityHeld(): boolean {
  return held > 0;
}

/** Calls cb whenever a hold is released; returns the unsubscribe. */
export function onActivityReleased(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
