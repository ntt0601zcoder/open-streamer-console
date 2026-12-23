import { describe, expect, it } from 'vitest';
import type { Status } from '../../api/queries';
import { status } from '../../test/streams';
import { inputStat, statsStatus } from '../../test/v201';
import { failedOf, healthOf, type InputMemo, noteStatus, partOf } from './health';

const AT = '2026-12-07T08:00:00Z';
const st = (o: Partial<Status>) => status('cam1', o);
const two = ['rtmp://a.example/x', 'rtsp://b.example/y'];

/** Reads in order through noteStatus, as the page does; the memo after the last. */
function reads(...ss: Status[]): InputMemo | undefined {
  let memo: InputMemo | undefined;
  for (const s of ss) memo = noteStatus(memo, s);
  return memo;
}

describe('partOf', () => {
  it('partOf: "input 0: x" is Input 1, "inputs: …" Inputs, "watermark: …" Watermark, "transcoder: …" Transcoder, "thumbnailer: …" Thumbnailer, "dvr: …" Recording (DVR), "build: …" Start; other text has no part; the text is redacted', () => {
    expect(partOf('input 0: x')).toEqual({ part: 'Input 1', text: 'x' });
    expect(partOf('input 11: eof')).toEqual({ part: 'Input 12', text: 'eof' });
    expect(partOf('inputs: none left')).toEqual({ part: 'Inputs', text: 'none left' });
    expect(partOf('watermark: no font')).toEqual({ part: 'Watermark', text: 'no font' });
    expect(partOf('transcoder: exited 1')).toEqual({ part: 'Transcoder', text: 'exited 1' });
    expect(partOf('thumbnailer: exited 1')).toEqual({ part: 'Thumbnailer', text: 'exited 1' });
    expect(partOf('dvr: disk full')).toEqual({ part: 'Recording (DVR)', text: 'disk full' });
    expect(partOf('build: push 1a2b: refused')).toEqual({ part: 'Start', text: 'push 1a2b: refused' });
    expect(partOf('something else: odd')).toEqual({ part: null, text: 'something else: odd' });
    expect(partOf('input x: odd')).toEqual({ part: null, text: 'input x: odd' });
    expect(partOf('input 0: dial http://h/a.m3u8?token=abc failed')).toEqual({
      part: 'Input 1',
      text: 'dial http://h/a.m3u8?token=xxxxx failed',
    });
    expect(partOf('dial rtmp://u:pw@h/live failed').text).toBe('dial rtmp://xxxxx@h/live failed');
  });
});

