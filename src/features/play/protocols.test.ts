import { describe, expect, it } from 'vitest';
import type { RenditionStat, Status } from '../../api/contract';
import { lacking, support } from '../../test/players';
import { status } from '../../test/streams';
import { renditionStat, statsStatus, trackStat } from '../../test/v201';
import { noEngineText, type Support } from './choose';
import { servedCodecs } from './codecs';
import { defaultProtocol, liveBlockedText, type Protocol, protocolsFor } from './protocols';
import type { Endpoints, OutputName } from './urls';

const MSE = support();
const NO_MSE = support({ mse: false, nativeHls: true });
const ALL_EP: Endpoints = { http: 8080, rtmp: 1935, rtmps: 1936, rtsp: 554, rtsps: 322, srt: 9999 };
const ALL: OutputName[] = ['hls', 'dash', 'httpts', 'rtmp', 'rtsp', 'srt'];

const ids = (l: Protocol[]) => l.map((p) => p.id);

describe('protocolsFor', () => {
  it('live first, then DVR, then external, each only when served', () => {
    const all = protocolsFor({
      outputs: ALL,
      endpoints: ALL_EP,
      support: MSE,
      needsToken: false,
      served: null,
      dvr: true,
    });
    expect(ids(all)).toEqual(['hls-fmp4', 'hls-ts', 'dash', 'httpts', 'dvr', 'rtmp', 'rtmps', 'rtsp', 'rtsps', 'srt']);
    expect(all.map((p) => p.label)).toEqual([
      'HLS (fMP4)',
      'HLS (TS)',
      'DASH',
      'HTTP-TS',
      'DVR',
      'RTMP',
      'RTMPS',
      'RTSP',
      'RTSPS',
      'SRT',
    ]);
    expect(all.map((p) => p.kind)).toEqual([
      'live',
      'live',
      'live',
      'live',
      'dvr',
      'external',
      'external',
      'external',
      'external',
      'external',
    ]);
    expect(all.slice(0, 4).map((p) => p.type)).toEqual(['hls', 'hls', 'dash', 'httpts']);

    const some = protocolsFor({
      outputs: ['dash', 'srt'],
      endpoints: ALL_EP,
      support: MSE,
      needsToken: true,
      served: null,
      dvr: false,
    });
    expect(ids(some)).toEqual(['dash', 'srt']);
    expect(
      protocolsFor({ outputs: [], endpoints: ALL_EP, support: MSE, needsToken: false, served: null, dvr: false }),
    ).toEqual([]);
  });

  it('an external protocol needs its listener bound', () => {
    const outs: OutputName[] = ['rtmp', 'rtsp', 'srt'];
    const l = (endpoints: Endpoints) =>
      ids(protocolsFor({ outputs: outs, endpoints, support: MSE, needsToken: false, served: null, dvr: false }));
    expect(l({ http: 8080 })).toEqual([]);
    expect(l({ rtmps: 1936 })).toEqual(['rtmps']);
    expect(l({ rtmp: 1935, rtsps: 322 })).toEqual(['rtmp', 'rtsps']);
    expect(l({ srt: 9999 })).toEqual(['srt']);
    // A bound listener with its output off gives no tab.
    expect(
      ids(
        protocolsFor({
          outputs: ['hls'],
          endpoints: ALL_EP,
          support: MSE,
          needsToken: false,
          served: null,
          dvr: false,
        }),
      ),
    ).toEqual(['hls-fmp4', 'hls-ts']);
  });

  it('no engine, no live tab (no MSE: DASH and HTTP-TS are left out)', () => {
    const open = protocolsFor({
      outputs: ALL,
      endpoints: ALL_EP,
      support: NO_MSE,
      needsToken: false,
      served: null,
      dvr: false,
    });
    expect(ids(open)).toEqual(['hls-fmp4', 'hls-ts', 'rtmp', 'rtmps', 'rtsp', 'rtsps', 'srt']);
    // A protected stream never plays natively (its URL would hold a token): no live tab at all.
    const prot = protocolsFor({
      outputs: ALL,
      endpoints: ALL_EP,
      support: NO_MSE,
      needsToken: true,
      served: null,
      dvr: false,
    });
    expect(ids(prot)).toEqual(['rtmp', 'rtmps', 'rtsp', 'rtsps', 'srt']);
  });

  it('defaultProtocol: HLS (fMP4), else the first live, else DVR, else the first external', () => {
    const of = (outputs: OutputName[], dvr = false) =>
      defaultProtocol(protocolsFor({ outputs, endpoints: ALL_EP, support: MSE, needsToken: false, served: null, dvr }));
    expect(of(ALL, true)).toBe('hls-fmp4');
    expect(of(['httpts', 'dash', 'srt'], true)).toBe('dash');
    expect(of(['srt', 'rtmp'], true)).toBe('dvr');
    expect(of(['srt', 'rtmp'])).toBe('rtmp');
    expect(of([])).toBeUndefined();
  });
});

