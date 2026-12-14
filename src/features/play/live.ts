/**
 * The live edge and the hidden-tab rule (issue open-streamer#61). A live
 * player offers no seeking: only "Go live" when it has drifted more than
 * LIVE_DRIFT_SEC behind the edge, and it stops its engine after
 * HIDDEN_STOP_MS in a hidden tab.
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
