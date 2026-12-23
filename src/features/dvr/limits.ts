/**
 * The DVR's shared limits and texts: the /dvr/ range rules (R-CN13) that
 * the DVR page's Timeline and the stream page's DVR tab both play by.
 */

/** The longest range /dvr/ plays: dur is 1 to 21600 s. */
export const MAX_DUR_SEC = 21_600;
/** At most this many ranges per read (the route's default); truncated says when more matched. */
export const DVR_LIMIT = 1000;
/** The /dvr read's bounds move once a minute: a key per minute. */
export const ANCHOR_MS = 60_000;

export const TEXT = {
  noMedia: 'No media is arriving',
  off: "DVR is off for this stream, so its recordings don't play. What is on disk ages out by its own retention.",
  noHls: "HLS is off for this stream, so its recordings don't play in the page.",
  noHttp: 'This server has no HTTP media listener (server.http.listen), so nothing plays in the page.',
  cut: 'A range plays at most 6 h, so the selection is cut to its first 6 h.',
  empty: 'Nothing is recorded in this span.',
  noResolved: "This stream's settings couldn't be read, so its recordings can't play here.",
} as const;

export interface Selection {
  /** Unix seconds. */
  from: number;
  /** Seconds, 1 to MAX_DUR_SEC. */
  dur: number;
  /** The span asked for was longer than MAX_DUR_SEC. */
  cut: boolean;
}

/** A selection of [from, to] in milliseconds: whole seconds, at most 6 h, at least 1 s. */
export function selectionOf(fromMs: number, toMs: number): Selection {
  const from = Math.floor(Math.min(fromMs, toMs) / 1000);
  const want = Math.ceil(Math.max(fromMs, toMs) / 1000) - from;
  return { from, dur: Math.max(1, Math.min(MAX_DUR_SEC, want)), cut: want > MAX_DUR_SEC };
}
