import { describe, expect, it } from 'vitest';
import { status } from '../../test/streams';
import { renditionStat, statsStatus, trackStat } from '../../test/v201';
import { codecName, FALLBACK_CODECS, familyOf, servedCodecs, videoOf } from './codecs';

const H265 = 'hvc1.1.6.L93.B0';

describe('codec strings', () => {
  it('familyOf reads the prefix', () => {
    expect(familyOf('avc1.64001F')).toBe('h264');
    expect(familyOf('avc3.64001F')).toBe('h264');
    expect(familyOf('hvc1.1.6.L93.B0')).toBe('h265');
    expect(familyOf('hev1.1.6.L93.B0')).toBe('h265');
    expect(familyOf('av01.0.08M.08')).toBe('av1');
    expect(familyOf('mp4a.40.2')).toBe('aac');
    expect(familyOf('vp09.00.10.08')).toBe('other');
    expect(familyOf('')).toBe('other');
  });

  it.each([
    ['avc1.64001F', 'H.264 High'],
    ['avc1.42E01E', 'H.264 Baseline'],
    ['avc1.4D401F', 'H.264 Main'],
    ['avc1.4d401f', 'H.264 Main'],
    ['avc1.7A001F', 'H.264 High 4:2:2'],
    ['avc1.FF001F', 'H.264'],
    ['hvc1.2.4.L120.B0', 'H.265 Main 10'],
    ['hvc1.1.6.L93.B0', 'H.265 Main'],
    ['hvc1.4.10.L93.B0', 'H.265'],
    ['av01.0.08M.08', 'AV1 Main'],
    ['av01.0.08M.10', 'AV1 Main 10-bit'],
    ['av01.0.08M', 'AV1 Main'],
    ['mp4a.40.2', 'AAC'],
    ['vp09.00.10.08', 'vp09.00.10.08'],
  ])('codecName(%s) is %s', (codecs, name) => {
    expect(codecName(codecs)).toBe(name);
  });

  it('an unknown codec is redacted, as every text of the server is', () => {
    expect(codecName('rtmp://u:secret@h/x')).toBe('rtmp://xxxxx@h/x');
  });

  it('videoOf finds the video entry of a codecs string', () => {
    expect(videoOf('avc1.4D401F,mp4a.40.2')).toBe('avc1.4D401F');
    expect(videoOf('mp4a.40.2, hvc1.1.6.L93.B0')).toBe('hvc1.1.6.L93.B0');
    expect(videoOf('mp4a.40.2')).toBeNull();
    expect(videoOf('')).toBeNull();
  });
});

describe('servedCodecs', () => {
  it('no ladder: the stream name, with the source', () => {
    expect(servedCodecs(statsStatus('cam1'))).toEqual([
      { name: 'cam1', variants: [{ label: null, codecs: 'avc1.64001F,mp4a.40.2' }] },
    ]);
  });

  it('a ladder: the stream name with every rung, then each rung; never the source', () => {
    const st = statsStatus('cam1', {
      tracks: [trackStat({ codec: 'h265', codecs: 'hvc1.2.4.L120.B0' }), trackStat({ kind: 'audio' })],
      renditions: [
        renditionStat('720p', { codecs: 'avc1.64001F,mp4a.40.2' }),
        renditionStat('1080p', { codecs: `${H265},mp4a.40.2` }),
      ],
    });
    const sd = { label: '720p', codecs: 'avc1.64001F,mp4a.40.2' };
    const hd = { label: '1080p', codecs: `${H265},mp4a.40.2` };
    expect(servedCodecs(st)).toEqual([
      { name: 'cam1', variants: [sd, hd] },
      { name: 'cam1_720p', variants: [sd] },
      { name: 'cam1_1080p', variants: [hd] },
    ]);
  });

  it("a rung without its codecs string takes its tracks', and one not measured yet says nothing", () => {
    const st = statsStatus('cam1', {
      renditions: [
        renditionStat('720p'),
        renditionStat('540p', { tracks: [trackStat({ codec: 'h265', codecs: undefined })] }),
        renditionStat('360p', { tracks: [] }),
      ],
    });
    expect(servedCodecs(st)[0]?.variants.map((v) => v.codecs)).toEqual([
      'avc1.64001F,mp4a.40.2',
      FALLBACK_CODECS.h265,
      null,
    ]);
  });

  it('a known codec without its string stands as FALLBACK_CODECS; an unknown video says nothing', () => {
    const of = (...tracks: { codec: string; kind: string }[]) =>
      servedCodecs(status('cam1', { tracks: tracks.map((t, track) => ({ ...t, track })) }))[0]?.variants[0]?.codecs;
    const video = (codec: string) => ({ codec, kind: 'video' });
    const audio = (codec: string) => ({ codec, kind: 'audio' });
    expect(of(video('h264'), audio('aac'))).toBe('avc1.640028,mp4a.40.2');
    expect(of(audio('aac'), video('h265'))).toBe('hvc1.1.6.L120.B0,mp4a.40.2');
    expect(of(video('av1'))).toBe('av01.0.08M.08');
    expect(of(audio('aac'))).toBe('mp4a.40.2');
    expect(of(video('h264'), audio('unknown'))).toBe('avc1.640028');
    expect(of(video('unknown'), audio('aac'))).toBeNull();
  });

  it('an older status says nothing: no tracks, or a ladder it does not describe', () => {
    const nothing = [{ name: 'cam1', variants: [{ label: null, codecs: null }] }];
    expect(servedCodecs(status('cam1'))).toEqual(nothing);
    // A v2.0.0 server names a ladder's rungs in served only, and its tracks are the source's.
    const ladder = status('cam1', {
      served: ['cam1', 'cam1_720p'],
      tracks: [{ track: 0, kind: 'video', codec: 'h265' }],
    });
    expect(servedCodecs(ladder)).toEqual(nothing);
  });

  it('no status, nothing served', () => {
    expect(servedCodecs(undefined)).toEqual([]);
  });
});
