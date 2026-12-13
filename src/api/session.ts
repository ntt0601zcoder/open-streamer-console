import { api, bindSession, type Credential, retryAfterOf } from './client';
import type { components } from './schema';
import { anySignal } from './signals';

/**
 * The in-memory session (R-CN7). The Basic credential is the one `let`
 * below: never exported, never stored, never logged. It reaches the client
 * only through the binding made at load. Closing the tab or reloading
 * signs out.
 */

export type Role = 'viewer' | 'editor' | 'token';

export interface ServerChoice {
  name: string | null;
  /** scheme://host:port, no trailing slash. */
  url: string;
  sameOrigin: boolean;
  kind: 'this' | 'listed' | 'typed';
}

export interface Session {
  server: ServerChoice;
  user: string;
  role: Role;
  streams: string[] | null;
  version: string;
  endpoints: components['schemas']['Endpoints'];
}

export type SignInErrorKind = 'credentials' | 'throttled' | 'unreachable' | 'mixed-content' | 'unsupported';

/** Why a sign-in failed; message is the text R-CN7 gives the user. */
export class SignInError extends Error {
  readonly kind: SignInErrorKind;
  readonly retryAfter?: number;

  constructor(kind: SignInErrorKind, message: string, retryAfter?: number) {
    super(message);
    this.name = 'SignInError';
    this.kind = kind;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
  }
}

export type SignOutReason = 'user' | 'expired' | 'idle' | 'switch';

export const SIGN_IN_TIMEOUT_MS = 10_000;

// The one place the Basic credential lives: a new object per sign-in.
let credential: Credential | null = null;
let session: Session | null = null;
// Each signIn and signOut takes the next number; a sign-in commits only if
// no later one (or a sign-out) began while it waited.
let attempt = 0;
const listeners = new Set<(s: Session | null, reason?: SignOutReason) => void>();

bindSession({
  current: () => credential,
  expired: () => signOut('expired'),
});

function notify(reason?: SignOutReason) {
  for (const cb of [...listeners]) cb(session, reason);
}

/** The Basic header value of user:password, UTF-8 encoded. */
function basic(user: string, password: string): string {
  const bytes = new TextEncoder().encode(`${user}:${password}`);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `Basic ${btoa(bin)}`;
}

function serverLabel(server: ServerChoice): string {
  return server.name ?? server.url;
}

function crossOrigin(server: ServerChoice): boolean {
  try {
    return new URL(server.url).origin !== location.origin;
  } catch {
    return true;
  }
}

/** R-CN7's CORS help, after "If" or "Otherwise, if": the origin to list on the server. */
const corsHelp = (origin: string) =>
  `this console isn't served by that server, add ${origin} to server.api.cors.origins on it` +
  ' (and keep Content-Type and the methods the console uses in server.api.cors), then restart it.';

/**
 * The hint an https page adds when a call to an http server failed. WebKit
 * (Safari) blocks it as mixed content, loopback included; Chromium and
 * Firefox allow a loopback server, so there the cause may as well be a server
 * that is down, slow, or missing this origin: the CORS help follows it.
 */
export const MIXED_CONTENT_HINT =
  "This page is served over HTTPS and the server over http://: Safari blocks that, so open the console over http or serve the server's API over https.";

function unreachable(server: ServerChoice): SignInError {
  let msg = `Can't reach ${serverLabel(server)}.`;
  if (location.protocol === 'https:' && server.url.toLowerCase().startsWith('http:')) {
    msg += ` ${MIXED_CONTENT_HINT} Otherwise, if ${corsHelp(location.origin)}`;
  } else if (crossOrigin(server)) {
    msg += ` If ${corsHelp(location.origin)}`;
  }
  return new SignInError('unreachable', msg);
}

const ROLES: readonly Role[] = ['viewer', 'editor', 'token'];

/** The Session of a /me document, or null when it is not one. */
function sessionOf(server: ServerChoice, me: unknown): Session | null {
  if (typeof me !== 'object' || me === null) return null;
  const m = me as Record<string, unknown>;
  const streams = m.streams;
  if (
    typeof m.name !== 'string' ||
    !ROLES.includes(m.role as Role) ||
    typeof m.version !== 'string' ||
    typeof m.endpoints !== 'object' ||
    m.endpoints === null ||
    !(streams === null || (Array.isArray(streams) && streams.every((s) => typeof s === 'string')))
  ) {
    return null;
  }
  return {
    server,
    user: m.name,
    role: m.role as Role,
    streams: streams as string[] | null,
    version: m.version,
    endpoints: m.endpoints as Session['endpoints'],
  };
}

/** What a sign-in that a later sign-in or a sign-out replaced rejects with. */
function superseded(): DOMException {
  return new DOMException('A later sign-in or sign-out replaced this sign-in.', 'AbortError');
}

/**
 * Signs in to server with GET /api/v1/me (R-CN7): Basic, credentials
 * 'omit', cache 'no-store', redirect 'error', a 10 s timeout and no X-Requested-By. On 200
 * the credential is kept in memory and the session is published, unless a
 * later signIn or a signOut began meanwhile: then nothing changes and it
 * rejects with an AbortError. signal cancels it the same way, with its
 * own reason.
 */
