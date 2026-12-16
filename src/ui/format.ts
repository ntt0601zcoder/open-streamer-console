/** Shared number and time formats. Numbers are shown with tabular-nums (base.css). */

const count = new Intl.NumberFormat('en-US');

/** 1204 → "1,204". */
export function formatCount(n: number): string {
  return count.format(n);
}

/** Seconds as R-CN15 writes them: "30 s", "2 min", "1 h 30 min", "2 d 1 h". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m === 0 ? `${h} h` : `${h} h ${m} min`;
  }
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  return h === 0 ? `${d} d` : `${d} d ${h} h`;
}

function dateOf(t: string | Date | null | undefined): Date | null {
  if (t === null || t === undefined) return null;
  const d = typeof t === 'string' ? new Date(t) : t;
  return Number.isNaN(d.getTime()) ? null : d;
}

/** How long ago t was, as formatDuration; "—" for none. A time ahead of now is "0 s". */
export function formatSince(t: string | Date | null | undefined, now: Date = new Date()): string {
  const d = dateOf(t);
  if (d === null) return '—';
  return formatDuration((now.getTime() - d.getTime()) / 1000);
}

/** How far ahead of this clock a time may be and still read "just now": a server clock slightly ahead. */
const AHEAD_JUST_NOW_S = 60;

/**
 * How long ago t was, for a past event: "just now" under 10 s, "42 s ago",
 * "5 min ago", "3 h 12 min ago", then "2 d ago". A time up to 60 s ahead
 * of now (the server's clock slightly ahead of this one) is "just now"; a
 * larger skew is written out with formatDateTime.
 */
export function formatAgo(t: string | Date, now: Date = new Date()): string {
  const d = dateOf(t);
  if (d === null) return '—';
  const ms = now.getTime() - d.getTime();
  if (ms < -AHEAD_JUST_NOW_S * 1000) return formatDateTime(d);
  const s = Math.floor(ms / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

const UNITS = ['KiB', 'MiB', 'GiB', 'TiB'];

/** Bytes in binary units: "512 B", "1.5 KiB". */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(1)} ${UNITS[i]}`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Local date and time, sortable: "2026-12-07 09:05:03"; "—" when unreadable. */
export function formatDateTime(t: string | Date): string {
  const d = dateOf(t);
  if (d === null) return '—';
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

const MBITS = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Bits per second: "850 kbit/s" below 1 Mbit/s, "4.2 Mbit/s" (one decimal) from there. */
export function formatBitrate(bps: number): string {
  const kbit = Math.round(bps / 1000);
  if (kbit < 1000) return `${formatCount(Math.max(0, kbit))} kbit/s`;
  return `${MBITS.format(bps / 1_000_000)} Mbit/s`;
}
