import { describe, expect, it } from 'vitest';
import type { DvrInfo, Stream } from '../../api/queries';
import { lacking, support } from '../../test/players';
import { TEXT } from '../dvr/limits';
import { EXTERNAL_ONLY, noEngineText } from './choose';
import {
  afterEnd,
  continueAt,
  DVR_WINDOW_MS,
  dvrBlockedText,
  dvrReadText,
  dvrWindow,
  lastEnd,
  NOTHING_YET,
  pruneMargin,
  READ_FAILED,
  READING,
  recordsDvr,
  seekTarget,
} from './dvrWindow';
import { HTTPS_MISSING } from './urls';
import { NEEDS_TOKEN } from './usePreviewToken';

const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);
const MIN = 60_000;
const at = (m: number) => new Date(T0 + m * MIN).toISOString();
const ms = (m: number) => T0 + m * MIN;

function info(over: Partial<DvrInfo> = {}): DvrInfo {
  return {
    enabled: true,
    attached: true,
    recording: false,
    size_bytes: 0,
    retention_hours: 24,
    max_size_mb: 0,
    oldest: at(0),
    newest: at(120),
    ranges: [
      { from: at(0), to: at(60) },
      { from: at(70), to: at(120) },
    ],
    gaps: [{ start: at(60), end: at(70) }],
    truncated: false,
    segments: 100,
    dropped: { queue: 0, write: 0, empty: 0 },
    ...over,
  };
}

const MSE = support();
const NONE = support({ mse: false });
const EP = { http: 8080 };
const blocked = (o: Partial<Parameters<typeof dvrBlockedText>[0]> = {}) =>
  dvrBlockedText({
    resolved: { name: 'cam1', outputs: { hls: true } },
    needsToken: o.resolved?.outputs?.play_auth === true,
    support: MSE,
    editor: true,
    host: '10.0.0.5',
    endpoints: EP,
    pageHttps: false,
    presentation: null,
    ...o,
  });

describe('dvrWindow', () => {
  it('the window is at most 6 h and ends now while recording', () => {
    const now = ms(8 * 60);
    const long = info({ recording: true, ranges: [{ from: at(0), to: at(8 * 60) }], newest: at(8 * 60) });
    expect(dvrWindow(long, now)).toEqual({ from: now - DVR_WINDOW_MS, to: now });
    expect(DVR_WINDOW_MS).toBe(6 * 3600_000);
    // A short recording starts at its first range.
    expect(dvrWindow(info({ recording: true }), ms(121))).toEqual({ from: T0, to: ms(121) });
  });

  it('it ends at newest when not recording', () => {
    expect(dvrWindow(info({ newest: at(119) }), ms(500))).toEqual({ from: T0, to: ms(119) });
  });

  it("without newest it ends at the last range's end", () => {
    const { newest: _, ...rest } = info();
    expect(dvrWindow(rest as DvrInfo, ms(500))).toEqual({ from: T0, to: ms(120) });
  });

  it('no ranges, no window', () => {
    expect(dvrWindow(info({ ranges: [], gaps: [] }), ms(500))).toBeNull();
  });
});

describe('seekTarget', () => {
  const r = info().ranges;
  it('seekTarget keeps a time inside a range', () => {
    expect(seekTarget(r, ms(30))).toBe(ms(30));
    expect(seekTarget(r, ms(70))).toBe(ms(70));
  });

  it("a time in a gap snaps to the next range's start", () => {
    expect(seekTarget(r, ms(65))).toBe(ms(70));
    expect(seekTarget(r, ms(60))).toBe(ms(70));
  });

  it('before the first range snaps to its start', () => {
    expect(seekTarget(r, ms(-10))).toBe(ms(0));
  });

  it('at or after the end snaps to 10 s before the last end', () => {
    expect(seekTarget(r, ms(120))).toBe(ms(120) - 10_000);
    expect(seekTarget(r, ms(500))).toBe(ms(120) - 10_000);
    // Never before the last range's start.
    expect(seekTarget([{ from: at(0), to: new Date(T0 + 4000).toISOString() }], ms(5))).toBe(T0);
    expect(seekTarget([], ms(5))).toBeNull();
  });

  it('Home on a recording at its retention floor starts past the segments about to be pruned', () => {
    // Retention prunes the oldest end while it records, a whole segment at a time: a seek never lands there.
    const m = pruneMargin(2);
    expect(m).toBe(12_000);
    expect(seekTarget(r, ms(0), m)).toBe(ms(0) + 12_000);
    expect(seekTarget(r, ms(-10), m)).toBe(ms(0) + 12_000);
    expect(seekTarget(r, ms(0) + 3000, m)).toBe(ms(0) + 12_000);
    // Past the floor, or a stopped recording (nothing prunes it under the player), nothing moves.
    expect(seekTarget(r, ms(30), m)).toBe(ms(30));
    expect(seekTarget(r, ms(0))).toBe(ms(0));
    // A first range shorter than the margin is about to go: the next range's start.
    const short = [{ from: at(0), to: new Date(T0 + 5000).toISOString() }, ...r.slice(1)];
    expect(seekTarget(short, ms(0), m)).toBe(ms(70));
  });

  it('the margin follows the segments: what a seek lands in outlives the next prune', () => {
    // Pruned at least every 10 s, a segment once its end is past the retention: when the oldest segment is
    // read, its end may be passed already, and the next prune takes whatever ends in the 10 s after that.
    for (const sec of [1, 2, 4, 6, 10, 12]) {
      const landed = Math.floor(((seekTarget(r, ms(0), pruneMargin(sec)) as number) - ms(0)) / 1000 / sec);
      const end = (landed + 1) * sec;
      expect(end, `segments of ${sec} s`).toBeGreaterThan(sec + 10);
    }
    expect(pruneMargin(10)).toBe(20_000);
  });
});

