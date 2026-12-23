import { describe, expect, it } from 'vitest';
import type { Rendition } from '../../../api/contract';
import {
  bframesDefault,
  CODECS,
  codecOf,
  encoderOf,
  FRAMERATE_RE,
  FRAMERATE_SUGGESTIONS,
  framerateFps,
  MAX_H,
  MAX_W,
  NVENC_DEFAULT,
  NVENC_PRESETS,
  normalRung,
  presetsFor,
} from './codecs';

const X26X = [
  'ultrafast',
  'superfast',
  'veryfast',
  'faster',
  'fast',
  'medium',
  'slow',
  'slower',
  'veryslow',
  'placebo',
];
const P = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
const SVT = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13'];

describe('codecs', () => {
  it("the table is the amendment's", () => {
    expect(CODECS).toEqual({
      h264: {
        label: 'H.264',
        software: 'x264',
        profiles: ['high', 'main', 'baseline'],
        levels: ['3.0', '3.1', '3.2', '4.0', '4.1', '4.2', '5.0', '5.1', '5.2'],
        softwarePresets: X26X,
        softwareDefault: 'veryfast',
        bframes: true,
        minSide: 2,
      },
      h265: {
        label: 'H.265 (HEVC)',
        software: 'x265',
        profiles: ['main', 'main10'],
        levels: ['3.0', '3.1', '4.0', '4.1', '5.0', '5.1', '5.2', '6.0', '6.1', '6.2'],
        softwarePresets: X26X,
        softwareDefault: 'veryfast',
        bframes: true,
        minSide: 64,
      },
      av1: {
        label: 'AV1',
        software: 'svtav1',
        profiles: ['main'],
        levels: [],
        softwarePresets: SVT,
        softwareDefault: '10',
        bframes: false,
        minSide: 64,
      },
    });
    expect([MAX_W, MAX_H, NVENC_DEFAULT]).toEqual([7680, 4320, 'p4']);
    expect(NVENC_PRESETS).toEqual(P);
  });

  it('codecOf reads an empty codec, and one it does not know, as h264', () => {
    expect([codecOf(''), codecOf(undefined), codecOf('vp9'), codecOf('toString')]).toEqual(Array(4).fill('h264'));
    expect([codecOf('h265'), codecOf('av1')]).toEqual(['h265', 'av1']);
  });

  it("encoderOf is the rung's own, or the codec's software encoder", () => {
    expect(encoderOf({})).toBe('x264');
    expect(encoderOf({ codec: 'h265' })).toBe('x265');
    expect(encoderOf({ codec: 'av1', encoder: '' })).toBe('svtav1');
    expect(encoderOf({ codec: 'av1', encoder: 'nvenc' })).toBe('nvenc');
  });

  it('presetsFor follows the codec and the encoder', () => {
    expect(presetsFor('av1', 'svtav1')).toEqual({ list: SVT, dflt: '10' });
    expect(presetsFor('h265', 'nvenc')).toEqual({ list: P, dflt: 'p4' });
    expect(presetsFor('h265', 'x265')).toEqual({ list: X26X, dflt: 'veryfast' });
  });

  it('bframesDefault says what a number left out means', () => {
    expect(bframesDefault('h264', '')).toBe('Encoder default (2)');
    expect(bframesDefault('h264', 'baseline')).toBe('None (baseline has no B-frames)');
    expect(bframesDefault('h265', 'main10')).toBe('Encoder default (2)');
    expect(bframesDefault('av1', '')).toBe('None (AV1 has no B-frames)');
  });

  it('framerateFps', () => {
    expect(framerateFps('25')).toBe(25);
    expect(framerateFps('30000/1001')).toBeCloseTo(29.97002997, 8);
    expect(framerateFps('23.976')).toBe(24000 / 1001);
    expect(framerateFps('29.97')).toBe(30000 / 1001);
    expect(framerateFps('59.94')).toBe(60000 / 1001);
    expect([framerateFps('1'), framerateFps('120')]).toEqual([1, 120]);
    for (const s of ['', '0', '121', '1/2', '30.5', '1/0', 'abc', '+25', '025', ' 25'])
      expect(framerateFps(s), s).toBeNull();
    for (const s of FRAMERATE_SUGGESTIONS) {
      expect(s).toMatch(FRAMERATE_RE);
      expect(framerateFps(s), s).not.toBeNull();
    }
  });

  it('normalRung leaves out every written default (D9), and nothing else', () => {
    const rung = (o: Partial<Rendition>): Rendition => ({ label: 'hd', height: 720, bitrate_kbps: 2500, ...o });
    const same = (o: Partial<Rendition>, left: Partial<Rendition> = {}) =>
      expect(normalRung(rung(o)), JSON.stringify(o)).toEqual(rung(left));
    same({ codec: 'h264' });
    same({ encoder: 'x264' });
    same({ codec: 'h264', encoder: 'x264', profile: 'high', preset: 'veryfast' });
    same({ codec: 'h265', encoder: 'x265', profile: 'main', preset: 'veryfast' }, { codec: 'h265' });
    same({ codec: 'av1', encoder: 'svtav1', profile: 'main', preset: '10' }, { codec: 'av1' });
    same({ encoder: 'nvenc', preset: 'p4' }, { encoder: 'nvenc' });
    same({ width: 1280, resize_mode: 'pad' }, { width: 1280 });
    same({ codec: '', preset: '', level: '', framerate: '', width: 0, no_fallback: false });
    // The default number of B-frames, and none where there are none; a written 0 is none, as -1 is.
    same({ b_frames: 2 });
    same({ codec: 'h265', b_frames: 2 }, { codec: 'h265' });
    same({ profile: 'baseline', b_frames: 0 }, { profile: 'baseline' });
    same({ codec: 'av1', b_frames: -1 }, { codec: 'av1' });
    same({ b_frames: -1 }, { b_frames: 0 });
    // Not defaults: kept.
    for (const o of [
      { profile: 'main' },
      { preset: 'fast' },
      { encoder: 'nvenc', preset: 'veryfast' },
      { codec: 'h265', profile: 'main10', level: '5.1' },
      { codec: 'h265', encoder: 'x264', preset: 'veryfast' },
      { width: 1280, resize_mode: 'crop' },
      { resize_mode: 'pad' },
      { b_frames: 0, framerate: '25' },
      { b_frames: 3 },
    ] as Partial<Rendition>[])
      same(o, o);
    expect(normalRung({ label: 'src', copy: true })).toEqual({ label: 'src', copy: true });
    // A codec it does not know: nothing is judged against the table.
    same({ codec: 'vp9' as 'av1', profile: 'high' }, { codec: 'vp9' as 'av1', profile: 'high' });
  });
});
