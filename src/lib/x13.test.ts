import { describe, expect, it } from 'vitest';
import { UNITS, unitAt, unitsFor, X13_UNITS } from './x13';

describe('X13', () => {
  it('X13 has twelve units, playback_policy last, each with its off value', () => {
    expect(UNITS).toEqual([
      'inputs',
      'layout',
      'audio_language',
      'transcode.renditions',
      'transcode.audio',
      'transcode.watermark',
      'transcode.video',
      'thumbnail',
      'dvr',
      'live',
      'outputs',
      'playback_policy',
    ]);
    expect(X13_UNITS.map((u) => [u.unit, u.off])).toEqual([
      ['inputs', 'none'],
      ['layout', 'layout: [video, audio]'],
      ['audio_language', 'audio_language: ""'],
      ['transcode.renditions', 'transcode: {renditions: []}'],
      ['transcode.audio', 'transcode: {audio: {copy: true}}'],
      ['transcode.watermark', 'transcode: {watermark: {}}'],
      ['transcode.video', 'transcode: {video: {}}'],
      ['thumbnail', 'thumbnail: {}'],
      ['dvr', 'dvr: {}'],
      ['live', 'live: {}'],
      ['outputs', 'outputs: {}'],
      ['playback_policy', 'playback_policy: ""'],
    ]);
    expect(X13_UNITS.find((u) => u.unit === 'transcode.video')?.note).toBe(
      'Progressive pictures, keys where the source has them.',
    );
    expect(X13_UNITS.find((u) => u.unit === 'outputs')?.note).toMatch(/play_auth and srt_passphrase/);
    expect(X13_UNITS.find((u) => u.unit === 'playback_policy')?.note).toBe(
      'No policy: anyone may play, unless play_auth asks for a token.',
    );
  });

  it('unitsFor leaves out what a server older than v2.0.1 refuses', () => {
    expect(unitsFor(true)).toBe(X13_UNITS);
    const old = unitsFor(false).map((u) => u.unit);
    expect(UNITS.filter((u) => !old.includes(u))).toEqual(['transcode.video', 'live', 'playback_policy']);
  });

  it('names the unit that holds a key, by its path', () => {
    expect(unitAt('dvr.zz')).toBe('dvr');
    expect(unitAt('inputs[].zz')).toBe('inputs');
    expect(unitAt('outputs.push[].zz')).toBe('outputs');
    expect(unitAt('transcode.renditions[].zz')).toBe('transcode.renditions');
    for (const p of ['zz', 'transcode.zz', 'dvr_zz', 'livestream.zz']) expect(unitAt(p), p).toBeUndefined();
  });
});
