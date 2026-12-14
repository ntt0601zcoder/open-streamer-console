import { describe, expect, it } from 'vitest';
import { defaultProtocol, type Protocol, protocolsFor } from './protocols';
import type { Endpoints, OutputName } from './urls';

const MSE = { mse: true, managedMse: false, nativeHls: false };
const NO_MSE = { mse: false, managedMse: false, nativeHls: true };
const ALL_EP: Endpoints = { http: 8080, rtmp: 1935, rtmps: 1936, rtsp: 554, rtsps: 322, srt: 9999 };
const ALL: OutputName[] = ['hls', 'dash', 'httpts', 'rtmp', 'rtsp', 'srt'];

const ids = (l: Protocol[]) => l.map((p) => p.id);

describe('protocolsFor', () => {
  it('live first, then DVR, then external, each only when served', () => {
    const all = protocolsFor({ outputs: ALL, endpoints: ALL_EP, support: MSE, needsToken: false, dvr: true });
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
      dvr: false,
    });
    expect(ids(some)).toEqual(['dash', 'srt']);
    expect(protocolsFor({ outputs: [], endpoints: ALL_EP, support: MSE, needsToken: false, dvr: false })).toEqual([]);
  });

  it('an external protocol needs its listener bound', () => {
    const outs: OutputName[] = ['rtmp', 'rtsp', 'srt'];
    const l = (endpoints: Endpoints) =>
      ids(protocolsFor({ outputs: outs, endpoints, support: MSE, needsToken: false, dvr: false }));
    expect(l({ http: 8080 })).toEqual([]);
    expect(l({ rtmps: 1936 })).toEqual(['rtmps']);
    expect(l({ rtmp: 1935, rtsps: 322 })).toEqual(['rtmp', 'rtsps']);
    expect(l({ srt: 9999 })).toEqual(['srt']);
    // A bound listener with its output off gives no tab.
    expect(
      ids(protocolsFor({ outputs: ['hls'], endpoints: ALL_EP, support: MSE, needsToken: false, dvr: false })),
    ).toEqual(['hls-fmp4', 'hls-ts']);
  });

  it('no engine, no live tab (no MSE: DASH and HTTP-TS are left out)', () => {
    const open = protocolsFor({ outputs: ALL, endpoints: ALL_EP, support: NO_MSE, needsToken: false, dvr: false });
    expect(ids(open)).toEqual(['hls-fmp4', 'hls-ts', 'rtmp', 'rtmps', 'rtsp', 'rtsps', 'srt']);
    // A protected stream never plays natively (its URL would hold a token): no live tab at all.
    const prot = protocolsFor({ outputs: ALL, endpoints: ALL_EP, support: NO_MSE, needsToken: true, dvr: false });
    expect(ids(prot)).toEqual(['rtmp', 'rtmps', 'rtsp', 'rtsps', 'srt']);
  });

  it('defaultProtocol: HLS (fMP4), else the first live, else DVR, else the first external', () => {
    const of = (outputs: OutputName[], dvr = false) =>
      defaultProtocol(protocolsFor({ outputs, endpoints: ALL_EP, support: MSE, needsToken: false, dvr }));
    expect(of(ALL, true)).toBe('hls-fmp4');
    expect(of(['httpts', 'dash', 'srt'], true)).toBe('dash');
    expect(of(['srt', 'rtmp'], true)).toBe('dvr');
    expect(of(['srt', 'rtmp'])).toBe('rtmp');
    expect(of([])).toBeUndefined();
  });
});
