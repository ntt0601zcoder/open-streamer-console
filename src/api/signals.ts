/**
 * One signal that aborts when any of signals does, with that signal's
 * reason (R5-3). It is AbortSignal.any where the browser has it. Elsewhere
 * (Safari before 17.4) each source gets an abort listener that aborts one
 * controller, and every listener is removed once it has. Neither path uses
 * a timer, so a test clock never aborts a request (R4-4).
 */
export function anySignal(signals: AbortSignal[]): AbortSignal {
  const native = (AbortSignal as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  if (typeof native === 'function') return native.call(AbortSignal, signals);

  const ac = new AbortController();
  const aborted = signals.find((s) => s.aborted);
  if (aborted !== undefined) {
    ac.abort(aborted.reason);
    return ac.signal;
  }
  const listeners: [AbortSignal, () => void][] = [];
  const done = () => {
    for (const [s, l] of listeners) s.removeEventListener('abort', l);
    listeners.length = 0;
  };
  for (const s of signals) {
    const l = () => {
      ac.abort(s.reason);
      done();
    };
    listeners.push([s, l]);
    s.addEventListener('abort', l);
  }
  return ac.signal;
}
