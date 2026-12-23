/**
 * The live edge, the hidden-tab rule and the retry waits (issue
 * open-streamer#61). A live player offers no seeking: only "Go live" when
 * it has fallen more than driftLimit behind the edge, which takes it back to
 * where its engine plays live. It stops its engine after HIDDEN_STOP_MS in a
 * hidden tab. A lost source is retried after retryDelay, for at most
 * RETRY_BUDGET_MS.
 */

/** Go live never shows for less than this behind the live edge. */
export const LIVE_DRIFT_SEC = 10;
/** How long a hidden tab keeps its player running. */
export const HIDDEN_STOP_MS = 60_000;

/**
 * The live edge in media seconds: the last seekable end, else the last
 * buffered end, else null. A video may have no ranges at all before its media
 * (jsdom's never has).
 */
export function liveEdge({ seekable, buffered }: { seekable?: TimeRanges; buffered?: TimeRanges }): number | null {
  for (const r of [seekable, buffered]) if (r !== undefined && r.length > 0) return r.end(r.length - 1);
  return null;
}

/**
 * How far behind the live edge a player may fall before Go live shows, whose
 * engine keeps delay seconds behind it: one segment more, since hls.js and
 * dash.js both keep three of the source's segments, and at least
 * LIVE_DRIFT_SEC. A healthy player moves within that last segment as its
 * playlist grows a segment at a time.
 */
export const driftLimit = (delay: number): number => Math.max(LIVE_DRIFT_SEC, (delay * 4) / 3);

/** Whether current is more than limit seconds behind edge. */
export function behindLive(edge: number | null, current: number, limit: number): boolean {
  return edge !== null && edge - current > limit;
}

/** Where the last buffered media still has 1 s to play, or its start when it is shorter; null with nothing buffered. */
export function bufferEdge(buffered: TimeRanges | undefined): number | null {
  const last = (buffered?.length ?? 0) - 1;
  return buffered === undefined || last < 0 ? null : Math.max(buffered.start(last), buffered.end(last) - 1);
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
