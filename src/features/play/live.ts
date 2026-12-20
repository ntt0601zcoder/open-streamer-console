/**
 * The live edge, the hidden-tab rule and the retry waits (issue
 * open-streamer#61). A live player offers no seeking: only "Go live" when
 * it has drifted more than LIVE_DRIFT_SEC behind the edge, and it stops its
 * engine after HIDDEN_STOP_MS in a hidden tab. A lost source is retried
 * after retryDelay, for at most RETRY_BUDGET_MS.
 */

/** How far behind the live edge a player may drift before Go live shows. */
export const LIVE_DRIFT_SEC = 10;
/** How long a hidden tab keeps its player running. */
export const HIDDEN_STOP_MS = 60_000;

/** The live edge in media seconds: the last seekable end, else the last buffered end, else null. */
export function liveEdge(v: { seekable: TimeRanges; buffered: TimeRanges }): number | null {
  if (v.seekable.length > 0) return v.seekable.end(v.seekable.length - 1);
  if (v.buffered.length > 0) return v.buffered.end(v.buffered.length - 1);
  return null;
}

/** Whether current is more than drift seconds behind edge. */
export function behindLive(edge: number | null, current: number, drift = LIVE_DRIFT_SEC): boolean {
  return edge !== null && edge - current > drift;
}

/** How long a player keeps retrying a lost source, in all, before it says it couldn't play. */
export const RETRY_BUDGET_MS = 60_000;
const RETRY_WAITS_MS = [3000, 5000];
const RETRY_EVERY_MS = 10_000;

/**
 * The wait before retry number attempt (from 0): 3 s, then 5 s, then every
 * 10 s, while the waits add up to at most RETRY_BUDGET_MS; then null, and
 * the player stops retrying on its own.
 */
export function retryDelay(attempt: number): number | null {
  if (attempt < 0) return null;
  const wait = (i: number) => RETRY_WAITS_MS[i] ?? RETRY_EVERY_MS;
  let total = 0;
  for (let i = 0; i <= attempt; i++) total += wait(i);
  return total > RETRY_BUDGET_MS ? null : wait(attempt);
}
