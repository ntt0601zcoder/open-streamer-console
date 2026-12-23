import { describe, expect, it } from 'vitest';
import {
  behindLive,
  bufferEdge,
  driftLimit,
  HIDDEN_STOP_MS,
  LIVE_DRIFT_SEC,
  liveEdge,
  RETRY_BUDGET_MS,
  retryDelay,
} from './live';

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
    // jsdom's video has neither.
    expect(liveEdge({})).toBeNull();
  });

  it('behindLive is false at exactly the limit and true past it', () => {
    expect(HIDDEN_STOP_MS).toBe(60_000);
    expect(behindLive(100, 90, 10)).toBe(false);
    expect(behindLive(100, 89.9, 10)).toBe(true);
    expect(behindLive(100, 99, 10)).toBe(false);
    expect(behindLive(null, 0, 10)).toBe(false);
    expect(behindLive(100, 95, 2)).toBe(true);
  });

  it("driftLimit is a segment past the engine's own delay of three, and never under 10 s", () => {
    expect(LIVE_DRIFT_SEC).toBe(10);
    // Segments of 1, 2, 4, 6 and 10 s.
    expect([3, 6, 12, 18, 30].map(driftLimit)).toEqual([10, 10, 16, 24, 40]);
    expect(driftLimit(0)).toBe(10);
  });

  it('bufferEdge is 1 s before the end of the last buffered range, inside it, or null with none', () => {
    expect(bufferEdge(ranges([0, 50], [60, 100]))).toBe(99);
    expect(bufferEdge(ranges([0, 50], [60, 60.4]))).toBe(60);
    expect(bufferEdge(ranges())).toBeNull();
  });

  it('retries wait 3 s, then 5 s, then every 10 s, at most 1 minute in all', () => {
    expect(RETRY_BUDGET_MS).toBe(60_000);
    const waits: number[] = [];
    for (let i = 0; i < 20; i++) {
      const d = retryDelay(i);
      if (d === null) break;
      waits.push(d);
    }
    expect(waits).toEqual([3000, 5000, 10_000, 10_000, 10_000, 10_000, 10_000]);
    expect(waits.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(RETRY_BUDGET_MS);
    expect(retryDelay(7)).toBeNull();
    expect(retryDelay(-1)).toBeNull();
  });
});
