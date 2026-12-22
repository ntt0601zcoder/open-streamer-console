import { describe, expect, it } from 'vitest';
import type { Status } from '../../api/contract';
import { status, streamList } from '../../test/streams';
import { inputStat, renditionStat, seenSince, statsStatus, trackStat } from '../../test/v201';
import { buildRows, type StreamRow } from './rows';
import { sameRow } from './same';

const SINCE = '2026-12-07T08:00:00Z';
/** A read one minute into the generation: no row is measuring. */
const AT = Date.parse(SINCE) + 60_000;

/** cam1's row from st, read at at. */
function rowOf(st: Status, at = AT): StreamRow {
  const row = buildRows(streamList([{ name: st.name }]), [st], seenSince, undefined, at)[0];
  if (row === undefined) throw new Error('no row');
  return row;
}

/** A v2.0.1 status of cam1 with two inputs: input 0 active at kbps, input 1 standby. */
function two(o: Partial<Status> = {}, kbps = 4512): Status {
  return statsStatus('cam1', {
    since: SINCE,
    inputs: ['rtmp://a.example/x', 'srt://b.example:9000'],
    input_stats: [
      inputStat(0, { state: 'active', bitrate_kbps: kbps }),
      inputStat(1, { state: 'standby', packet_loss: { lost: 0, received: 100 } }),
    ],
    renditions: [renditionStat('720p'), renditionStat('480p')],
    ...o,
  });
}

/** two() with input i's statistics changed by o. */
function withInput(i: number, o: Partial<ReturnType<typeof inputStat>>): Status {
  const st = two();
  return { ...st, input_stats: st.input_stats?.map((s) => (s.index === i ? { ...s, ...o } : s)) };
}

const ERR = { at: '2026-12-07T08:00:30Z', message: 'connection refused' };

describe('sameRow', () => {
  it('a structured clone of every row is the same row', () => {
    const rows = [
      rowOf(two()),
      rowOf(status('old')),
      rowOf(withInput(1, { errors: [ERR], packet_loss: { lost: 15, received: 12480 } })),
      rowOf(two({ since: null })),
    ];
    for (const r of rows) expect(sameRow(r, structuredClone(r))).toBe(true);
  });

  it('a rate inside its shown precision is the same', () => {
    expect(sameRow(rowOf(two({}, 4512)), rowOf(two({}, 4530)))).toBe(true);
  });

  it('a shown rate change is not', () => {
    expect(sameRow(rowOf(two({}, 4512)), rowOf(two({}, 2400)))).toBe(false);
  });

  it('an input state change is not', () => {
    expect(sameRow(rowOf(two()), rowOf(withInput(1, { state: 'backoff' })))).toBe(false);
  });

  it('a pinned_input change is not', () => {
    expect(sameRow(rowOf(two()), rowOf(two({ pinned_input: 1 })))).toBe(false);
  });

  it('a new error is not: by count, or by the newest one', () => {
    const one = rowOf(withInput(1, { errors: [ERR] }));
    expect(sameRow(rowOf(two()), one)).toBe(false);
    expect(sameRow(one, rowOf(withInput(1, { errors: [ERR, { ...ERR, at: '2026-12-07T08:00:40Z' }] })))).toBe(false);
    // The same count, a newer last error (the server keeps the last five).
    expect(sameRow(one, rowOf(withInput(1, { errors: [{ ...ERR, at: '2026-12-07T08:00:50Z' }] })))).toBe(false);
    expect(sameRow(one, rowOf(withInput(1, { errors: [{ ...ERR, message: 'timeout' }] })))).toBe(false);
  });

  it('a loss text change is not', () => {
    const a = rowOf(withInput(1, { packet_loss: { lost: 15, received: 12480 } }));
    expect(sameRow(a, rowOf(withInput(1, { packet_loss: { lost: 16, received: 12480 } })))).toBe(false);
    expect(sameRow(rowOf(two()), a)).toBe(false);
  });

  it('a quality change is not (1080 lines to 720)', () => {
    expect(
      sameRow(
        rowOf(two()),
        rowOf(two({ tracks: [trackStat({ width: 1280, height: 720 }), trackStat({ kind: 'audio' })] })),
      ),
    ).toBe(false);
  });

  it('a rendition label added is not', () => {
    expect(
      sameRow(
        rowOf(two()),
        rowOf(two({ renditions: [renditionStat('720p'), renditionStat('480p'), renditionStat('360p')] })),
      ),
    ).toBe(false);
  });

  it('a measuring change is not', () => {
    const st = two({}, 0);
    const measuring = rowOf(st, Date.parse(SINCE) + 8_000);
    const measured = rowOf(st, Date.parse(SINCE) + 12_000);
    expect(measuring.measuring).toBe(true);
    expect(sameRow(measuring, measured)).toBe(false);
  });

  it('another title or tag is not, nor a push target renamed or switched off', () => {
    const a = { ...rowOf(two()), title: 'Kênh 1', tags: ['HD'] };
    expect(sameRow(a, structuredClone(a))).toBe(true);
    expect(sameRow(a, { ...a, title: 'Kênh 2' })).toBe(false);
    expect(sameRow(a, { ...a, tags: ['HD', 'khu 2'] })).toBe(false);
    const push = { id: '1a2b3c4d', target: 'rtmp://h/a', state: 'publishing', connects: 1, failures: 0 };
    const b = rowOf(two({ pushes: [push] }));
    expect(sameRow(b, rowOf(two({ pushes: [{ ...push, name: 'backup' }] })))).toBe(false);
    expect(sameRow(b, rowOf(two({ pushes: [{ ...push, state: 'disabled' }] })))).toBe(false);
  });

  it('a newer read with nothing shown changed is the same', () => {
    // The read time itself never reaches a row: only what it decides (measuring) does.
    expect(sameRow(rowOf(two(), AT), rowOf(two(), AT + 5_000))).toBe(true);
  });
});
