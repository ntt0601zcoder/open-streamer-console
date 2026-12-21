import { describe, expect, it } from 'vitest';
import { UNITS, X13_UNITS } from './x13';

describe('X13', () => {
  it("ten units in the server's order, with their off values", () => {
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
      ['outputs', 'outputs: {}'],
    ]);
    expect(UNITS).toHaveLength(10);
    expect(X13_UNITS.find((u) => u.unit === 'transcode.video')?.note).toBe(
      'Progressive pictures, keys where the source has them.',
    );
    expect(X13_UNITS.find((u) => u.unit === 'outputs')?.note).toMatch(/play_auth and srt_passphrase/);
  });
});
