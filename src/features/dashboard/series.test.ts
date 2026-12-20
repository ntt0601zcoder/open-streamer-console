import { describe, expect, it } from 'vitest';
import { pushPoint, SERIES_MAX } from './series';

describe('series', () => {
  it('pushPoint keeps the newest 30', () => {
    expect(SERIES_MAX).toBe(30);
    let s: number[] = [];
    for (let i = 1; i <= 45; i++) s = pushPoint(s, i);
    expect(s).toHaveLength(30);
    expect(s[0]).toBe(16);
    expect(s.at(-1)).toBe(45);
  });

  it('pushPoint returns a new array and leaves its input alone', () => {
    const before = [1, 2];
    const after = pushPoint(before, 3, 2);
    expect(after).toEqual([2, 3]);
    expect(before).toEqual([1, 2]);
  });
});
