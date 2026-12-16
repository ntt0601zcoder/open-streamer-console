import { describe, expect, it } from 'vitest';
import { listenersText, majorOf, versionsDiffer } from './version';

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

  it('listenersText names each listener by port and app, in a fixed order', () => {
    expect(listenersText({ srt: 9999, http: 8080, rtsp: 8554, rtsp_app: '', rtmps: 1936, rtmp_app: 'live' })).toBe(
      'HTTP 8080, RTMPS 1936/live, RTSP 8554, SRT 9999',
    );
    expect(listenersText({})).toBe('none');
  });
});
