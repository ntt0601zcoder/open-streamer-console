/**
 * The DVR timeline's time axis: a linear map between [from, to] and
 * [0, width] pixels, and ticks on round local times, at most one per 80 px
 * and never more than 8, so a 1 h view ticks every 10 min and a 6 h view
 * every hour.
 */

export interface Tick {
  at: Date;
  label: string;
}

export interface Scale {
  x(t: Date): number;
  t(x: number): Date;
  ticks: Tick[];
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** The tick steps, smallest first. */
const STEPS: readonly number[] = [
  MIN,
  2 * MIN,
  5 * MIN,
  10 * MIN,
  15 * MIN,
  30 * MIN,
  HOUR,
  2 * HOUR,
  3 * HOUR,
  6 * HOUR,
  12 * HOUR,
  DAY,
  2 * DAY,
  7 * DAY,
  14 * DAY,
  30 * DAY,
  91 * DAY,
  182 * DAY,
  365 * DAY,
];

const MAX_TICKS = 8;
const TICK_PX = 80;

const pad = (n: number) => String(n).padStart(2, '0');

/** A tick's label: the local time, or the local date at midnight and for day steps ("12-07"). */
function labelOf(d: Date, step: number): string {
  const midnight = d.getHours() === 0 && d.getMinutes() === 0;
  if (step >= DAY || midnight) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function scale(from: Date, to: Date, width: number): Scale {
  const a = from.getTime();
  const span = Math.max(1, to.getTime() - a);
  const w = Math.max(1, width);
  const most = Math.max(2, Math.min(MAX_TICKS, Math.floor(w / TICK_PX)));
  const step = STEPS.find((s) => span / s <= most) ?? (STEPS[STEPS.length - 1] as number);
  // Round local times: align on the local clock, not on UTC.
  const off = -from.getTimezoneOffset() * MIN;
  const ticks: Tick[] = [];
  for (let at = Math.ceil((a + off) / step) * step - off; at <= a + span; at += step) {
    const d = new Date(at);
    ticks.push({ at: d, label: labelOf(d, step) });
  }
  return {
    x: (t) => ((t.getTime() - a) / span) * w,
    t: (x) => new Date(a + (x / w) * span),
    ticks,
  };
}