describe('noteStatus', () => {
  it('noteStatus collects input indexes from last_error across reads; reading the same status twice changes nothing', () => {
    const a = st({ state: 'no_input', active_input: -1, inputs: two, last_error: 'input 1: eof', last_error_at: AT });
    const b = st({
      state: 'no_input',
      active_input: -1,
      inputs: two,
      last_error: 'input 0: refused',
      last_error_at: AT,
    });
    const one = noteStatus(undefined, a);
    expect(one).toEqual({ inputs: two.join('\n'), failed: [1] });
    expect(noteStatus(one, a)).toEqual(one);
    const both = noteStatus(one, b);
    expect(both.failed).toEqual([1, 0]);
    expect(noteStatus(both, b)).toEqual(both);
    expect(noteStatus(both, a)).toEqual(both);
  });

  it('an index outside the inputs, or another part, is not noted', () => {
    const memo = reads(
      st({ state: 'backoff', active_input: -1, inputs: two, last_error: 'input 5: eof' }),
      st({ state: 'backoff', active_input: -1, inputs: two, last_error: 'transcoder: exited' }),
    );
    expect(memo?.failed).toEqual([]);
  });

  it('noteStatus starts again when an input is in use, and when the inputs change', () => {
    const failing = st({ state: 'no_input', active_input: -1, inputs: two, last_error: 'input 0: refused' });
    const memo = noteStatus(undefined, failing);
    expect(memo.failed).toEqual([0]);
    // An input in use: the failures seen before no longer count; only the one the last error names now.
    const both = noteStatus(memo, st({ state: 'no_input', active_input: -1, inputs: two, last_error: 'input 1: eof' }));
    expect(both.failed).toEqual([0, 1]);
    expect(
      noteStatus(both, st({ state: 'running', active_input: 1, inputs: two, last_error: 'input 0: refused' })),
    ).toEqual({ inputs: two.join('\n'), failed: [0] });
    expect(noteStatus(both, st({ state: 'running', active_input: 0, inputs: two }))).toEqual({
      inputs: two.join('\n'),
      failed: [],
    });
    // Other inputs: start again from this read.
    const other = ['srt://c.example:9000'];
    expect(
      noteStatus(memo, st({ state: 'no_input', active_input: -1, inputs: other, last_error: 'transcoder: x' })),
    ).toEqual({ inputs: other.join('\n'), failed: [] });
  });

  it('a failure of the input now in use is not kept: it recovered, so a later transcoder failure is not Exhausted', () => {
    // The server keeps "input 0: …" after the input recovers (only an edit of the inputs clears it).
    const blip = st({ state: 'running', active_input: 0, last_error: 'input 0: blip', last_error_at: AT });
    expect(noteStatus(undefined, blip).failed).toEqual([]);
    const down = st({ state: 'backoff', active_input: -1, since: null, last_error: 'transcoder: exited 1' });
    expect(reads(blip, down)?.failed).toEqual([]);
    expect(healthOf(down, reads(blip, down)).label).toBeNull();
    // On the backup after a failover, the backup's own old failure is not kept either; the first input's is.
    const back = st({ state: 'running', active_input: 1, inputs: two, last_error: 'input 1: blip' });
    expect(noteStatus(undefined, back).failed).toEqual([]);
    const over = st({ state: 'running', active_input: 1, inputs: two, last_error: 'input 0: refused' });
    expect(noteStatus(undefined, over).failed).toEqual([0]);
  });

  it('a read older than the last one noted changes nothing, so a cached read shown on remount keeps the memo', () => {
    const failing = st({ state: 'no_input', active_input: -1, inputs: two, last_error: 'input 0: refused' });
    const both = noteStatus(noteStatus(undefined, failing, 100), { ...failing, last_error: 'input 1: eof' }, 200);
    expect(both.failed).toEqual([0, 1]);
    const running = st({ state: 'running', active_input: 0, inputs: two });
    // A read from before (a list's cached /status) is ignored; the same read again gives the same object.
    expect(noteStatus(both, running, 150)).toBe(both);
    expect(noteStatus(both, { ...failing, last_error: 'input 1: eof' }, 200)).toBe(both);
    // A newer read counts.
    expect(noteStatus(both, running, 300).failed).toEqual([]);
  });
});

describe("noteStatus notes when this console first saw the stream's generation", () => {
  const A = '2026-12-07T08:00:00Z';
  const B = '2026-12-07T08:00:20Z';

  it('kept over later reads and other inputs, and noted again for the next generation', () => {
    const one = noteStatus(undefined, st({ since: A }), 1_000);
    expect(one.generation).toEqual({ since: A, at: 1_000 });
    const two = noteStatus(one, st({ since: A, inputs: ['srt://c.example:9000'] }), 6_000);
    expect(two.generation).toEqual({ since: A, at: 1_000 });
    const three = noteStatus(two, st({ since: B }), 21_000);
    expect(three.generation).toEqual({ since: B, at: 21_000 });
    // A cached read from before does not bring the old one back.
    expect(noteStatus(three, st({ since: A }), 6_000)).toBe(three);
  });
});