const H264 = 'avc1.64001F,mp4a.40.2';
const H265 = 'hvc1.1.6.L93.B0,mp4a.40.2';
const AV1 = 'av01.0.08M.08,mp4a.40.2';
const NO_HEVC = support({ canPlay: lacking('hvc1') });

const rung = (label: string, codecs: string) => renditionStat(label, { codecs });
const ladder = (...renditions: RenditionStat[]) => statsStatus('cam1', { renditions });
const source = (codec: string, codecs: string) => statsStatus('cam1', { tracks: [trackStat({ codec, codecs })] });

describe('protocolsFor, by codec', () => {
  /** The tabs in the page for st's own name, with every output on and DVR recording. */
  const tabs = (st: Status, s: Support = NO_HEVC) =>
    ids(
      protocolsFor({
        outputs: ALL,
        endpoints: { http: 8080 },
        support: s,
        needsToken: false,
        dvr: true,
        served: servedCodecs(st)[0] ?? null,
      }),
    );

  it('an H.265 rung on a browser without HEVC: fMP4 and DASH stay, HLS TS goes', () => {
    const st = ladder(rung('720p', H264), rung('540p', H265));
    expect(tabs(st)).toEqual(['hls-fmp4', 'dash', 'httpts', 'dvr']);
    // hls.js cannot play HEVC in TS, whatever the browser decodes.
    expect(tabs(st, MSE)).toEqual(['hls-fmp4', 'dash', 'httpts', 'dvr']);
  });

  it('HTTP-TS follows the first rendition, or the source without a ladder', () => {
    const st = ladder(rung('540p', H265), rung('360p', H264));
    expect(tabs(st)).toEqual(['hls-fmp4', 'dash', 'dvr']);
    expect(tabs(st, MSE)).toEqual(['hls-fmp4', 'dash', 'httpts', 'dvr']);
    expect(tabs(source('h265', 'hvc1.1.6.L93.B0'), MSE)).toEqual(['hls-fmp4', 'dash', 'httpts', 'dvr']);
    expect(tabs(ladder(rung('720p', AV1), rung('480p', H264)), MSE)).not.toContain('httpts');
  });

  it('an H.265 source with an H.264 ladder keeps HLS TS, HTTP-TS and DVR', () => {
    const st = statsStatus('cam1', {
      tracks: [trackStat({ codec: 'h265', codecs: 'hvc1.2.4.L120.B0' })],
      renditions: [rung('720p', H264), rung('360p', H264)],
    });
    expect(tabs(st)).toEqual(['hls-fmp4', 'hls-ts', 'dash', 'httpts', 'dvr']);
  });

  it('an AV1 rung beside H.264 rungs keeps HLS TS', () => {
    expect(tabs(ladder(rung('720p', AV1), rung('480p', H264)), MSE)).toContain('hls-ts');
    expect(tabs(ladder(rung('720p', AV1)), MSE)).toEqual(['hls-fmp4', 'dash', 'dvr']);
  });

  it('HLS TS and HTTP-TS ask the browser for an H.264 profile too', () => {
    const HIGH422 = 'avc1.7A0028,mp4a.40.2';
    const no422 = support({ canPlay: lacking('avc1.7A') });
    expect(tabs(source('h264', 'avc1.7A0028'), no422)).toEqual(['dvr']);
    // One H.264 rung it decodes is enough for HLS TS; HTTP-TS is the first rung alone.
    expect(tabs(ladder(rung('1080p', HIGH422), rung('720p', H264)), no422)).toEqual([
      'hls-fmp4',
      'hls-ts',
      'dash',
      'dvr',
    ]);
    expect(tabs(ladder(rung('720p', H264), rung('1080p', HIGH422)), no422)).toContain('httpts');
    // A codec the console does not know, or one nothing names, is never judged.
    const none = support({ canPlay: () => false });
    expect(tabs(source('mpeg2', 'mp2v.4.4'), none)).toEqual(['hls-ts', 'httpts', 'dvr']);
    expect(tabs(ladder(rung('720p', HIGH422), renditionStat('480p', { tracks: [] })), no422)).toContain('hls-ts');
  });

  it("an H.264 source keeps today's list", () => {
    expect(tabs(statsStatus('cam1'))).toEqual(['hls-fmp4', 'hls-ts', 'dash', 'httpts', 'dvr']);
  });

  it('a stream with sound only keeps every tab', () => {
    const st = statsStatus('cam1', { tracks: [trackStat({ kind: 'audio' })] });
    expect(tabs(st)).toEqual(['hls-fmp4', 'hls-ts', 'dash', 'httpts', 'dvr']);
  });

  it("an older server's status (no codecs) keeps today's list", () => {
    const today = ['hls-fmp4', 'hls-ts', 'dash', 'httpts', 'dvr'];
    expect(tabs(status('cam1'))).toEqual(today);
    expect(tabs(status('cam1', { tracks: [{ track: 0, kind: 'video', codec: 'h264' }] }))).toEqual(today);
  });

  it('native HLS asks the video element', () => {
    const safari = (canPlayNative: (c: string) => boolean) => support({ mse: false, nativeHls: true, canPlayNative });
    const st = ladder(rung('720p', H265));
    expect(
      tabs(
        st,
        safari(() => true),
      ),
    ).toEqual(['hls-fmp4', 'dvr']);
    expect(tabs(st, safari(lacking('hvc1')))).toEqual(['dvr']);
  });
});

