import { describe, expect, it } from 'vitest';
import {
  formatAgo,
  formatBitrate,
  formatBytes,
  formatCount,
  formatDateTime,
  formatDuration,
  formatSince,
} from './format';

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

  it('formatAgo: just now (up to 60 s ahead too), 42 s ago, 5 min ago, 3 h 12 min ago, 2 d ago', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    const ago = (s: number) => new Date(now.getTime() - s * 1000);
    expect(formatAgo(ago(3), now)).toBe('just now');
    expect(formatAgo(ago(42), now)).toBe('42 s ago');
    expect(formatAgo(ago(5 * 60 + 20), now)).toBe('5 min ago');
    expect(formatAgo(ago(3 * 3600 + 12 * 60), now)).toBe('3 h 12 min ago');
    expect(formatAgo(ago(2 * 86400 + 7200), now)).toBe('2 d ago');
    expect(formatAgo('2026-12-07T09:59:00Z', now)).toBe('1 min ago');
    // A server clock up to 60 s ahead of this one reads "just now".
    expect(formatAgo(new Date(now.getTime() + 5_000), now)).toBe('just now');
    expect(formatAgo(new Date(now.getTime() + 60_000), now)).toBe('just now');
    // A larger skew is written out.
    const ahead = new Date(now.getTime() + 61_000);
    expect(formatAgo(ahead, now)).toBe(formatDateTime(ahead));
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
