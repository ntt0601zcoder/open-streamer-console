import { useSyncExternalStore } from 'react';
import { type Prefs, readPrefs, writePrefs } from '../lib/prefs';

/**
 * The theme (R-CN15 as amended 2026-12-14). Tabler's CSS switches on
 * data-bs-theme on <html>, and has no prefers-color-scheme rule of its own,
 * so the effective theme is always written there. A pinned theme (the top
 * bar's toggle or Settings, kept in osc.prefs) is also written as
 * data-theme; unpinned, the theme follows the system. Without matchMedia
 * (jsdom) the system counts as light.
 */
export type ThemeName = 'light' | 'dark';

const DARK_QUERY = '(prefers-color-scheme: dark)';

const systemQuery = (): MediaQueryList | null => (typeof matchMedia === 'function' ? matchMedia(DARK_QUERY) : null);

const systemDark = (): boolean => systemQuery()?.matches ?? false;

const subscribers = new Set<() => void>();

/** The theme shown for a preference: the pin when there is one, else the system's. */
export function effectiveTheme(pref: Prefs['theme'], dark: boolean): ThemeName {
  return pref ?? (dark ? 'dark' : 'light');
}

/** Shows pref's theme: data-bs-theme always, data-theme only when pinned. Subscribers hear of it. */
export function applyTheme(pref: Prefs['theme']): void {
  const el = document.documentElement;
  el.setAttribute('data-bs-theme', effectiveTheme(pref, systemDark()));
  if (pref === undefined) el.removeAttribute('data-theme');
  else el.setAttribute('data-theme', pref);
  for (const fn of subscribers) fn();
}

/** Follows the system's changes while no theme is pinned. Returns the unsubscribe. */
export function followSystemTheme(): () => void {
  const q = systemQuery();
  if (q === null) return () => {};
  const onChange = () => {
    if (!document.documentElement.hasAttribute('data-theme')) applyTheme(undefined);
  };
  q.addEventListener('change', onChange);
  return () => q.removeEventListener('change', onChange);
}

/** The theme on screen now. */
export function currentTheme(): ThemeName {
  const shown = document.documentElement.getAttribute('data-bs-theme');
  if (shown === 'light' || shown === 'dark') return shown;
  const pinned = document.documentElement.getAttribute('data-theme');
  return effectiveTheme(pinned === 'light' || pinned === 'dark' ? pinned : undefined, systemDark());
}

/** Calls fn after every applyTheme. Returns the unsubscribe. */
export function subscribeTheme(fn: () => void): () => void {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

/** The theme on screen, kept current. */
export function useTheme(): ThemeName {
  return useSyncExternalStore(subscribeTheme, currentTheme, () => 'light');
}

/** Pins the other theme than the one on screen, in osc.prefs, and shows it. */
export function toggleTheme(): void {
  const next: ThemeName = currentTheme() === 'dark' ? 'light' : 'dark';
  writePrefs({ ...readPrefs(), theme: next });
  applyTheme(next);
}
