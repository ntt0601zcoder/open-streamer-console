import { describe, expect, it } from 'vitest';
import { keyframeEvery, liveOf, playlistText, segmentLength } from './segments';

describe('the live segments', () => {
  it('liveOf fills in the defaults, for a key left out and for 0', () => {
    expect(liveOf(undefined)).toEqual({ segment_sec: 2, window_segments: 6 });
    expect(liveOf({ segment_sec: 0, window_segments: 12 })).toEqual({ segment_sec: 2, window_segments: 12 });
    expect(liveOf({ segment_sec: 4 })).toEqual({ segment_sec: 4, window_segments: 6 });
  });

  // The table of the server's how-to, set-the-segment-length.md.
  it.each([
    [1, 1, 1],
    [1, 2, 2],
    [2, 1, 2],
    [2, 3, 3],
    [4, 3, 6],
    [4, 10, 10],
    [10, 3, 12],
    [10, 4, 12],
    [5, 0, 5],
  ])('segment_sec %i with a key frame every %i s makes segments of %i s', (sec, every, want) => {
    expect(segmentLength(sec, every)).toBe(want);
  });

  it('the interval is the ladder’s: none without one, or beside a copy, which keeps the source’s key frames', () => {
    const rung = { label: '720p', height: 720, bitrate_kbps: 2500 };
    expect(keyframeEvery(undefined)).toBe(0);
    expect(keyframeEvery({ video: { keyframe_interval_sec: 3 } })).toBe(0);
    expect(keyframeEvery({ renditions: [rung], video: { keyframe_interval_sec: 3 } })).toBe(3);
    expect(
      keyframeEvery({ renditions: [rung, { label: 'src', copy: true }], video: { keyframe_interval_sec: 3 } }),
    ).toBe(0);
  });

  it('playlistText gives the seconds, and says why when key frames make them longer', () => {
    expect(playlistText(liveOf(undefined), 0)).toBe('About 12 s');
    expect(playlistText({ segment_sec: 2, window_segments: 6 }, 3)).toBe(
      'About 18 s: key frames come every 3 s, so a segment lasts 3 s',
    );
  });
});
