import type { Prefs } from '../lib/prefs';

/** Pins the theme with data-theme on <html>, or follows the system when t is undefined (R-CN15). */
export function applyTheme(t: Prefs['theme']): void {
  const el = document.documentElement;
  if (t === undefined) el.removeAttribute('data-theme');
  else el.setAttribute('data-theme', t);
}
