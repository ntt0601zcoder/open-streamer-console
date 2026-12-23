import { describe, expect, it } from 'vitest';
import { status, streamList } from '../../test/streams';
import { statsStatus } from '../../test/v201';
import { type InputMemo, noteStatus } from './health';
import { buildRows, STATE_ORDER, stateRank } from './rows';

describe('buildRows', () => {
  it('a runtime row has kind runtime and its template', () => {
    const rows = buildRows(streamList([{ name: 'cam1' }], [{ name: 'live-a', template: 'pub' }]), [
      status('cam1'),
      status('live-a', { runtime: true, template: 'pub' }),
    ]);
    expect(rows.map((r) => [r.name, r.kind, r.template])).toEqual([
      ['cam1', 'configured', undefined],
      ['live-a', 'runtime', 'pub'],
    ]);
    expect(rows[1]?.disabled).toBe(false);
  });

  it('a runtime stream the status knows before /streams does is still a runtime row', () => {
    const rows = buildRows(streamList([]), [status('live-b', { runtime: true, template: 'pub' })]);
    expect(rows).toMatchObject([{ name: 'live-b', kind: 'runtime', template: 'pub' }]);
  });

  it('a status for a configured name that /streams no longer lists is dropped', () => {
    expect(buildRows(streamList([]), [status('gone')])).toEqual([]);
  });

  it('a title and tags come from the document, redacted; a blank or absent one is none', () => {
    const [cam1, cam2, cam3] = buildRows(
      streamList([
        { name: 'cam1', title: 'Kênh rtmp://u:secret@h/a', tags: ['thể thao', 'token=abc'] },
        { name: 'cam2', title: ' ', tags: [] },
        { name: 'cam3' },
      ]),
      [],
    );
    expect(cam1).toMatchObject({ title: 'Kênh rtmp://xxxxx@h/a', tags: ['thể thao', 'token=xxxxx'] });
    for (const r of [cam2, cam3]) {
      expect(r).not.toHaveProperty('title');
      expect(r).not.toHaveProperty('tags');
    }
  });

  it('a disabled stream is state disabled', () => {
    const rows = buildRows(streamList([{ name: 'cam1', disabled: true, template: 't' }]), [
      status('cam1', { state: 'stopped' }),
    ]);
    expect(rows[0]).toMatchObject({ state: 'disabled', disabled: true, template: 't' });
  });

  it('viewers sums status.sessions', () => {
    const rows = buildRows(streamList([{ name: 'cam1' }]), [
      status('cam1', { sessions: { hls: 3, dash: 0, rtmp: 2 } }),
    ]);
    expect(rows[0]?.viewers).toBe(5);
  });

  it('no status yet is stopped', () => {
    const rows = buildRows(streamList([{ name: 'cam1' }]), []);
    expect(rows[0]).toEqual({
      name: 'cam1',
      kind: 'configured',
      disabled: false,
      state: 'stopped',
      served: [],
      outputs: [],
      viewers: 0,
      measuring: false,
    });
  });

  it('outputs come from the status, [] without one', () => {
    const rows = buildRows(streamList([{ name: 'cam1' }, { name: 'cam2' }]), [
      status('cam1', { outputs: { srt: true, hls: true, httpts: true, dash: false, play_auth: true } }),
    ]);
    // In the order the console lists outputs, only those on, and no setting that is not an output.
    expect(rows[0]?.outputs).toEqual(['hls', 'httpts', 'srt']);
    expect(rows[1]?.outputs).toEqual([]);
  });

  it('the active input, the served names and the last error, redacted', () => {
    const rows = buildRows(streamList([{ name: 'cam1' }]), [
      status('cam1', {
        active_input: 1,
        inputs: ['rtmp://a/x', 'rtsp://u:pw@b/y?token=t'],
        served: ['cam1', 'cam1-alias'],
        last_error: 'input 2: dial rtsp://u:pw@b/y: timeout',
      }),
    ]);
    expect(rows[0]?.activeInput).toBe('rtsp://xxxxx@b/y?token=xxxxx');
    expect(rows[0]?.served).toEqual(['cam1', 'cam1-alias']);
    expect(rows[0]?.lastError).toBe('input 2: dial rtsp://xxxxx@b/y: timeout');
  });

  it('a row carries its status, the inputs seen failing and its label, through the memory', () => {
    const memos = new Map<string, InputMemo>();
    const note = (st: Parameters<typeof noteStatus>[1]) => {
      const m = noteStatus(memos.get(st.name), st);
      memos.set(st.name, m);
      return m;
    };
    const dead = status('cam1', { state: 'no_input', active_input: -1, last_error: 'input 0: refused' });
    const rows = buildRows(
      streamList([{ name: 'cam1' }, { name: 'cam2', disabled: true }]),
      [dead, status('cam2', { state: 'stopped', active_input: -1 })],
      note,
    );
    expect(rows[0]?.status).toBe(dead);
    expect(rows[0]?.failed).toEqual([0]);
    expect(rows[0]?.health?.label).toBe('exhausted');
    expect(rows[1]?.health).toEqual({ label: null, reasons: [] });
    // Without the memory, no failure is known: no Exhausted, but Degraded still shows.
    const plain = buildRows(streamList([{ name: 'cam1' }]), [dead]);
    expect(plain[0]?.failed).toEqual([]);
    expect(plain[0]?.health?.label).toBeNull();
    const backup = buildRows(streamList([{ name: 'cam1' }]), [status('cam1', { inputs: ['a', 'b'], active_input: 1 })]);
    expect(backup[0]?.health?.label).toBe('degraded');
  });

  it('no active input is none', () => {
    const rows = buildRows(streamList([{ name: 'cam1' }]), [status('cam1', { active_input: -1 })]);
    expect(rows[0]?.activeInput).toBeUndefined();
  });

  it('rows are by name, in natural order, across both kinds', () => {
    const rows = buildRows(streamList([{ name: 'cam10' }, { name: 'cam2' }], [{ name: 'a', template: 't' }]), []);
    expect(rows.map((r) => r.name)).toEqual(['a', 'cam2', 'cam10']);
  });

  it('measuring is set from the read time and the first sight in the memory', () => {
    const since = '2026-12-07T08:00:00Z';
    // The browser is 2 minutes behind the server.
    const at = (ms: number) => Date.parse(since) - 120_000 + ms;
    const list = streamList([{ name: 'cam1' }, { name: 'old' }]);
    const statuses = [statsStatus('cam1', { since }), status('old', { since })];
    const memos = new Map<string, InputMemo>();
    const read = (ms: number) =>
      buildRows(
        list,
        statuses,
        (st) => {
          const m = noteStatus(memos.get(st.name), st, at(ms));
          memos.set(st.name, m);
          return m;
        },
        undefined,
        at(ms),
      );
    read(0);
    const early = read(8_000);
    expect(early.find((r) => r.name === 'cam1')?.measuring).toBe(true);
    const later = read(12_000);
    expect(later.find((r) => r.name === 'cam1')?.measuring).toBe(false);
    // A status without stats never measures, whatever the read time.
    expect(early.find((r) => r.name === 'old')?.measuring).toBe(false);
    expect(later.find((r) => r.name === 'old')?.measuring).toBe(false);
  });

  it('without a read time no row is measuring', () => {
    const rows = buildRows(streamList([{ name: 'fresh' }, { name: 'between' }]), [
      statsStatus('fresh', { since: new Date(Date.now() - 1_000).toISOString() }),
      statsStatus('between', { since: null }),
    ]);
    expect(rows.map((r) => r.measuring)).toEqual([false, false]);
  });

  it('a row with no status is not measuring', () => {
    const rows = buildRows(streamList([{ name: 'cam1' }]), [], undefined, undefined, Date.now());
    expect(rows[0]?.measuring).toBe(false);
  });

  it('state rank puts trouble first', () => {
    expect([...STATE_ORDER].sort((x, y) => stateRank(x) - stateRank(y))).toEqual([
      'no_input',
      'backoff',
      'starting',
      'running',
      'stopped',
      'disabled',
    ]);
  });
});
