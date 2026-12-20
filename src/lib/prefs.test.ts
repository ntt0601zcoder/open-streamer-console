import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_RECENT, PREFS_KEY, type Prefs, readPrefs, subscribePrefs, withRecent, writePrefs } from './prefs';

afterEach(() => {
  localStorage.clear();
});

describe('prefs', () => {
  it('keeps at most 5 recent addresses', () => {
    let p = readPrefs();
    for (let i = 1; i <= 7; i++) p = withRecent(p, `http://h${i}:1`);
    expect(p.recent).toEqual(['http://h7:1', 'http://h6:1', 'http://h5:1', 'http://h4:1', 'http://h3:1']);
    p = withRecent(p, 'http://h4:1');
    expect(p.recent[0]).toBe('http://h4:1');
    expect(p.recent).toHaveLength(MAX_RECENT);
    writePrefs({ ...p, recent: Array.from({ length: 9 }, (_, i) => `http://x${i}:1`) });
    expect(readPrefs().recent).toHaveLength(MAX_RECENT);
  });

  it('idleMinutes defaults to 0', () => {
    expect(readPrefs()).toEqual({ recent: [], idleMinutes: 0, autoplay: true });
    localStorage.setItem(PREFS_KEY, JSON.stringify({ idleMinutes: 7 }));
    expect(readPrefs().idleMinutes).toBe(0);
    localStorage.setItem(PREFS_KEY, '{not json');
    expect(readPrefs()).toEqual({ recent: [], idleMinutes: 0, autoplay: true });
    localStorage.setItem(PREFS_KEY, 'null');
    expect(readPrefs().idleMinutes).toBe(0);
  });

  it('round-trips every field', () => {
    const p: Prefs = {
      lastServerUrl: 'https://h:8443',
      lastUser: 'alice',
      recent: ['http://10.0.0.5:8081'],
      theme: 'dark',
      idleMinutes: 30,
      autoplay: false,
    };
    writePrefs(p);
    expect(readPrefs()).toEqual(p);
  });

  it('never writes a password field passed in', () => {
    const p = { ...readPrefs(), lastUser: 'alice', password: 'hunter2hunter2', authorization: 'Basic abc' };
    writePrefs(p as Prefs);
    const raw = localStorage.getItem(PREFS_KEY) ?? '';
    expect(raw).not.toContain('hunter2');
    expect(raw).not.toContain('Basic');
    expect(JSON.parse(raw)).toEqual({ lastUser: 'alice', recent: [], idleMinutes: 0, autoplay: true });
  });

  it('survives a browser that refuses storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('no', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('no', 'QuotaExceededError');
    });
    expect(readPrefs()).toEqual({ recent: [], idleMinutes: 0, autoplay: true });
    expect(() => writePrefs({ recent: [], idleMinutes: 15, autoplay: true })).not.toThrow();
  });

  it('autoplay defaults to true and keeps only booleans', () => {
    expect(readPrefs().autoplay).toBe(true);
    for (const v of ['false', 0, null, 'off', {}]) {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ autoplay: v }));
      expect(readPrefs().autoplay).toBe(true);
    }
    localStorage.setItem(PREFS_KEY, JSON.stringify({ autoplay: false }));
    expect(readPrefs().autoplay).toBe(false);
    writePrefs({ ...readPrefs(), autoplay: 'no' as unknown as boolean });
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}').autoplay).toBe(true);
  });

  it('streamsView keeps only list or grid', () => {
    expect(readPrefs().streamsView).toBeUndefined();
    for (const v of ['table', 1, null, true, {}]) {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ streamsView: v }));
      expect(readPrefs().streamsView).toBeUndefined();
    }
    localStorage.setItem(PREFS_KEY, JSON.stringify({ streamsView: 'grid' }));
    expect(readPrefs().streamsView).toBe('grid');
    writePrefs({ ...readPrefs(), streamsView: 'list' });
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}').streamsView).toBe('list');
    writePrefs({ ...readPrefs(), streamsView: 'cards' as unknown as 'grid' });
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}').streamsView).toBeUndefined();
  });

  it('keeps only recent addresses exactly as parseAddress writes them', () => {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        recent: [
          'http://alice:secret@h:1',
          'javascript:alert(1)',
          'http://h:1/?token=abc',
          'HTTP://H:1',
          ' http://h:1',
          'h:1',
          42,
          'http://ok:1',
          'https://[::1]:8443',
        ],
      }),
    );
    expect(readPrefs().recent).toEqual(['http://ok:1', 'https://[::1]:8443']);
    writePrefs({ recent: ['http://u:p@h:1', 'http://ok:2'], idleMinutes: 0, autoplay: true });
    expect(readPrefs().recent).toEqual(['http://ok:2']);
  });

  it('subscribePrefs tells a listener of each write here and in another tab, until unsubscribed', () => {
    const cb = vi.fn();
    const off = subscribePrefs(cb);
    writePrefs({ recent: [], idleMinutes: 0, autoplay: false });
    expect(cb).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new StorageEvent('storage', { key: PREFS_KEY }));
    expect(cb).toHaveBeenCalledTimes(2);
    // Another key of this origin is not the prefs.
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }));
    expect(cb).toHaveBeenCalledTimes(2);
    off();
    writePrefs({ recent: [], idleMinutes: 0, autoplay: true });
    window.dispatchEvent(new StorageEvent('storage', { key: PREFS_KEY }));
    expect(cb).toHaveBeenCalledTimes(2);
  });
});