describe('liveBlockedText', () => {
  const why = (id: 'hls-fmp4' | 'hls-ts' | 'httpts', st: Status, s: Support = NO_HEVC) =>
    liveBlockedText({ id, served: servedCodecs(st)[0] ?? null, support: s, needsToken: false });

  it('names each codec the browser cannot decode, once', () => {
    const none = support({ canPlay: lacking('hvc1', 'av01') });
    const st = ladder(rung('1080p', 'hvc1.2.4.L120.B0,mp4a.40.2'), rung('720p', H265), rung('540p', H265));
    expect(why('hls-fmp4', st)).toBe('This browser cannot play H.265 Main 10 or H.265 Main.');
    expect(why('hls-fmp4', ladder(rung('720p', AV1), rung('540p', H265)), none)).toBe(
      'This browser cannot play AV1 Main or H.265 Main.',
    );
    // The H.264 rung beside it is not to blame.
    expect(why('httpts', ladder(rung('540p', H265), rung('360p', H264)))).toBe('This browser cannot play H.265 Main.');
  });

  it('for HTTP-TS, names the first rung alone: the others never decide', () => {
    const none = support({ canPlay: lacking('hvc1', 'av01') });
    expect(why('httpts', ladder(rung('720p', H265), rung('540p', AV1)), none)).toBe(
      'This browser cannot play H.265 Main.',
    );
  });

  it('blames no codec the browser decodes when only the carriage rules it out', () => {
    expect(why('httpts', ladder(rung('720p', AV1)), MSE)).toBe(noEngineText('httpts', false));
    expect(why('hls-ts', ladder(rung('720p', H265)), MSE)).toBe(noEngineText('hls', false));
  });

  it('is null when it plays, and the engine text comes first', () => {
    expect(why('hls-fmp4', statsStatus('cam1'))).toBeNull();
    const nothing = support({ mse: false, canPlay: () => false });
    expect(why('hls-fmp4', statsStatus('cam1'), nothing)).toBe(noEngineText('hls', false));
  });
});
