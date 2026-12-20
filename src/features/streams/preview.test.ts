import { describe, expect, it } from 'vitest';
import type { Status } from '../../api/queries';
import { status, streamList } from '../../test/streams';
import { isProtected, previewMode, previewSource } from './preview';
import { buildRows, type StreamRow } from './rows';

const MSE = { mse: true, managedMse: false, nativeHls: false };
const ENDPOINTS = { http: 8080, rtmp: 19350 };
const at = (o: Partial<Parameters<typeof previewSource>[1]> = {}) => ({
  host: '10.0.0.5',
  endpoints: ENDPOINTS,
  pageHttps: false,
  support: MSE,
  ...o,
});

function row(over: Partial<Status> = {}): StreamRow {
  const [r] = buildRows(streamList([{ name: 'cam1' }]), [status('cam1', over)]);
  if (r === undefined) throw new Error('no row');
  return r;
}

describe('previewMode', () => {
  it('plays on hover and focus only with autoplay on, a pointer that hovers and no reduced motion', () => {
    expect(previewMode({ autoplay: true, canHover: true, reducedMotion: false })).toBe('hover');
    expect(previewMode({ autoplay: false, canHover: true, reducedMotion: false })).toBe('button');
    expect(previewMode({ autoplay: true, canHover: false, reducedMotion: false })).toBe('button');
    expect(previewMode({ autoplay: true, canHover: true, reducedMotion: true })).toBe('button');
  });
});

describe('isProtected', () => {
  it('reads play_auth from the status outputs', () => {
    expect(isProtected(row({ outputs: { hls: true, play_auth: true } }))).toBe(true);
    expect(isProtected(row({ outputs: { hls: true } }))).toBe(false);
    const [none] = buildRows(streamList([{ name: 'cam1' }]), []);
    expect(none && isProtected(none)).toBe(false);
  });
});

describe('previewSource', () => {
  it('an open running stream: HTTP-TS first (it starts at the live edge), else HLS (fMP4), else DASH', () => {
    expect(previewSource(row({ outputs: { hls: true, httpts: true, dash: true } }), at())).toEqual({
      type: 'httpts',
      url: 'http://10.0.0.5:8080/live/cam1/stream.ts',
    });
    expect(previewSource(row({ outputs: { hls: true, dash: true } }), at())).toEqual({
      type: 'hls',
      url: 'http://10.0.0.5:8080/live/cam1/cmaf/master.m3u8',
    });
    expect(previewSource(row({ outputs: { dash: true } }), at())).toEqual({
      type: 'dash',
      url: 'http://10.0.0.5:8080/live/cam1/cmaf/index.mpd',
    });
  });

  it('plays the first served name', () => {
    expect(previewSource(row({ outputs: { hls: true }, served: ['main', 'main_720'] }), at())?.url).toBe(
      'http://10.0.0.5:8080/live/main/cmaf/master.m3u8',
    );
  });

  it('nothing for a protected stream, a stream not running, or one with no status', () => {
    expect(previewSource(row({ outputs: { hls: true, play_auth: true } }), at())).toBeNull();
    for (const state of ['starting', 'no_input', 'backoff', 'stopped'] as const)
      expect(previewSource(row({ outputs: { hls: true }, state }), at())).toBeNull();
    const [none] = buildRows(streamList([{ name: 'cam1' }]), []);
    expect(none && previewSource(none, at())).toBeNull();
    const [off] = buildRows(streamList([{ name: 'cam1', disabled: true }]), [
      status('cam1', { outputs: { hls: true } }),
    ]);
    expect(off && previewSource(off, at())).toBeNull();
  });

  it('nothing without an output the page plays, an HTTP listener, or an engine', () => {
    expect(previewSource(row({ outputs: { rtmp: true, srt: true } }), at())).toBeNull();
    expect(previewSource(row({ outputs: { hls: true } }), at({ endpoints: { rtmp: 19350 } }))).toBeNull();
    // An https page and only a cleartext listener on another host: the browser would refuse it.
    expect(previewSource(row({ outputs: { hls: true } }), at({ pageHttps: true }))).toBeNull();
    const noMse = { mse: false, managedMse: false, nativeHls: false };
    expect(previewSource(row({ outputs: { hls: true, httpts: true } }), at({ support: noMse }))).toBeNull();
    // Safari without MSE: native HLS, for an open stream.
    expect(
      previewSource(row({ outputs: { hls: true, httpts: true } }), at({ support: { ...noMse, nativeHls: true } })),
    ).toEqual({ type: 'hls', url: 'http://10.0.0.5:8080/live/cam1/cmaf/master.m3u8' });
  });
});
