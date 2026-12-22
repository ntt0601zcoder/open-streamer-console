import type { LiveSegments, Rendition, Stream } from '../../../api/contract';

/**
 * The live segments of HLS and DASH as the server cuts them (spec.LiveOf
 * and the packager): the defaults and limits of the live block, and how
 * long a segment and a playlist really are, since a segment ends only at a
 * key frame. Shared by the stream page's card and the editor.
 */

export const DEFAULT_SEGMENT_SEC = 2;
export const MAX_SEGMENT_SEC = 10;
export const DEFAULT_WINDOW = 6;
export const MIN_WINDOW = 3;
export const MAX_WINDOW = 60;
/** The most seconds segment_sec times window_segments may make: the segments are kept in memory. */
export const MAX_LIVE_SEC = 300;
/** What the card and the editor say while no output cuts segments. */
export const LIVE_OFF = 'HLS and DASH are off, and no other output has segments.';

const orDefault = (n: unknown, dflt: number) => (typeof n === 'number' && n !== 0 ? n : dflt);

/** l with its defaults filled in: 0 and absent are the default. */
export function liveOf(l: LiveSegments | undefined): Required<LiveSegments> {
  return {
    segment_sec: orDefault(l?.segment_sec, DEFAULT_SEGMENT_SEC),
    window_segments: orDefault(l?.window_segments, DEFAULT_WINDOW),
  };
}

/**
 * How long a segment lasts: segment_sec, or the first multiple of the key
 * frame interval that reaches it. every 0 is an interval nobody knows (the
 * source's own).
 */
export const segmentLength = (segmentSec: number, every: number) =>
  every > 0 ? Math.ceil(segmentSec / every) * every : segmentSec;

/** The key frame interval that every rendition of t keeps, in seconds; 0 when the source sets it. */
export function keyframeEvery(t: Stream['transcode']): number {
  const ladder: readonly Rendition[] = t?.renditions ?? [];
  if (ladder.length === 0 || ladder.some((r) => r.copy === true)) return 0;
  return orDefault(t?.video?.keyframe_interval_sec, 0);
}

/** The playlist in words: "About 12 s", or "About 18 s: key frames come every 3 s, so a segment lasts 3 s". */
export function playlistText(l: Required<LiveSegments>, every: number): string {
  const len = segmentLength(l.segment_sec, every);
  const total = `About ${len * l.window_segments} s`;
  return len === l.segment_sec ? total : `${total}: key frames come every ${every} s, so a segment lasts ${len} s`;
}
