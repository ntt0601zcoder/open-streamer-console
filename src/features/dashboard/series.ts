/**
 * A stat card's sparkline series: the newest reads, in the component's
 * state only (never stored). At most SERIES_MAX points, so a dashboard left
 * open on a wall for a day holds as little as one left open for a minute.
 */
export const SERIES_MAX = 30;

/** s with v appended, keeping the newest max points; s is left alone. */
export function pushPoint(s: readonly number[], v: number, max = SERIES_MAX): number[] {
  const next = [...s, v];
  return next.length > max ? next.slice(next.length - max) : next;
}
