import { describe, expect, it } from 'vitest';
import type { RungRow } from './draft';
import { applyPreset, NVENC_PRESETS, nextLabel, presetOf, QUALITY_PRESETS, X264_PRESETS } from './presets';

const rung = (o: Partial<RungRow> = {}): RungRow => ({
  id: 'r1',
  label: 'main',
  copy: false,
  height: '',
  bitrate: '',
  peak: '',
  encoder: 'nvenc',
  preset: 'p5',
  bframes: '-1',
  noFallback: true,
  ...o,
});

describe('presets', () => {
  it('applyPreset 720p sets 720 and 2500 and keeps the label', () => {
    const r = applyPreset(rung({ height: '1080', bitrate: '4500' }), '720p');
    expect(r).toEqual(rung({ height: '720', bitrate: '2500' }));
  });

  it('presetOf is custom when either differs', () => {
    expect(presetOf(rung({ height: '1080', bitrate: '4500' }))).toBe('1080p');
    expect(presetOf(rung({ height: '1080', bitrate: '4000' }))).toBe('custom');
    expect(presetOf(rung({ height: '1078', bitrate: '4500' }))).toBe('custom');
    expect(presetOf(rung())).toBe('custom');
  });

  it('nextLabel gives 720p, then 720p-2', () => {
    expect(nextLabel([], 720)).toBe('720p');
    expect(nextLabel([rung({ label: '720p' })], 720)).toBe('720p-2');
    expect(nextLabel([rung({ label: '720p' }), rung({ label: '720p-2' })], 720)).toBe('720p-3');
    expect(nextLabel([])).toBe('copy');
    expect(nextLabel([rung({ label: 'copy' })])).toBe('copy-2');
  });

  it('the quality presets run 2160p to 360p; x264 has ten presets and NVENC p1 to p7', () => {
    expect(QUALITY_PRESETS.map((p) => `${p.id} ${p.height} ${p.bitrate_kbps}`)).toEqual([
      '2160p 2160 15000',
      '1440p 1440 8000',
      '1080p 1080 4500',
      '720p 720 2500',
      '480p 480 1200',
      '360p 360 800',
    ]);
    expect(X264_PRESETS).toHaveLength(10);
    expect(X264_PRESETS[0]).toBe('ultrafast');
    expect(X264_PRESETS[9]).toBe('placebo');
    expect(NVENC_PRESETS).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
  });
});
