import { describe, expect, it } from 'vitest';
import { listenerParts, majorOf, versionNote, versionsDiffer } from './version';

describe('version', () => {
  it('majorOf reads x.y.z with an optional v and a suffix; anything else is null', () => {
    expect(majorOf('2.0.1')).toBe(2);
    expect(majorOf('v3.1.0')).toBe(3);
    expect(majorOf('2.1.0-rc.1')).toBe(2);
    expect(majorOf('dev')).toBeNull();
    expect(majorOf('2.0')).toBeNull();
    expect(majorOf('')).toBeNull();
  });

  it('versionsDiffer only on two readable, different majors', () => {
    expect(versionsDiffer('3.1.0', '2.0.1')).toBe(true);
    expect(versionsDiffer('2.9.0', '2.0.1')).toBe(false);
    expect(versionsDiffer('dev', '2.0.1')).toBe(false);
    expect(versionsDiffer('3.0.0', 'dev')).toBe(false);
  });

  it('versionNote: a warning for another major, a softer note when the console is newer in any part', () => {
    // A 2.0.1 console on a 2.0.0 server: newer in the patch.
    expect(versionNote('2.0.0', '2.0.1')).toBe('newer');
    expect(versionNote('v2.0.9', '2.1.0')).toBe('newer');
    // A 2.0.0 console on a 2.1.0 server: the server is ahead, which it tolerates; no note.
    expect(versionNote('2.1.0', '2.0.0')).toBeNull();
    expect(versionNote('2.0.1', '2.0.1')).toBeNull();
    // Another major, either way round: the warning.
    expect(versionNote('2.4.0', '3.0.0')).toBe('differ');
    expect(versionNote('3.1.0', '2.0.1')).toBe('differ');
    // A dev build on either side is never noted.
    expect(versionNote('dev', '2.0.1')).toBeNull();
    expect(versionNote('2.0.0', 'dev')).toBeNull();
  });

  it('listenerParts gives each listener its label and its port/app, in a fixed order', () => {
    expect(listenerParts({ srt: 9999, http: 8080, rtmp: 1935, rtmp_app: 'live' })).toEqual([
      { label: 'HTTP', value: '8080' },
      { label: 'RTMP', value: '1935/live' },
      { label: 'SRT', value: '9999' },
    ]);
    expect(listenerParts({})).toEqual([]);
  });

  it('listenerParts leaves out an empty app', () => {
    expect(listenerParts({ srt: 9999, http: 8080, rtsp: 8554, rtsp_app: '', rtmps: 1936, rtmp_app: 'live' })).toEqual([
      { label: 'HTTP', value: '8080' },
      { label: 'RTMPS', value: '1936/live' },
      { label: 'RTSP', value: '8554' },
      { label: 'SRT', value: '9999' },
    ]);
  });
});
