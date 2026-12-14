import { describe, expect, it } from 'vitest';
import { formatBitrate, formatBytes, formatCount, formatDateTime, formatDuration, formatSince } from './format';

describe('format', () => {
  it('counts with group separators', () => {
    expect(formatCount(1204)).toBe('1,204');
    expect(formatCount(0)).toBe('0');
  });

  it('durations as R-CN15 writes them', () => {
    expect(formatDuration(0)).toBe('0 s');
    expect(formatDuration(30)).toBe('30 s');
    expect(formatDuration(59.6)).toBe('59 s');
    expect(formatDuration(120)).toBe('2 min');
    expect(formatDuration(3599)).toBe('59 min');
    expect(formatDuration(3600)).toBe('1 h');
    expect(formatDuration(5400)).toBe('1 h 30 min');
    expect(formatDuration(2 * 86400 + 3600)).toBe('2 d 1 h');
    expect(formatDuration(-5)).toBe('0 s');
    expect(formatDuration(Number.NaN)).toBe('—');
  });

  it('since a time', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    expect(formatSince('2026-12-07T09:58:00Z', now)).toBe('2 min');
    expect(formatSince(null, now)).toBe('—');
    expect(formatSince(undefined, now)).toBe('—');
    expect(formatSince('not a time', now)).toBe('—');
    expect(formatSince('2026-12-07T10:00:05Z', now)).toBe('0 s');
  });

  it('bytes in binary units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KiB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MiB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.0 GiB');
    expect(formatBytes(2 * 1024 ** 4)).toBe('2.0 TiB');
  });

  it('date and time, local, sortable', () => {
    const d = new Date(2026, 11, 7, 9, 5, 3);
    expect(formatDateTime(d)).toBe('2026-12-07 09:05:03');
    expect(formatDateTime('2026-12-07T09:05:03')).toBe('2026-12-07 09:05:03');
    expect(formatDateTime('nope')).toBe('—');
  });

  it('formatBitrate: 850 kbit/s, 4.2 Mbit/s', () => {
    expect(formatBitrate(850_000)).toBe('850 kbit/s');
    expect(formatBitrate(999_400)).toBe('999 kbit/s');
    expect(formatBitrate(999_600)).toBe('1.0 Mbit/s');
    expect(formatBitrate(1_000_000)).toBe('1.0 Mbit/s');
    expect(formatBitrate(4_240_000)).toBe('4.2 Mbit/s');
    expect(formatBitrate(1_234_000_000)).toBe('1,234.0 Mbit/s');
    expect(formatBitrate(0)).toBe('0 kbit/s');
  });
});
