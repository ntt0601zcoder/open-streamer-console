/**
 * The login sessions this browser keeps, one localStorage entry per server
 * (R-CN7 as amended 2026-12-23): the key is osc.session: and the server's
 * address, touched by this file alone (check-forbidden). An entry holds a
 * login session's token, its user's name, when it ends and when the user
 * was last active, and nothing else: never a password, a header value, or
 * a play or publish token. parse and writeSession copy the known fields one
 * by one, and take a token only in the shape POST /api/v1/login answers.
 */
export interface KeptSession {
  /** What goes after "Bearer " in Authorization. */
  token: string;
  user: string;
  /** Unix ms: the session's end by the server's clock, whatever its use. */
  expires: number;
  /** Unix ms: the last input in any tab of this server, for the idle sign-out. */
  active: number;
}

export const SESSION_PREFIX = 'osc.session:';

/** The entry's key for the server at url (scheme://host:port). */
export function sessionKey(url: string): string {
  return `${SESSION_PREFIX}${url}`;
}

const TOKEN = /^ossi_[A-Za-z0-9_-]{43}$/;

/** Whether t is a login session's token, by its shape: play and publish tokens have another. */
export function isSessionToken(t: unknown): t is string {
  return typeof t === 'string' && TOKEN.test(t);
}

/** The entry a stored text holds, or null when it is not one. */
export function parseSession(raw: string | null): KeptSession | null {
  if (raw === null) return null;
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof doc !== 'object' || doc === null) return null;
  const { token, user, expires, active } = doc as Record<string, unknown>;
  if (!isSessionToken(token) || typeof user !== 'string' || user === '') return null;
  if (!Number.isFinite(expires) || !Number.isFinite(active)) return null;
  return { token, user, expires: expires as number, active: active as number };
}

/** The entry kept for the server at url, whether or not it still counts (endOf). */
export function readSession(url: string): KeptSession | null {
  try {
    return parseSession(localStorage.getItem(sessionKey(url)));
  } catch {
    return null;
  }
}

/** Keeps s for the server at url; false when the browser refuses storage. */
export function writeSession(url: string, s: KeptSession): boolean {
  const { token, user, expires, active } = s;
  try {
    localStorage.setItem(sessionKey(url), JSON.stringify({ token, user, expires, active }));
  } catch {
    // Storage is off or full: the session then lasts as long as its tab.
  }
  tell();
  return readSession(url)?.token === token;
}

/** Drops the entry of the server at url, if it is still token's; says whether it dropped one. */
export function dropSession(url: string, token: string): boolean {
  if (readSession(url)?.token !== token) return false;
  try {
    localStorage.removeItem(sessionKey(url));
  } catch {
    return false;
  }
  tell();
  return true;
}

/**
 * Drops token's entry because its server refused it. Its end is written
 * first, so that the removal another tab hears of says why (its old value).
 */
export function expireSession(url: string, token: string): boolean {
  const kept = readSession(url);
  if (kept === null || kept.token !== token) return false;
  writeSession(url, { ...kept, expires: Math.min(kept.expires, Date.now()) });
  return dropSession(url, token);
}

/** Counts the user of every entry as active at now: nobody noted it while there was no idle limit. */
export function touchSessions(now: number): void {
  for (const { url, kept } of allSessions()) if (kept.active < now) writeSession(url, { ...kept, active: now });
}

/** Every entry, by server address. An entry that cannot be read is dropped here. */
export function allSessions(): { url: string; kept: KeptSession }[] {
  const out: { url: string; kept: KeptSession }[] = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(SESSION_PREFIX)) continue;
      const kept = parseSession(localStorage.getItem(key));
      if (kept === null) localStorage.removeItem(key);
      else out.push({ url: key.slice(SESSION_PREFIX.length), kept });
    }
  } catch {
    // Storage is off: there is none.
  }
  return out;
}

/** Why s no longer counts at now: its end passed, or nobody was active for idleMinutes (0: no such limit). */
export function endOf(s: KeptSession, now: number, idleMinutes: number): 'expired' | 'idle' | null {
  if (now >= s.expires) return 'expired';
  if (idleMinutes > 0 && now - s.active >= idleMinutes * 60_000) return 'idle';
  return null;
}

const listeners = new Set<() => void>();

function tell() {
  for (const l of [...listeners]) l();
}

/** Calls cb after each change of an entry, in this tab or another; returns the unsubscribe. */
export function subscribeSessions(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith(SESSION_PREFIX)) cb();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}
