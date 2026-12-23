import { currentSession, onSession } from '../api/session';
import { readPrefs, writePrefs } from '../lib/prefs';

/**
 * Which server a page that loads is for (R-CN7 as amended 2026-12-23). Two
 * tabs may be on two servers, so the last one signed in to is no answer for
 * a reload: it could open a tab's address on the other tab's server.
 *
 * - A tab's own server is written in its history entries' state, which a
 *   reload, a discarded tab and a restored one keep. It is an address, never
 *   a token.
 * - A new tab has no such state: it takes the last server in the prefs,
 *   which is the server of the tab used last.
 */
const KEY = 'oscServer';

function stateServer(): string | null {
  const s: unknown = history.state;
  if (typeof s !== 'object' || s === null) return null;
  const v = (s as Record<string, unknown>)[KEY];
  return typeof v === 'string' ? v : null;
}

/** The address of the server this page is for; undefined when nobody signed in here before. */
export function tabServer(): string | undefined {
  return stateServer() ?? readPrefs().lastServerUrl;
}

/** Writes this tab's server in the current history entry. */
function mark() {
  const s = currentSession();
  if (s === null || stateServer() === s.server.url) return;
  const now: unknown = history.state;
  history.replaceState({ ...(typeof now === 'object' ? now : null), [KEY]: s.server.url }, '');
}

/** Makes this tab's server and user the last ones, once the tab is used. */
function used() {
  const s = currentSession();
  if (s === null || document.visibilityState === 'hidden') return;
  const p = readPrefs();
  if (p.lastServerUrl === s.server.url && p.lastUser === s.user) return;
  writePrefs({ ...p, lastServerUrl: s.server.url, lastUser: s.user });
}

onSession(mark);
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', mark);
  window.addEventListener('popstate', mark);
  window.addEventListener('focus', used);
  document.addEventListener('visibilitychange', used);
}
