import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writePrefs } from '../lib/prefs';
import { signInForTest } from '../test/http';
import { holdActivity } from './activity';
import { startIdleTimer } from './idle';
import { currentSession, onSession, type SignOutReason, signOut } from './session';

let reasons: (SignOutReason | undefined)[];
let off: () => void;

beforeEach(async () => {
  await signInForTest();
  reasons = [];
  off = onSession((s, r) => {
    if (s === null) reasons.push(r);
  });
  vi.useFakeTimers();
});

afterEach(() => {
  off();
  vi.useRealTimers();
  signOut('user');
  localStorage.clear();
});

describe('startIdleTimer', () => {
  it('with 0, nothing ever signs out', () => {
    const st = vi.spyOn(globalThis, 'setTimeout');
    const stop = startIdleTimer();
    vi.advanceTimersByTime(24 * 60 * 60_000);
    expect(currentSession()).not.toBeNull();
    expect(st).not.toHaveBeenCalled();
    stop();
  });

  it('with 30, 30 min without input signs out with idle; a keydown resets it', () => {
    writePrefs({ recent: [], idleMinutes: 30, autoplay: true });
    const stop = startIdleTimer();
    vi.advanceTimersByTime(29 * 60_000);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    vi.advanceTimersByTime(29 * 60_000);
    expect(currentSession()).not.toBeNull();
    document.body.dispatchEvent(new Event('pointermove', { bubbles: true }));
    vi.advanceTimersByTime(30 * 60_000 - 1);
    expect(currentSession()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(currentSession()).toBeNull();
    expect(reasons).toEqual(['idle']);
    stop();
  });

  it('stop ends the timer and stops listening', () => {
    writePrefs({ recent: [], idleMinutes: 15, autoplay: true });
    const remove = vi.spyOn(window, 'removeEventListener');
    const stop = startIdleTimer();
    stop();
    expect(remove).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(60 * 60_000);
    expect(currentSession()).not.toBeNull();
  });

  it('a sleep past the limit signs out at the first input, though no timer fired (I1)', () => {
    writePrefs({ recent: [], idleMinutes: 15, autoplay: true });
    const st = vi.spyOn(globalThis, 'setTimeout');
    const stop = startIdleTimer();
    vi.advanceTimersByTime(5 * 60_000);
    // The machine sleeps: the wall clock moves on, the page's timers do not.
    vi.setSystemTime(Date.now() + 12 * 60 * 60_000);
    expect(currentSession()).not.toBeNull();
    const armed = st.mock.calls.length;
    window.dispatchEvent(new Event('pointermove'));
    expect(currentSession()).toBeNull();
    expect(reasons).toEqual(['idle']);
    // Signed out, not re-armed.
    expect(st.mock.calls.length).toBe(armed);
    stop();
  });

  it('a sleep past the limit signs out when the tab is shown again (I1)', () => {
    writePrefs({ recent: [], idleMinutes: 15, autoplay: true });
    const stop = startIdleTimer();
    vi.setSystemTime(Date.now() + 16 * 60_000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(currentSession()).toBeNull();
    expect(reasons).toEqual(['idle']);
    stop();
  });

  it('a short sleep keeps the session, and the timer counts from the last input', () => {
    writePrefs({ recent: [], idleMinutes: 15, autoplay: true });
    const stop = startIdleTimer();
    vi.setSystemTime(Date.now() + 10 * 60_000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(currentSession()).not.toBeNull();
    // 5 min are left of the 15 since the start.
    vi.advanceTimersByTime(5 * 60_000 - 1);
    expect(currentSession()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(currentSession()).toBeNull();
    stop();
  });

  it('an upload in flight holds the session; its end counts as input (m8)', () => {
    writePrefs({ recent: [], idleMinutes: 15, autoplay: true });
    const stop = startIdleTimer();
    const release = holdActivity();
    vi.advanceTimersByTime(60 * 60_000);
    expect(currentSession()).not.toBeNull();
    vi.advanceTimersByTime(10 * 60_000);
    release();
    release();
    vi.advanceTimersByTime(15 * 60_000 - 1);
    expect(currentSession()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(currentSession()).toBeNull();
    expect(reasons).toEqual(['idle']);
    stop();
  });
});
