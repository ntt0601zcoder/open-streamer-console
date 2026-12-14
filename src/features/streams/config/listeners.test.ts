import { describe, expect, it } from 'vitest';
import { ALL_OUTPUTS } from '../../play/urls';
import { LISTENER_REFUSED, listenerGap, OUTPUT_HINT } from './listeners';

describe('listeners', () => {
  it('HLS, DASH and HTTP-TS need http or https; RTMP rtmp or rtmps; RTSP rtsp or rtsps; SRT srt', () => {
    for (const o of ['hls', 'dash', 'httpts'] as const) {
      expect(listenerGap(o, {})).not.toBeNull();
      expect(listenerGap(o, { http: 8080 })).toBeNull();
      expect(listenerGap(o, { https: 8443 })).toBeNull();
      expect(listenerGap(o, { rtmp: 1935 })).not.toBeNull();
    }
    expect(listenerGap('rtmp', {})).not.toBeNull();
    expect(listenerGap('rtmp', { rtmp: 1 })).toBeNull();
    expect(listenerGap('rtmp', { rtmps: 1 })).toBeNull();
    expect(listenerGap('rtsp', { http: 1 })).not.toBeNull();
    expect(listenerGap('rtsp', { rtsp: 1 })).toBeNull();
    expect(listenerGap('rtsp', { rtsps: 1 })).toBeNull();
    expect(listenerGap('srt', { rtmp: 1, rtsp: 1 })).not.toBeNull();
    expect(listenerGap('srt', { srt: 1 })).toBeNull();
  });

  it('the texts name listen and tls_listen as the server does', () => {
    expect(listenerGap('hls', {})).toBe(
      'No HTTP or HTTPS media listener on this server (server.http.listen or server.http.tls_listen).',
    );
    expect(listenerGap('rtmp', {})).toBe(
      'No RTMP or RTMPS listener on this server (server.rtmp.listen or server.rtmp.tls_listen).',
    );
    expect(listenerGap('rtsp', {})).toBe(
      'No RTSP or RTSPS listener on this server (server.rtsp.listen or server.rtsp.tls_listen).',
    );
    expect(listenerGap('srt', {})).toBe('No SRT listener on this server (server.srt.listen).');
    expect(LISTENER_REFUSED).toBe('An enabled stream with this output on is refused until the listener is set.');
  });

  it('every output has a one-line hint', () => {
    for (const o of ALL_OUTPUTS) expect(OUTPUT_HINT[o]).toMatch(/\.$/);
    expect(OUTPUT_HINT.hls).toBe('HTTP Live Streaming: plays in every browser.');
  });
});
