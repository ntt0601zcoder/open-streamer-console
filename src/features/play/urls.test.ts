import { describe, expect, it } from 'vitest';
import { ALL_OUTPUTS, dvrUrl, HTTPS_MISSING, mediaHost, playUrls, publishUrls, servedOutputs } from './urls';

const EP = { http: 8080, rtmp: 19350, rtmp_app: 'live', rtsp: 5554, rtsp_app: 'live', srt: 9999, srt_app: 'live' };
const ALL = [...ALL_OUTPUTS];

describe('playUrls', () => {
  it("cam1 with {http:8080, rtmp:19350, rtsp:5554, srt:9999}: exactly README's seven URLs", () => {
    const got = playUrls({ host: 'host', endpoints: EP, name: 'cam1', served: ALL, pageHttps: false });
    expect(got).toEqual([
      { kind: 'hls-ts', url: 'http://host:8080/live/cam1/hls/index.m3u8' },
      { kind: 'hls-fmp4', url: 'http://host:8080/live/cam1/cmaf/master.m3u8' },
      { kind: 'dash', url: 'http://host:8080/live/cam1/cmaf/index.mpd' },
      { kind: 'httpts', url: 'http://host:8080/live/cam1/stream.ts' },
      { kind: 'rtmp', url: 'rtmp://host:19350/live/cam1' },
      { kind: 'rtsp', url: 'rtsp://host:5554/live/cam1' },
      { kind: 'srt', url: 'srt://host:9999?streamid=live/cam1' },
    ]);
  });

  it('the apps default to live when /me leaves them out', () => {
    const got = playUrls({ host: 'host', endpoints: { rtmp: 1, srt: 2 }, name: 'a', served: ALL, pageHttps: false });
    expect(got.map((u) => u.url)).toEqual(['rtmp://host:1/live/a', 'srt://host:2?streamid=live/a']);
  });

  it('token T in each in its R-SE5 form', () => {
    const got = playUrls({ host: 'host', endpoints: EP, name: 'cam1', served: ALL, token: 'T', pageHttps: false });
    expect(got.map((u) => u.url)).toEqual([
      'http://host:8080/live/cam1/hls/index.m3u8?token=T',
      'http://host:8080/live/cam1/cmaf/master.m3u8?token=T',
      'http://host:8080/live/cam1/cmaf/index.mpd?token=T',
      'http://host:8080/live/cam1/stream.ts?token=T',
      'rtmp://host:19350/live/cam1?token=T',
      'rtsp://host:5554/live/cam1?token=T',
      'srt://host:9999?streamid=live/cam1?token=T',
    ]);
  });

  it('https page: http media blocked with the reason; https used when present', () => {
    const blocked = playUrls({ host: 'edge.example', endpoints: EP, name: 'cam1', served: ['hls'], pageHttps: true });
    expect(blocked).toEqual([
      { kind: 'hls-ts', url: 'http://edge.example:8080/live/cam1/hls/index.m3u8', blockedReason: HTTPS_MISSING },
      { kind: 'hls-fmp4', url: 'http://edge.example:8080/live/cam1/cmaf/master.m3u8', blockedReason: HTTPS_MISSING },
    ]);
    expect(HTTPS_MISSING).toBe("This server's media listener has no HTTPS (server.http.tls_listen).");

    const tls = { ...EP, https: 8443, rtmps: 19351, rtsps: 5555 };
    const ok = playUrls({ host: 'edge.example', endpoints: tls, name: 'cam1', served: ALL, pageHttps: true });
    expect(ok.every((u) => u.blockedReason === undefined)).toBe(true);
    expect(ok.map((u) => u.url)).toEqual([
      'https://edge.example:8443/live/cam1/hls/index.m3u8',
      'https://edge.example:8443/live/cam1/cmaf/master.m3u8',
      'https://edge.example:8443/live/cam1/cmaf/index.mpd',
      'https://edge.example:8443/live/cam1/stream.ts',
      'rtmp://edge.example:19350/live/cam1',
      'rtmps://edge.example:19351/live/cam1',
      'rtsp://edge.example:5554/live/cam1',
      'rtsps://edge.example:5555/live/cam1',
      'srt://edge.example:9999?streamid=live/cam1',
    ]);
  });

  it('an http page prefers http; an https listener alone is used', () => {
    const both = playUrls({
      host: 'h',
      endpoints: { http: 1, https: 2 },
      name: 'a',
      served: ['httpts'],
      pageHttps: false,
    });
    expect(both[0]?.url).toBe('http://h:1/live/a/stream.ts');
    const tlsOnly = playUrls({ host: 'h', endpoints: { https: 2 }, name: 'a', served: ['httpts'], pageHttps: false });
    expect(tlsOnly[0]?.url).toBe('https://h:2/live/a/stream.ts');
  });

  it('an https page reaches a loopback http listener, as the browser allows', () => {
    const got = playUrls({ host: '127.0.0.1', endpoints: { http: 1 }, name: 'a', served: ['dash'], pageHttps: true });
    expect(got[0]?.blockedReason).toBeUndefined();
  });

  it('IPv6 host bracketed', () => {
    for (const host of ['2001:db8::5', '[2001:db8::5]']) {
      const got = playUrls({ host, endpoints: EP, name: 'cam1', served: ['httpts', 'srt'], pageHttps: false });
      expect(got.map((u) => u.url)).toEqual([
        'http://[2001:db8::5]:8080/live/cam1/stream.ts',
        'srt://[2001:db8::5]:9999?streamid=live/cam1',
      ]);
    }
  });

  it('lists only the outputs served, and nothing for a listener that is off', () => {
    const got = playUrls({ host: 'h', endpoints: { http: 1 }, name: 'a', served: ['dash', 'rtmp'], pageHttps: false });
    expect(got).toEqual([{ kind: 'dash', url: 'http://h:1/live/a/cmaf/index.mpd' }]);
  });
});

