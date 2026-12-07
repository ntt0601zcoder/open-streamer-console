import { describe, expect, it } from 'vitest';
import { scale } from './scale';

const HOUR = 3_600_000;
const MIN = 60_000;
// Local times, so the ticks land on round local times whatever the zone the tests run in.
const at = (h: number, m = 0) => new Date(2026, 11, 7, h, m);

const steps = (ticks: { at: Date }[]) => ticks.slice(1).map((t, i) => t.at.getTime() - (ticks[i]?.at.getTime() ?? 0));

describe('scale', () => {
  it('x and t are inverse', () => {
    const s = scale(at(10), at(16), 960);
    expect(s.x(at(10))).toBe(0);
    expect(s.x(at(16))).toBe(960);
    expect(s.x(at(13))).toBe(480);
    for (const x of [0, 1, 123.5, 480, 959, 960]) expect(s.x(s.t(x))).toBeCloseTo(x, 6);
    for (const d of [at(10), at(11, 17), at(15, 59)]) expect(s.t(s.x(d)).getTime()).toBeCloseTo(d.getTime(), 0);
  });

  it('hourly ticks for 6 h, 10-min for 1 h', () => {
    const six = scale(at(10), at(16), 960);
    expect(six.ticks.map((t) => t.label)).toEqual(['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00']);
    expect(new Set(steps(six.ticks))).toEqual(new Set([HOUR]));

    const one = scale(at(10, 3), at(11, 3), 960);
    expect(one.ticks.map((t) => t.label)).toEqual(['10:10', '10:20', '10:30', '10:40', '10:50', '11:00']);
    expect(new Set(steps(one.ticks))).toEqual(new Set([10 * MIN]));
  });

  it('a narrow axis ticks less often, and a day boundary shows the date', () => {
    const narrow = scale(at(10), at(11), 320);
    expect(steps(narrow.ticks)[0]).toBe(15 * MIN);
    const day = scale(at(0), new Date(2026, 11, 8, 0), 960);
    expect(day.ticks[0]?.label).toBe('12-07');
    expect(day.ticks.at(-1)?.label).toBe('12-08');
    expect(day.ticks[1]?.label).toBe('03:00');
  });

  it('a span of weeks ticks by days, and a zero span or width does not divide by zero', () => {
    const weeks = scale(at(0), new Date(2026, 11, 21), 960);
    expect(weeks.ticks.every((t) => /^\d\d-\d\d$/.test(t.label))).toBe(true);
    const flat = scale(at(10), at(10), 0);
    expect(Number.isFinite(flat.x(at(11)))).toBe(true);
    expect(Number.isFinite(flat.t(5).getTime())).toBe(true);
  });
});
