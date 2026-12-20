import { describe, expect, it } from 'vitest';
import { status, streamList } from '../../test/streams';
import { parseMetrics } from '../metrics/parse';
import { DVR_FAMILY, DVR_RECORDING_FAMILY, dvrRows, recordingFromText, recordingNow } from './dvrStreams';

/** An exposition with one open recording per name: bytes always, the recording gauge when given. */
function recordings(open: Record<string, 0 | 1 | undefined>) {
  const names = Object.keys(open);
  const lines = [`# HELP ${DVR_FAMILY} Bytes on disk.`, `# TYPE ${DVR_FAMILY} gauge`];
  for (const n of names) lines.push(`${DVR_FAMILY}{stream="${n}"} 1024`);
  const rec = names.filter((n) => open[n] !== undefined);
  if (rec.length > 0) {
    lines.push(`# HELP ${DVR_RECORDING_FAMILY} Recording now.`, `# TYPE ${DVR_RECORDING_FAMILY} gauge`);
    for (const n of rec) lines.push(`${DVR_RECORDING_FAMILY}{stream="${n}"} ${open[n]}`);
  }
  return parseMetrics(`${lines.join('\n')}\n`);
}

describe('dvrRows', () => {
  it('own rows from the raw record; inherited rows from an open recording in /metrics; natural order', () => {
    const list = streamList([
      { name: 'cam10', dvr: { retention_hours: 24 } },
      { name: 'cam2', template: 'studio' },
      { name: 'cam1', dvr: { retention_hours: 1 }, disabled: true },
      { name: 'plain' },
    ]);
    const rows = dvrRows(
      list,
      [status('cam10'), status('cam2', { state: 'backoff', template: 'studio' })],
      recordings({ cam2: 1, cam10: 1 }),
    );
    expect(rows.map((r) => r.name)).toEqual(['cam1', 'cam2', 'cam10']);
    expect(rows[0]).toEqual({ name: 'cam1', kind: 'configured', dvr: 'own', recording: null, state: 'disabled' });
    expect(rows[1]).toEqual({
      name: 'cam2',
      kind: 'configured',
      dvr: 'inherited',
      template: 'studio',
      recording: true,
      state: 'backoff',
    });
    expect(rows[2]).toMatchObject({ name: 'cam10', dvr: 'own', recording: true, state: 'running' });
  });

  it('a stream whose template does not record is left out', () => {
    const list = streamList([
      { name: 'inherit', template: 'quiet' },
      { name: 'cfg', template: 'quiet' },
    ]);
    expect(dvrRows(list, [status('inherit'), status('cfg')], recordings({}))).toEqual([]);
  });

  it('a raw dvr of 0 is left out even with a stale series', () => {
    const list = streamList([{ name: 'cam1', template: 'studio', dvr: { retention_hours: 0 } }]);
    expect(dvrRows(list, [status('cam1')], recordings({ cam1: 0 }))).toEqual([]);
  });

  it('a runtime stream with a recording is inherited, its template from its status', () => {
    const list = streamList([], [{ name: 'live-a', template: 'from-list' }]);
    const rows = dvrRows(
      list,
      [status('live-a', { runtime: true, template: 'push' }), status('live-b', { runtime: true, template: 'push' })],
      recordings({ 'live-a': 1, 'live-b': 0 }),
    );
    expect(rows).toEqual([
      { name: 'live-a', kind: 'runtime', dvr: 'inherited', template: 'push', recording: true, state: 'running' },
      { name: 'live-b', kind: 'runtime', dvr: 'inherited', template: 'push', recording: false, state: 'running' },
    ]);
  });

  it('recording follows openstreamer_dvr_recording; null without it', () => {
    const list = streamList([
      { name: 'a', dvr: { retention_hours: 2 } },
      { name: 'b', dvr: { retention_hours: 2 } },
      { name: 'c', dvr: { retention_hours: 2 } },
    ]);
    const rows = dvrRows(list, [], recordings({ a: 1, b: 0, c: undefined }));
    expect(rows.map((r) => [r.name, r.recording, r.state])).toEqual([
      ['a', true, 'stopped'],
      ['b', false, 'stopped'],
      ['c', null, 'stopped'],
    ]);
  });

  it('without /metrics only own rows are listed', () => {
    const list = streamList([
      { name: 'own', dvr: { retention_hours: 5 } },
      { name: 'inh', template: 'studio' },
    ]);
    const rows = dvrRows(list, [status('own'), status('inh')], null);
    expect(rows).toEqual([{ name: 'own', kind: 'configured', dvr: 'own', recording: null, state: 'running' }]);
  });
});

describe('recordingNow', () => {
  it('names the streams whose recording gets media now', () => {
    const families = parseMetrics(
      [
        '# TYPE openstreamer_dvr_recording gauge',
        'openstreamer_dvr_recording{stream="cam1"} 1',
        'openstreamer_dvr_recording{stream="cam2"} 0',
        '',
      ].join('\n'),
    );
    expect([...recordingNow(families)]).toEqual(['cam1']);
    expect(recordingNow(null).size).toBe(0);
  });
});

describe('recordingFromText', () => {
  it("reads only the recording family's lines of a whole exposition", () => {
    const text = [
      '# HELP openstreamer_dvr_bytes Bytes on disk.',
      '# TYPE openstreamer_dvr_bytes gauge',
      'openstreamer_dvr_bytes{stream="cam1"} 1024',
      '# HELP openstreamer_dvr_recording Recording now.',
      '# TYPE openstreamer_dvr_recording gauge',
      'openstreamer_dvr_recording{stream="cam1"} 1',
      'openstreamer_dvr_recording{stream="cam2"} 0',
      '  openstreamer_dvr_recording{stream="cam3"} 1',
      // A longer name that starts the same is another family.
      'openstreamer_dvr_recording_seconds{stream="cam4"} 1',
      'openstreamer_dvr_recording_seconds_total{stream="cam5"} 1',
      'process_cpu_seconds_total 12',
      '',
    ].join('\r\n');
    expect([...recordingFromText(text)].sort()).toEqual(['cam1', 'cam3']);
    expect(recordingFromText('').size).toBe(0);
  });
});
