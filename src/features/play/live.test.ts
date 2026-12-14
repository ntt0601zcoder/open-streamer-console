import { describe, expect, it } from 'vitest';
import { behindLive, HIDDEN_STOP_MS, LIVE_DRIFT_SEC, liveEdge } from './live';

/** A TimeRanges holding [start, end] pairs, in order. */
function ranges(...r: [number, number][]): TimeRanges {
  return {
    length: r.length,
    start: (i: number) => (r[i] as [number, number])[0],
    end: (i: number) => (r[i] as [number, number])[1],
  };
}

describe('live', () => {
  it('liveEdge prefers seekable, then buffered, else null', () => {
    expect(liveEdge({ seekable: ranges([0, 50], [60, 100]), buffered: ranges([90, 120]) })).toBe(100);
    expect(liveEdge({ seekable: ranges(), buffered: ranges([10, 20], [30, 42]) })).toBe(42);
    expect(liveEdge({ seekable: ranges(), buffered: ranges() })).toBeNull();
  });

  it('behindLive is false at exactly 10 s and true past it', () => {
    expect(LIVE_DRIFT_SEC).toBe(10);
    expect(HIDDEN_STOP_MS).toBe(60_000);
    expect(behindLive(100, 90)).toBe(false);
    expect(behindLive(100, 89.9)).toBe(true);
    expect(behindLive(100, 99)).toBe(false);
    expect(behindLive(null, 0)).toBe(false);
    expect(behindLive(100, 95, 2)).toBe(true);
  });
});