describe('publishUrls', () => {
  it("use the endpoints' apps", () => {
    const ep = {
      rtmp: 19350,
      rtmps: 19351,
      rtmp_app: 'in',
      srt: 9999,
      srt_app: 'ingest',
      rtsp: 5554,
      rtsps: 5555,
      rtsp_app: 'cams',
      http: 8080,
    };
    expect(publishUrls({ host: 'host', endpoints: ep, name: 'studio', token: 'T' })).toEqual([
      { kind: 'rtmp', url: 'rtmp://host:19350/in/studio?token=T' },
      { kind: 'rtmps', url: 'rtmps://host:19351/in/studio?token=T' },
      { kind: 'srt', url: 'srt://host:9999?streamid=publish:ingest/studio?token=T' },
      { kind: 'rtsp', url: 'rtsp://host:5554/cams/studio?token=T' },
      { kind: 'rtsps', url: 'rtsps://host:5555/cams/studio?token=T' },
    ]);
  });

  it('a server with no publish listener has none', () => {
    expect(publishUrls({ host: 'h', endpoints: { http: 1 }, name: 'a', token: 'T' })).toEqual([]);
  });
});

describe('dvrUrl', () => {
  it('builds the range playlist, with the token after from and dur', () => {
    expect(dvrUrl({ host: 'host', endpoints: EP, name: 'cam1', from: 1796119200, dur: 600, pageHttps: false })).toBe(
      'http://host:8080/dvr/cam1/index.m3u8?from=1796119200&dur=600',
    );
    expect(
      dvrUrl({ host: 'host', endpoints: EP, name: 'cam1', from: 1796119200, dur: 600, token: 'T', pageHttps: false }),
    ).toBe('http://host:8080/dvr/cam1/index.m3u8?from=1796119200&dur=600&token=T');
  });

  it('uses https on an https page when there is a listener, and rounds to whole seconds', () => {
    const ep = { http: 8080, https: 8443 };
    expect(dvrUrl({ host: 'h', endpoints: ep, name: 'a', from: 10.7, dur: 59.2, pageHttps: true })).toBe(
      'https://h:8443/dvr/a/index.m3u8?from=10&dur=59',
    );
  });

  it('is empty without an HTTP listener', () => {
    expect(dvrUrl({ host: 'h', endpoints: { rtmp: 1 }, name: 'a', from: 1, dur: 1, pageHttps: false })).toBe('');
  });
});

describe('servedOutputs and mediaHost', () => {
  it('lists the outputs that are on', () => {
    expect(servedOutputs({ hls: true, dash: false, srt: true, play_auth: true })).toEqual(['hls', 'srt']);
    expect(servedOutputs(undefined)).toEqual([]);
  });

  it("is the server URL's hostname, or the page's for this server", () => {
    expect(mediaHost({ url: 'http://10.0.0.5:8081', sameOrigin: false })).toBe('10.0.0.5');
    expect(mediaHost({ url: 'http://[::1]:8081', sameOrigin: false })).toBe('[::1]');
    expect(mediaHost({ url: 'http://ignored:1', sameOrigin: true })).toBe(location.hostname);
    expect(mediaHost({ url: 'not a url', sameOrigin: false })).toBe(location.hostname);
  });
});
