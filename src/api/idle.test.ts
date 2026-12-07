import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writePrefs } from '../lib/prefs';
import { signInForTest } from '../test/http';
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
    writePrefs({ recent: [], idleMinutes: 30 });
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
    writePrefs({ recent: [], idleMinutes: 15 });
    const remove = vi.spyOn(window, 'removeEventListener');
    const stop = startIdleTimer();
    stop();
    expect(remove).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(60 * 60_000);
    expect(currentSession()).not.toBeNull();
  });
});