describe('healthOf', () => {
  it('one input, no_input, last_error "input 0: …": Exhausted', () => {
    const s = st({ state: 'no_input', active_input: -1, last_error: 'input 0: refused', last_error_at: AT });
    expect(healthOf(s, reads(s))).toEqual({
      label: 'exhausted',
      reasons: ['Every input failed since the stream last had one in use.'],
    });
  });

  it('one input, starting, last_error "input 0: …": Exhausted', () => {
    const s = st({ state: 'starting', active_input: -1, since: null, last_error: 'input 0: refused' });
    expect(healthOf(s, reads(s)).label).toBe('exhausted');
  });

  it('one input in backoff with its failure seen: Exhausted', () => {
    const s = st({ state: 'backoff', active_input: -1, since: null, last_error: 'input 0: refused' });
    expect(healthOf(s, reads(s)).label).toBe('exhausted');
  });

  it('two inputs, only input 1 seen failing: not Exhausted; then input 0 seen too: Exhausted', () => {
    const a = st({ state: 'no_input', active_input: -1, inputs: two, last_error: 'input 1: eof' });
    expect(healthOf(a, reads(a)).label).toBeNull();
    const b = st({ state: 'no_input', active_input: -1, inputs: two, last_error: 'input 0: refused' });
    expect(healthOf(b, reads(a, b)).label).toBe('exhausted');
  });

  it('a failover then the backup failing: Exhausted at that read', () => {
    const over = st({ state: 'running', active_input: 1, inputs: two, last_error: 'input 0: refused' });
    const down = st({ state: 'no_input', active_input: -1, inputs: two, last_error: 'input 1: eof' });
    expect(healthOf(over, reads(over)).label).toBe('degraded');
    expect(healthOf(down, reads(over, down)).label).toBe('exhausted');
  });

  it('backoff with "transcoder: …" and no input failure seen: not Exhausted', () => {
    const s = st({ state: 'backoff', active_input: -1, since: null, last_error: 'transcoder: exited 1' });
    expect(healthOf(s, reads(s))).toEqual({ label: null, reasons: [] });
  });

  it('a memo for other inputs does not count', () => {
    const s = st({ state: 'no_input', active_input: -1, last_error: 'input 0: refused' });
    expect(healthOf(s, { inputs: 'rtmp://other.example/z', failed: [0] }).label).toBeNull();
    expect(healthOf(s, undefined).label).toBeNull();
  });

  it('no inputs at all: never Exhausted', () => {
    const s = st({ state: 'starting', active_input: -1, inputs: [], last_error: 'inputs: none' });
    expect(healthOf(s, reads(s)).label).toBeNull();
  });

  it('never Exhausted while an input is in use, nor when stopped', () => {
    const memo: InputMemo = { inputs: two.join('\n'), failed: [0, 1] };
    expect(healthOf(st({ state: 'running', active_input: 0, inputs: two }), memo).label).toBeNull();
    expect(healthOf(st({ state: 'no_input', active_input: 0, inputs: two }), memo).label).toBeNull();
    expect(healthOf(st({ state: 'stopped', active_input: -1, inputs: two }), memo).label).toBeNull();
  });

  it('running on input 1: Degraded, "On input 2, a backup: input 1 is not in use."', () => {
    const s = st({ state: 'running', active_input: 1, inputs: two });
    expect(healthOf(s, reads(s))).toEqual({
      label: 'degraded',
      reasons: ['On input 2, a backup: input 1 is not in use.'],
    });
  });

  // The counter adds one per encoder open that fell back, so a rebuilt one-rung ladder counts 2; x265 and SVT-AV1 stand in too.
  it('running with encoder_fallbacks 2: Degraded, a count of fallbacks and not of renditions, with no encoder named', () => {
    const tc = { pid: 7, spawns: 1, exits: 0, encoder_fallbacks: 2, encoder_refusals: 0, thumbnails: 0 };
    const s = st({ state: 'running', active_input: 0, transcoder: tc });
    expect(healthOf(s, reads(s))).toEqual({
      label: 'degraded',
      reasons: ['NVENC fell back to the software encoder 2 times.'],
    });
    const one = st({ state: 'running', active_input: 0, transcoder: { ...tc, encoder_fallbacks: 1 } });
    expect(healthOf(one, undefined).reasons).toEqual(['NVENC fell back to the software encoder once.']);
  });

  it('both reasons are listed when both hold', () => {
    const tc = { pid: 7, spawns: 1, exits: 0, encoder_fallbacks: 3, encoder_refusals: 0, thumbnails: 0 };
    const s = st({ state: 'running', active_input: 1, inputs: two, transcoder: tc });
    expect(healthOf(s, undefined).reasons).toEqual([
      'On input 2, a backup: input 1 is not in use.',
      'NVENC fell back to the software encoder 3 times.',
    ]);
  });

  it('running on input 0 with no fallback: no label', () => {
    const s = st({ state: 'running', active_input: 0 });
    expect(healthOf(s, reads(s))).toEqual({ label: null, reasons: [] });
  });
});

