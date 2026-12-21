import { describe, expect, it } from 'vitest';
import type { Status } from '../../api/queries';
import { lacking, support } from '../../test/players';
import { status, streamList } from '../../test/streams';
import { policy, renditionStat, statsStatus } from '../../test/v201';
import { isProtected, previewMode, previewSource, UNKNOWN_POLICIES } from './preview';
import { buildRows, type StreamRow } from './rows';
import type { PolicyStreams } from './usePolicyStreams';

const MSE = support();
const NO_POLICY: PolicyStreams = { streams: new Map(), templates: new Map() };
const ENDPOINTS = { http: 8080, rtmp: 19350 };
const at = (o: Partial<Parameters<typeof previewSource>[1]> = {}) => ({
  host: '10.0.0.5',
  endpoints: ENDPOINTS,
  pageHttps: false,
  support: MSE,
  policies: NO_POLICY,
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
    expect(previewSource(row({ outputs: { hls: true }, served: ['main', 'main_720'] }), at())).toMatchObject({
      url: 'http://10.0.0.5:8080/live/main/cmaf/master.m3u8',
    });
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
    const noMse = support({ mse: false });
    expect(previewSource(row({ outputs: { hls: true, httpts: true } }), at({ support: noMse }))).toBeNull();
    // Safari without MSE: native HLS, for an open stream.
    expect(
      previewSource(row({ outputs: { hls: true, httpts: true } }), at({ support: { ...noMse, nativeHls: true } })),
    ).toEqual({ type: 'hls', url: 'http://10.0.0.5:8080/live/cam1/cmaf/master.m3u8' });
  });
});

describe('previewSource by codec', () => {
  const noHevc = support({ canPlay: lacking('hvc1') });
  const H265 = 'hvc1.1.6.L93.B0,mp4a.40.2';
  const outputs = { hls: true, httpts: true, dash: true };
  const laddered = (...codecs: string[]) =>
    row(statsStatus('cam1', { outputs, renditions: codecs.map((c, i) => renditionStat(`r${i}`, { codecs: c })) }));

  it('the grid preview skips what the browser cannot decode', () => {
    const mixed = laddered(H265, 'avc1.64001F,mp4a.40.2');
    expect(previewSource(mixed, at({ support: noHevc }))).toEqual({
      type: 'hls',
      url: 'http://10.0.0.5:8080/live/cam1/cmaf/master.m3u8',
    });
    expect(previewSource(mixed, at())).toMatchObject({ type: 'httpts' });
    expect(previewSource(laddered(H265, H265), at({ support: noHevc }))).toEqual({
      skip: 'codec',
      title: 'This browser cannot play H.265 Main.',
    });
  });

  it('a policy that needs a token says so first; any other policy gives way to the codec', () => {
    const under = (o: Partial<ReturnType<typeof policy>>) =>
      at({ support: noHevc, policies: { streams: new Map([['cam1', policy('p', o)]]), templates: new Map() } });
    expect(previewSource(laddered(H265), under({ require_token: true }))).toEqual({ skip: 'token' });
    expect(previewSource(laddered(H265), under({}))).toMatchObject({ skip: 'codec' });
    expect(previewSource(laddered(H265), at({ support: noHevc, policies: null }))).toMatchObject({ skip: 'codec' });
  });
});

describe('previewSource under playback policies', () => {
  const geo = policy('geo');
  const tok = policy('tok', { require_token: true });
  const open = row({ outputs: { hls: true, httpts: true } });
  const policies: PolicyStreams = { streams: new Map([['cam1', geo]]), templates: new Map([['cams', geo]]) };
  const GEO = {
    skip: 'policy',
    title: 'Its playback policy geo decides who may play: open the stream to play it.',
  };

  it('the grid preview skips a stream whose policy needs a token', () => {
    const needs: PolicyStreams = { streams: new Map([['cam1', tok]]), templates: new Map() };
    expect(previewSource(open, at({ policies: needs }))).toEqual({ skip: 'token' });
  });

  it('the grid preview skips a stream under any policy', () => {
    expect(previewSource(open, at({ policies }))).toEqual(GEO);
    const [live] = buildRows(streamList([], [{ name: 'live-a', template: 'cams' }]), [
      status('live-a', { outputs: { hls: true }, runtime: true }),
    ]);
    expect(live && previewSource(live, at({ policies }))).toEqual(GEO);
  });

  it('null while policies exist skips every stream', () => {
    expect(previewSource(open, at({ policies: null }))).toEqual({ skip: 'policy', title: UNKNOWN_POLICIES });
    expect(UNKNOWN_POLICIES).toBe('Playback policies decide who may play here: open the stream to play it.');
  });

  it('empty maps change nothing', () => {
    expect(previewSource(open, at())).toEqual({ type: 'httpts', url: 'http://10.0.0.5:8080/live/cam1/stream.ts' });
  });

  it('a row with nothing to play stays null under a policy', () => {
    expect(previewSource(row({ outputs: { hls: true, play_auth: true } }), at({ policies }))).toBeNull();
    expect(previewSource(row({ outputs: { hls: true }, state: 'stopped' }), at({ policies }))).toBeNull();
    expect(previewSource(row({ outputs: { srt: true } }), at({ policies: null }))).toBeNull();
  });
});
