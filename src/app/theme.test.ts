import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREFS_KEY, readPrefs } from '../lib/prefs';
import { applyTheme, currentTheme, effectiveTheme, followSystemTheme, subscribeTheme, toggleTheme } from './theme';

/** A MediaQueryList for (prefers-color-scheme: dark) whose answer the test sets. */
function stubSystem(dark: boolean) {
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  const mql = {
    matches: dark,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_t: string, l: (e: MediaQueryListEvent) => void) => listeners.add(l),
    removeEventListener: (_t: string, l: (e: MediaQueryListEvent) => void) => listeners.delete(l),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => mql),
  );
  return {
    set(next: boolean) {
      mql.matches = next;
      for (const l of listeners) l({ matches: next } as MediaQueryListEvent);
    },
    listeners,
  };
}

const html = document.documentElement;

beforeEach(() => {
  localStorage.removeItem(PREFS_KEY);
});

afterEach(() => {
  vi.unstubAllGlobals();
  html.removeAttribute('data-theme');
  html.removeAttribute('data-bs-theme');
  localStorage.removeItem(PREFS_KEY);
});

describe('theme', () => {
  it('effectiveTheme: a pin wins; unpinned follows the system', () => {
    expect(effectiveTheme('light', true)).toBe('light');
    expect(effectiveTheme('dark', false)).toBe('dark');
    expect(effectiveTheme(undefined, true)).toBe('dark');
    expect(effectiveTheme(undefined, false)).toBe('light');
  });

  it('applyTheme(undefined) on a dark system sets data-bs-theme dark and no data-theme', () => {
    stubSystem(true);
    html.setAttribute('data-theme', 'light');
    applyTheme(undefined);
    expect(html.getAttribute('data-bs-theme')).toBe('dark');
    expect(html.hasAttribute('data-theme')).toBe(false);
    expect(currentTheme()).toBe('dark');
  });

  it("applyTheme('light') pins: data-theme light, data-bs-theme light", () => {
    stubSystem(true);
    applyTheme('light');
    expect(html.getAttribute('data-theme')).toBe('light');
    expect(html.getAttribute('data-bs-theme')).toBe('light');
  });

  it('followSystemTheme re-applies on a system change only while unpinned', () => {
    const sys = stubSystem(false);
    applyTheme(undefined);
    const stop = followSystemTheme();
    sys.set(true);
    expect(html.getAttribute('data-bs-theme')).toBe('dark');
    applyTheme('light');
    sys.set(false);
    sys.set(true);
    expect(html.getAttribute('data-bs-theme')).toBe('light');
    expect(html.getAttribute('data-theme')).toBe('light');
    stop();
    expect(sys.listeners.size).toBe(0);
  });

  it('toggleTheme from a light system writes prefs.theme "dark" and sets both attributes', () => {
    stubSystem(false);
    applyTheme(undefined);
    toggleTheme();
    expect(readPrefs().theme).toBe('dark');
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(html.getAttribute('data-bs-theme')).toBe('dark');
    toggleTheme();
    expect(readPrefs().theme).toBe('light');
    expect(html.getAttribute('data-bs-theme')).toBe('light');
  });

  it('subscribers hear every apply', () => {
    stubSystem(false);
    const heard = vi.fn();
    const off = subscribeTheme(heard);
    applyTheme('dark');
    applyTheme(undefined);
    expect(heard).toHaveBeenCalledTimes(2);
    off();
    applyTheme('light');
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('without matchMedia the system counts as light', () => {
    // jsdom has no matchMedia of its own.
    expect(typeof matchMedia).toBe('undefined');
    applyTheme(undefined);
    expect(html.getAttribute('data-bs-theme')).toBe('light');
    expect(currentTheme()).toBe('light');
    const stop = followSystemTheme();
    expect(typeof stop).toBe('function');
    stop();
  });
});
