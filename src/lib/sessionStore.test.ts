import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  allSessions,
  dropSession,
  endOf,
  type KeptSession,
  readSession,
  sessionKey,
  subscribeSessions,
  writeSession,
} from './sessionStore';

const A = 'http://10.0.0.5:8081';
const B = 'https://edge-2.example.net:8444';
const token = (c: string) => `ossi_${c.repeat(43)}`;
const kept = (o: Partial<KeptSession> = {}): KeptSession => ({
  token: token('a'),
  user: 'alice',
  expires: 2_000,
  active: 1_000,
  ...o,
});

afterEach(() => localStorage.clear());

describe('the kept sessions', () => {
  it('has one entry per server, with the known fields only', () => {
    expect(writeSession(A, { ...kept(), password: 'correct horse' } as KeptSession)).toBe(true);
    expect(writeSession(B, kept({ token: token('b'), user: 'bob' }))).toBe(true);
    expect(Object.keys(localStorage).sort()).toEqual([sessionKey(A), sessionKey(B)]);
    expect(JSON.parse(localStorage.getItem(sessionKey(A)) ?? '')).toEqual(kept());
    expect(readSession(B)?.user).toBe('bob');
    expect(allSessions().map((s) => s.url)).toEqual(expect.arrayContaining([A, B]));
  });

  it('reads only what login answers as a token, and drops an entry it cannot read', () => {
    const bad = [
      'not json',
      'null',
      JSON.stringify({ ...kept(), token: 'Basic YWxpY2U6cHc=' }),
      JSON.stringify({ ...kept(), token: `${token('a')}\n` }),
      JSON.stringify({ ...kept(), user: '' }),
      JSON.stringify({ ...kept(), expires: 'soon' }),
    ];
    for (const raw of bad) {
      localStorage.setItem(sessionKey(A), raw);
      expect(readSession(A)).toBeNull();
      expect(allSessions()).toEqual([]);
      expect(localStorage.length).toBe(0);
    }
  });

  it('drops an entry only for its own token', () => {
    writeSession(A, kept());
    expect(dropSession(A, token('z'))).toBe(false);
    expect(readSession(A)).not.toBeNull();
    expect(dropSession(A, token('a'))).toBe(true);
    expect(dropSession(A, token('a'))).toBe(false);
    expect(localStorage.length).toBe(0);
  });

  it('says when the browser refuses storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(writeSession(A, kept())).toBe(false);
  });

  it('ends at its end, or after the idle limit', () => {
    const s = kept({ active: 0, expires: 100 * 60_000 });
    expect(endOf(s, 15 * 60_000 - 1, 15)).toBeNull();
    expect(endOf(s, 15 * 60_000, 15)).toBe('idle');
    expect(endOf(s, 99 * 60_000, 0)).toBeNull();
    expect(endOf(s, 100 * 60_000, 0)).toBe('expired');
  });

  it('tells of a change here and in another tab, not of the prefs', () => {
    const cb = vi.fn();
    const off = subscribeSessions(cb);
    writeSession(A, kept());
    expect(cb).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new StorageEvent('storage', { key: sessionKey(A) }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'osc.prefs' }));
    expect(cb).toHaveBeenCalledTimes(2);
    off();
    dropSession(A, token('a'));
    expect(cb).toHaveBeenCalledTimes(2);
  });
});