/** A v2.0.1 read: input 0 in use, input 1 as given. */
const second = (o: Parameters<typeof inputStat>[1], rest: Partial<Status> = {}) =>
  statsStatus('cam1', { inputs: two, input_stats: [inputStat(0, { state: 'active' }), inputStat(1, o)], ...rest });
const oops = (at: string) => ({ at, message: 'refused' });

describe('failedOf with statistics (server v2.0.1)', () => {
  const T1 = '2026-12-20T10:00:00.1Z';
  const T2 = '2026-12-20T10:05:00.2Z';

  it('an idle input whose newest error came after it last delivered has failed', () => {
    // Never seen delivering: its error is all that is known.
    const first = second({ state: 'idle', errors: [oops(T1)] });
    expect(failedOf(first, noteStatus(undefined, first))).toEqual([1]);
    expect(failedOf(first, undefined)).toEqual([1]);
    // Never opened, and no error: only idle.
    const calm = second({ state: 'idle' });
    expect(failedOf(calm, noteStatus(undefined, calm))).toEqual([]);
  });

  it.each(['active', 'standby'] as const)(
    'an input that delivered again (%s) has not failed, until it fails anew',
    (state) => {
      const failed = second({ state: 'idle', errors: [oops(T1)] });
      const back = second({ state, errors: [oops(T1)] });
      const rests = second({ state: 'idle', errors: [oops(T1)] });
      const anew = second({ state: 'idle', errors: [oops(T1), oops(T2)] });
      const memo = reads(failed, back);
      expect(failedOf(back, memo)).toEqual([]);
      const later = noteStatus(memo, rests);
      expect(failedOf(rests, later)).toEqual([]);
      expect(failedOf(anew, noteStatus(later, anew))).toEqual([1]);
    },
  );

  it('opening is not delivering, and a first failure after good media counts', () => {
    const opening = second({ state: 'opening', errors: [oops(T1)] });
    const rests = second({ state: 'idle', errors: [oops(T1)] });
    expect(failedOf(rests, reads(opening, rests))).toEqual([1]);
    const good = second({ state: 'standby' });
    expect(failedOf(rests, reads(good, rests))).toEqual([1]);
  });

  it('other inputs start the memory again, and a last error alone names no failed input', () => {
    const good = second({ state: 'standby', errors: [oops(T1)] });
    const moved = second({ state: 'idle', errors: [oops(T1)] }, { inputs: [...two].reverse() });
    expect(failedOf(moved, reads(good, moved))).toEqual([1]);
    // The status keeps an input's error after it recovered: with statistics it is not what tells.
    const calm = second({ state: 'idle' }, { last_error: 'input 1: refused' });
    expect(failedOf(calm, reads(calm))).toEqual([]);
  });

  it('the same read twice gives the same memo', () => {
    const good = second({ state: 'standby', errors: [oops(T1)] });
    const memo = noteStatus(undefined, good, 5);
    expect(noteStatus(memo, good, 5)).toBe(memo);
  });
});