describe('the end', () => {
  it("lastEnd prefers newest, then the last range's to, else null", () => {
    expect(lastEnd(info({ newest: at(121) }))).toBe(ms(121));
    const { newest: _, ...rest } = info();
    expect(lastEnd(rest as DvrInfo)).toBe(ms(120));
    expect(lastEnd({ ...(rest as DvrInfo), ranges: [] })).toBeNull();
  });

  it('continueAt keeps a time inside a range, takes the next start from a gap, and is null at or after the last end', () => {
    const r = info().ranges;
    expect(continueAt(r, ms(119.5))).toBe(ms(119.5));
    expect(continueAt(r, ms(61))).toBe(ms(70));
    expect(continueAt(r, ms(-1))).toBe(ms(0));
    expect(continueAt(r, ms(120))).toBeNull();
    expect(continueAt(r, ms(200))).toBeNull();
    expect(continueAt([], ms(1))).toBeNull();
  });

  it('afterEnd continues from the playhead with 30 s more recorded, ending now while recording and at newest when not', () => {
    const p = ms(100);
    const rec = info({ recording: true, newest: new Date(p + 40_000).toISOString() });
    rec.ranges = [{ from: at(0), to: new Date(p + 40_000).toISOString() }];
    expect(afterEnd(rec, p, p + 45_000)).toEqual({
      kind: 'continue',
      sel: { from: p / 1000, dur: 45, cut: false },
    });
    const stopped = info();
    expect(afterEnd(stopped, ms(100), ms(500))).toEqual({
      kind: 'continue',
      sel: { from: ms(100) / 1000, dur: 20 * 60, cut: false },
    });
    // From a gap: the next range's start.
    expect(afterEnd(stopped, ms(65), ms(500))).toMatchObject({ kind: 'continue', sel: { from: ms(70) / 1000 } });
  });

  it('afterEnd is caught up with less than 30 s more, or nothing after the playhead', () => {
    const p = ms(120) - 20_000;
    expect(afterEnd(info(), p, ms(500))).toEqual({ kind: 'caught-up' });
    expect(afterEnd(info(), ms(120), ms(500))).toEqual({ kind: 'caught-up' });
    expect(afterEnd(info({ ranges: [], gaps: [] }), ms(1), ms(500))).toEqual({ kind: 'caught-up' });
  });
});

describe('why the DVR tab cannot play', () => {
  it('dvrBlockedText gives rows 1–5 in order, and null when it can play', () => {
    // 1: HLS off wins over everything else.
    expect(blocked({ resolved: { name: 'cam1', outputs: { dash: true, play_auth: true } }, editor: false })).toBe(
      TEXT.noHls,
    );
    // 2: protected, and not an editor.
    expect(blocked({ resolved: { name: 'cam1', outputs: { hls: true, play_auth: true } }, editor: false })).toBe(
      NEEDS_TOKEN,
    );
    // Or a playback policy that needs a token, with play_auth off.
    expect(blocked({ needsToken: true, editor: false })).toBe(NEEDS_TOKEN);
    expect(blocked({ needsToken: true, support: NONE })).toBe(EXTERNAL_ONLY);
    // 3: no engine.
    expect(blocked({ resolved: { name: 'cam1', outputs: { hls: true, play_auth: true } }, support: NONE })).toBe(
      EXTERNAL_ONLY,
    );
    expect(blocked({ support: NONE })).toBe(noEngineText('hls', false));
    // 4: no HTTP listener.
    expect(blocked({ endpoints: {} })).toBe(TEXT.noHttp);
    // 5: the blocked origin.
    expect(blocked({ host: '10.0.0.5', pageHttps: true })).toBe(HTTPS_MISSING);
    // 3b: a recording this browser cannot decode, said before any token is asked for.
    const presentation = { name: 'cam1', variants: [{ label: '720p', codecs: 'hvc1.1.6.L93.B0,mp4a.40.2' }] };
    const noHevc = support({ canPlay: lacking('hvc1') });
    expect(blocked({ presentation, support: noHevc })).toBe('This browser cannot play H.265 Main.');
    expect(blocked({ presentation, support: noHevc, needsToken: true })).toBe('This browser cannot play H.265 Main.');
    expect(blocked({ presentation })).toBeNull();
    expect(blocked()).toBeNull();
    expect(blocked({ resolved: { name: 'cam1', outputs: { hls: true, play_auth: true } } })).toBeNull();
  });

  it('dvrReadText gives rows 6–8 in order, and null once there are ranges', () => {
    expect(dvrReadText({ info: undefined, failed: true })).toBe(READ_FAILED);
    expect(READ_FAILED).toBe("The recording couldn't be read.");
    expect(dvrReadText({ info: undefined, failed: false })).toBe(READING);
    expect(READING).toBe('Reading the recording…');
    expect(dvrReadText({ info: info({ ranges: [] }), failed: true })).toBe(READ_FAILED);
    expect(dvrReadText({ info: info({ ranges: [] }), failed: false })).toBe(NOTHING_YET);
    expect(NOTHING_YET).toBe('Nothing is recorded yet.');
    expect(dvrReadText({ info: info(), failed: true })).toBeNull();
    expect(dvrReadText({ info: info(), failed: false })).toBeNull();
  });

  it('recordsDvr follows dvr.retention_hours', () => {
    const s = (dvr?: Stream['dvr']): Stream => (dvr === undefined ? { name: 'a' } : { name: 'a', dvr });
    expect(recordsDvr(s({ retention_hours: 24 }))).toBe(true);
    expect(recordsDvr(s({ retention_hours: 0 }))).toBe(false);
    expect(recordsDvr(s({}))).toBe(false);
    expect(recordsDvr(s())).toBe(false);
  });
});