export async function signIn(
  server: ServerChoice,
  user: string,
  password: string,
  signal?: AbortSignal,
): Promise<Session> {
  const mine = ++attempt;
  const stale = () => {
    if (signal?.aborted) return signal.reason ?? superseded();
    return mine === attempt ? null : superseded();
  };
  if (signal?.aborted) throw signal.reason ?? superseded();
  // An https: page's browser refuses an http: server as mixed content,
  // except a loopback one, which it treats as potentially trustworthy:
  // exactly the servers cleartext names.
  if (location.protocol === 'https:' && cleartext(server.url)) {
    throw new SignInError(
      'mixed-content',
      "This console is served over HTTPS, so the browser won't connect to an http:// server.",
    );
  }
  const header = basic(user, password);
  const timeout = AbortSignal.timeout(SIGN_IN_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${server.url}/api/v1/me`, {
      method: 'GET',
      headers: { Authorization: header },
      credentials: 'omit',
      cache: 'no-store',
      // The API never redirects: a 30x must not take the password to another origin (m5).
      redirect: 'error',
      signal: signal === undefined ? timeout : anySignal([signal, timeout]),
    });
  } catch {
    const why = stale();
    if (why !== null) throw why;
    throw unreachable(server);
  }
  const before = stale();
  if (before !== null) {
    void res.body?.cancel().catch(() => {});
    throw before;
  }
  switch (res.status) {
    case 200:
      break;
    case 401:
      throw new SignInError('credentials', "That user name and password don't match.");
    case 429: {
      const n = retryAfterOf(res.headers.get('Retry-After'));
      throw new SignInError(
        'throttled',
        n === undefined ? 'Too many attempts. Try again in a few seconds.' : `Too many attempts. Try again in ${n} s.`,
        n,
      );
    }
    case 404:
      throw unsupported();
    default:
      throw new SignInError('unreachable', `${serverLabel(server)} answered ${res.status}. Try again later.`);
  }
  let me: unknown;
  try {
    me = await res.json();
  } catch {
    const why = stale();
    if (why !== null) throw why;
    // A body that is cut off or is not JSON: some other web server.
    throw unsupported();
  }
  const after = stale();
  if (after !== null) throw after;
  const s = sessionOf(server, me);
  if (s === null) throw unsupported();
  credential = { base: server.url, authorization: header };
  session = s;
  notify();
  return s;
}

function unsupported(): SignInError {
  return new SignInError(
    'unsupported',
    "This server doesn't support this console. Use the console it serves at /console/.",
  );
}

/**
 * Drops the credential and the session, and tells every listener why. It
 * also drops a sign-in still waiting. Signed out already, it notifies no one.
 */
export function signOut(reason: SignOutReason): void {
  // A sign-in still waiting is dropped too.
  attempt++;
  if (session === null && credential === null) return;
  credential = null;
  session = null;
  notify(reason);
}

// Each refreshSession takes the next number; only the latest commits.
let refreshes = 0;

/** Whether a and b say the same of the user and the server: role, mint list, version and endpoints. */
function sameSession(a: Session, b: Session): boolean {
  return (
    a.role === b.role &&
    a.version === b.version &&
    JSON.stringify(a.streams) === JSON.stringify(b.streams) &&
    JSON.stringify(a.endpoints) === JSON.stringify(b.endpoints)
  );
}

/**
 * Reads GET /api/v1/me again with the held credential (I3) and, when the
 * role, the mint list, the version or the endpoints changed, replaces the
 * session (same server and user) and notifies. A config apply can demote
 * the user, and a restart can move the listeners; the live feed calls this
 * on a reset, on config.applied and server.started, and on each return to
 * open. It never rejects: a failure keeps the session as it is, except a
 * 401, which signs out as every request's does. A sign-out, a new sign-in
 * or a later refresh while it waits drops its answer.
 */
export async function refreshSession(): Promise<void> {
  const cred = credential;
  if (cred === null || session === null) return;
  const mine = ++refreshes;
  let me: unknown;
  try {
    me = (await api<unknown>('/api/v1/me')).data;
  } catch {
    return;
  }
  if (mine !== refreshes || credential !== cred || session === null) return;
  const next = sessionOf(session.server, me);
  if (next === null || next.user !== session.user || sameSession(session, next)) return;
  session = next;
  notify();
}

export function currentSession(): Session | null {
  return session;
}

/**
 * Calls cb on every sign-in and every change refreshSession makes (with the
 * session), and on every sign-out (null and the reason); returns the
 * unsubscribe.
 */
export function onSession(cb: (s: Session | null, reason?: SignOutReason) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/**
 * Whether a password sent to url crosses the network in clear (R-CN7,
 * I-5): http: and the host not loopback (127.0.0.0/8, ::1, localhost).
 */
export function cleartext(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return !url.trim().toLowerCase().startsWith('https:');
  }
  return u.protocol === 'http:' && !loopback(u.hostname);
}

/** Whether a URL's hostname is loopback: 127.0.0.0/8, ::1 or localhost. */
function loopback(h: string): boolean {
  return h === 'localhost' || h === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}
