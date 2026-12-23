import type { DvrInfo, Stream } from '../../api/queries';
import { MAX_DUR_SEC, type Selection, selectionOf, TEXT } from '../dvr/limits';
import type { Support } from './choose';
import type { Served } from './codecs';
import { liveBlockedText } from './protocols';
import { type Endpoints, playUrls } from './urls';
import { NEEDS_TOKEN } from './usePreviewToken';

/**
 * The rules of the stream page's DVR tab: which part of the recording its
 * bar shows, where a seek lands, what happens when playback reaches the
 * end of what was asked for, and why the tab can't play. All times are
 * Unix milliseconds unless a name says seconds.
 */

/** The bar shows at most the last 6 h, the longest range /dvr/ plays. */
export const DVR_WINDOW_MS = MAX_DUR_SEC * 1000;
/**
 * A seek at or past the end lands this far before it, so something plays:
 * the server lists whole segments, so at least the last one does, however
 * long it is.
 */
export const END_BACKOFF_MS = 10_000;
/** The first play starts this far before the window's end. */
export const DVR_START_BACK_MS = 5 * 60_000;
/** At the end, playback continues only when at least this much more is recorded. */
export const CONTINUE_MIN_MS = 30_000;
/** How often retention prunes a recording (the server's R-DV14), in seconds. */
const PRUNE_EVERY_SEC = 10;
/**
 * How far into a recording that goes on a seek must land, whose segments
 * last segmentSec: retention prunes its oldest end, whole segments at a
 * time, and may be about to. Past the first segment and what the next prune
 * takes after it, the segment that the seek asks for is still there.
 *
 * segmentSec is what the settings say. A source that is not transcoded has
 * key frames nobody here knows: when they are further apart than segment_sec,
 * so are its segments, and the margin may end inside the first one. The
 * server deletes what it served lately only after a grace (R-DV14), which
 * softens that.
 */
export const pruneMargin = (segmentSec: number): number => (segmentSec + PRUNE_EVERY_SEC) * 1000;

/** The one request the engine plays; seq makes each one new, even to the same point. */
export type DvrPlay = Selection & { seq: number };

type Ranges = readonly { from: string; to: string }[];

/** Whether the stream records: its resolved dvr.retention_hours is above 0 (the server's DVR enabled). */
export const recordsDvr = (resolved: Stream): boolean => (resolved.dvr?.retention_hours ?? 0) > 0;

/** Where the recording ends: newest when the read has it, else the last range's end, else null. */
export function lastEnd(info: DvrInfo): number | null {
  if (info.newest !== undefined) return Date.parse(info.newest);
  const last = info.ranges[info.ranges.length - 1];
  return last === undefined ? null : Date.parse(last.to);
}

/** The span the bar shows: up to now while recording, at most 6 h, from the first range; null with no ranges. */
export function dvrWindow(info: DvrInfo, nowMs: number): { from: number; to: number } | null {
  const first = info.ranges[0];
  if (first === undefined) return null;
  const to = info.recording ? nowMs : (lastEnd(info) as number);
  return { from: Math.max(Date.parse(first.from), to - DVR_WINDOW_MS), to };
}

/** t inside a range, else the next range's start; null at or after the last end, and with no ranges. */
export function continueAt(ranges: Ranges, t: number): number | null {
  for (const r of ranges) {
    const a = Date.parse(r.from);
    const b = Date.parse(r.to);
    if (t < a) return a;
    if (t < b) return t;
  }
  return null;
}

/**
 * Where a seek the user asks for lands: t inside a range, the next range's
 * start from a gap or before the first, and 10 s before the last end at or
 * past it (never before the last range's start). Never within margin ms of
 * the first range's start: pruneMargin while it records, 0 once nothing
 * prunes it. Null with no ranges.
 */
export function seekTarget(ranges: Ranges, t: number, margin = 0): number | null {
  const first = ranges[0];
  const last = ranges[ranges.length - 1];
  if (first === undefined || last === undefined) return null;
  const at = continueAt(ranges, Math.max(t, Date.parse(first.from) + margin));
  if (at !== null) return at;
  return Math.max(Date.parse(last.from), Date.parse(last.to) - END_BACKOFF_MS);
}

/**
 * What follows playback reaching the end of its request: continue from the
 * playhead (or the next range's start after a gap) when at least 30 s more
 * is recorded, up to now while recording and to the end when not; else
 * caught up. It never snaps back, so the end never loops.
 */
export function afterEnd(
  info: DvrInfo,
  playhead: number,
  nowMs: number,
): { kind: 'continue'; sel: Selection } | { kind: 'caught-up' } {
  const t = continueAt(info.ranges, playhead);
  const end = lastEnd(info);
  if (t === null || end === null || end - t < CONTINUE_MIN_MS) return { kind: 'caught-up' };
  return { kind: 'continue', sel: selectionOf(t, info.recording ? nowMs : end) };
}

/**
 * Why the DVR tab can't play, from what the page knows without a read
 * (rows 1 to 5, in order), or null when it can: HLS off, a stream that needs
 * a token (play_auth or its playback policy) for anyone but an editor, no
 * engine or none of the codecs, no HTTP listener, a blocked origin. The
 * recording is the stream's presentation (every rung), whatever name plays.
 */
export function dvrBlockedText(o: {
  resolved: Stream;
  needsToken: boolean;
  support: Support;
  editor: boolean;
  host: string;
  endpoints: Endpoints;
  pageHttps: boolean;
  /** What the stream's own name carries (servedCodecs' first); null when nothing says. */
  presentation: Served | null;
}): string | null {
  if (o.resolved.outputs?.hls !== true) return TEXT.noHls;
  const needsToken = o.needsToken;
  if (needsToken && !o.editor) return NEEDS_TOKEN;
  const cannot = liveBlockedText({ id: 'hls-fmp4', served: o.presentation, support: o.support, needsToken });
  if (cannot !== null) return cannot;
  const http = playUrls({
    host: o.host,
    endpoints: o.endpoints,
    name: o.resolved.name ?? '',
    served: ['hls'],
    pageHttps: o.pageHttps,
  })[0];
  if (http === undefined) return TEXT.noHttp;
  return http.blockedReason ?? null;
}

export const READ_FAILED = "The recording couldn't be read.";
export const READING = 'Reading the recording…';
export const NOTHING_YET = 'Nothing is recorded yet.';

/** Why the DVR tab can't play yet, from its own read (rows 6 to 8, in order), or null once there are ranges. */
export function dvrReadText(o: { info: DvrInfo | undefined; failed: boolean }): string | null {
  if (o.info !== undefined && o.info.ranges.length > 0) return null;
  if (o.failed) return READ_FAILED;
  return o.info === undefined ? READING : NOTHING_YET;
}
