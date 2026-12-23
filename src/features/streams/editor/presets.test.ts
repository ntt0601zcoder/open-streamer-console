import { describe, expect, it } from 'vitest';
import type { RungRow } from './draft';
import { applyPreset, nextLabel, presetOf, QUALITY_PRESETS, SOFTWARE_PRESETS } from './presets';

const rung = (o: Partial<RungRow> = {}): RungRow => ({
  id: 'r1',
  label: 'main',
  copy: false,
  codec: 'h265',
  profile: 'main10',
  level: '5.1',
  width: '1280',
  resize: 'crop',
  framerate: '25',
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
  it('applyPreset 720p sets 720 and 2500, clears the width and its fit, and keeps the rest', () => {
    const r = applyPreset(rung({ height: '1080', bitrate: '4500' }), '720p');
    expect(r).toEqual(rung({ height: '720', bitrate: '2500', width: '', resize: '' }));
  });

  it('presetOf is custom when either differs, or a width is set', () => {
    expect(presetOf(rung({ width: '', height: '1080', bitrate: '4500' }))).toBe('1080p');
    expect(presetOf(rung({ width: '', height: '1080', bitrate: '4000' }))).toBe('custom');
    expect(presetOf(rung({ width: '', height: '1078', bitrate: '4500' }))).toBe('custom');
    expect(presetOf(rung({ width: '1280', height: '1080', bitrate: '4500' }))).toBe('custom');
    expect(presetOf(rung())).toBe('custom');
  });

  it('nextLabel gives 720p, then 720p-2', () => {
    expect(nextLabel([], 720)).toBe('720p');
    expect(nextLabel([rung({ label: '720p' })], 720)).toBe('720p-2');
    expect(nextLabel([rung({ label: '720p' }), rung({ label: '720p-2' })], 720)).toBe('720p-3');
    expect(nextLabel([])).toBe('copy');
    expect(nextLabel([rung({ label: 'copy' })])).toBe('copy-2');
  });

  it('the quality presets run 2160p to 360p', () => {
    expect(QUALITY_PRESETS.map((p) => `${p.id} ${p.height} ${p.bitrate_kbps}`)).toEqual([
      '2160p 2160 15000',
      '1440p 1440 8000',
      '1080p 1080 4500',
      '720p 720 2500',
      '480p 480 1200',
      '360p 360 800',
    ]);
  });

  it('placebo is offered, last: the slowest', () => {
    expect(SOFTWARE_PRESETS).toHaveLength(10);
    expect(SOFTWARE_PRESETS[0]).toBe('ultrafast');
    expect(SOFTWARE_PRESETS[8]).toBe('veryslow');
    expect(SOFTWARE_PRESETS[9]).toBe('placebo');
  });
});
