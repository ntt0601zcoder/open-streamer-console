import { parseAddress } from '../api/address';

/**
 * The console's preferences (R-CN7): the localStorage key osc.prefs,
 * touched by this file alone (check-forbidden). The only other entries are
 * the login sessions (sessionStore.ts). It holds conveniences, never a
 * password, a header value or a token: writePrefs copies the known fields
 * one by one, so nothing else passed in is kept.
 */
export interface Prefs {
  lastServerUrl?: string;
  lastUser?: string;
  /** Recently typed addresses, newest first, at most MAX_RECENT. */
  recent: string[];
  theme?: 'light' | 'dark';
  idleMinutes: 0 | 15 | 30 | 60 | 120;
  /** Whether an open stream's page starts its preview on its own, muted (Settings, on by default). */
  autoplay: boolean;
  /** The Streams page's view when its URL names none: the list (the default) or the grid of cards. */
  streamsView?: 'list' | 'grid';
}

export const PREFS_KEY = 'osc.prefs';
export const MAX_RECENT = 5;
export const IDLE_CHOICES: readonly Prefs['idleMinutes'][] = [0, 15, 30, 60, 120];

const str = (v: unknown, max = 512): string | undefined =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined;

/**
 * Whether r is a typed address exactly as parseAddress writes it. A recent
 * address is offered and fetched as stored, so anything else (userinfo, a
 * path or query, another scheme) is dropped when read.
 */
function canonicalAddress(r: unknown): r is string {
  if (typeof r !== 'string') return false;
  const p = parseAddress(r);
  return 'url' in p && p.url === r;
}

/** p reduced to the known fields, each checked; anything else is dropped. */
function clean(p: Partial<Record<keyof Prefs, unknown>>): Prefs {
  const out: Prefs = {
    recent: Array.isArray(p.recent) ? [...new Set(p.recent.filter(canonicalAddress))].slice(0, MAX_RECENT) : [],
    idleMinutes: IDLE_CHOICES.includes(p.idleMinutes as Prefs['idleMinutes'])
      ? (p.idleMinutes as Prefs['idleMinutes'])
      : 0,
    autoplay: typeof p.autoplay === 'boolean' ? p.autoplay : true,
  };
  const server = str(p.lastServerUrl);
  if (server !== undefined) out.lastServerUrl = server;
  const user = str(p.lastUser, 256);
  if (user !== undefined) out.lastUser = user;
  if (p.theme === 'light' || p.theme === 'dark') out.theme = p.theme;
  if (p.streamsView === 'list' || p.streamsView === 'grid') out.streamsView = p.streamsView;
  return out;
}

/** The stored prefs, or the defaults when there are none or they are unreadable. */
export function readPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    const parsed: unknown = raw === null ? {} : JSON.parse(raw);
    return clean(typeof parsed === 'object' && parsed !== null ? parsed : {});
  } catch {
    return clean({});
  }
}

const listeners = new Set<() => void>();

/** Stores the known fields of p; a browser that refuses storage keeps nothing. Tells subscribePrefs' listeners. */
export function writePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(clean(p)));
  } catch {
    // Storage is off or full: the prefs are a convenience.
  }
  for (const l of [...listeners]) l();
}

/**
 * Calls cb after each change of the prefs: a writePrefs in this page, or a
 * write in another tab of this browser (its storage event). Returns the
 * unsubscribe. For useSyncExternalStore, with readPrefs for the snapshot.
 */
export function subscribePrefs(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === PREFS_KEY || e.key === null) cb();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

/** p with url first among the recent addresses, once, at most MAX_RECENT. */
export function withRecent(p: Prefs, url: string): Prefs {
  return { ...p, recent: [url, ...p.recent.filter((r) => r !== url)].slice(0, MAX_RECENT) };
}
