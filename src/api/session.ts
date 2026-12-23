import { readPrefs } from '../lib/prefs';
import {
  allSessions,
  dropSession,
  endOf,
  expireSession,
  isSessionToken,
  type KeptSession,
  parseSession,
  readSession,
  sessionKey,
  writeSession,
} from '../lib/sessionStore';
import { api, bindSession, type Credential, REQUESTED_BY, retryAfterOf } from './client';
import type { components } from './schema';
import { anySignal } from './signals';

/**
 * The session (R-CN7 as amended 2026-12-23). The password goes to the
 * server once, to POST /api/v1/login, and is dropped; the login session's
 * token it answers goes with every call as Authorization: Bearer. The
 * token is kept in this browser, one entry per server (sessionStore.ts), so
 * a reload, a new tab and a restart of the browser stay signed in
 * (resumeSession). Every tab of a server shares its entry: when it goes, or
 * becomes another user's, each tab signs out; when the same user signed in
 * again elsewhere, each tab takes the new token.
 *
 * A server without login (v2.0.0, v2.0.1) answers 404 to it. There the
 * Basic credential is held in this tab's memory alone and goes with every
 * call, and closing the tab or reloading signs out.
 *
 * Either way the credential is the one `let` below: never exported, never
 * logged, never in a URL. It reaches the client only through the binding
 * made at load.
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

export type SignInErrorKind = 'credentials' | 'throttled' | 'unreachable' | 'mixed-content' | 'unsupported' | 'ended';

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

/**
 * Why a session ended in this tab:
 * - user: Sign out. The entry goes, and the server ends the login session.
 * - idle: nobody was active for the idle limit. The same.
 * - expired: the server refused the credential, or the session's end passed.
 * - elsewhere: another tab of this browser signed out, or in as another user.
 * - switch: Switch server. This tab leaves; a kept login session stays, for
 *   the other tabs and for coming back.
 */
export type SignOutReason = 'user' | 'expired' | 'idle' | 'switch' | 'elsewhere';

export const SIGN_IN_TIMEOUT_MS = 10_000;
const LOGIN_PATH = '/api/v1/login';
const LOGOUT_PATH = '/api/v1/logout';
const ME_PATH = '/api/v1/me';

interface Held extends Credential {
  /** The login session's token, or null where the server has no login. */
  readonly token: string | null;
  /** Whether the browser keeps the token. It is false when storage is refused: the session then ends with its tab. */
  readonly kept: boolean;
}

// The one place the credential lives: a new object per sign-in.
let credential: Held | null = null;
let session: Session | null = null;
// Each signIn and signOut takes the next number; a sign-in commits only if
// no later one (or a sign-out) began while it waited.
let attempt = 0;
const listeners = new Set<(s: Session | null, reason?: SignOutReason) => void>();

// Signs out when the login session's end passes with the page open.
let endTimer: ReturnType<typeof setTimeout> | undefined;

bindSession({
  current: () => credential,
  expired: () => signOut('expired'),
  renewed: (cred) => {
    if (cred === credential) recheck();
    return credential !== null && credential !== cred && credential.base === cred.base && credential.user === cred.user;
  },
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

/** One sign-in or resume: gone answers why it no longer counts, or null while it does. */
interface Attempt {
  gone(): unknown;
  signal: AbortSignal | undefined;
}

/** Begins an attempt, which replaces any earlier one still waiting. */
function begin(signal: AbortSignal | undefined): Attempt {
  const mine = ++attempt;
  const gone = () => {
    if (signal?.aborted) return signal.reason ?? superseded();
    return mine === attempt ? null : superseded();
  };
  if (signal?.aborted) throw gone();
  return { gone, signal };
}

/**
 * One request of an attempt: credentials 'omit', cache 'no-store', redirect
 * 'error' and a 10 s timeout. Only a write says X-Requested-By.
 */
async function ask(
  a: Attempt,
  server: ServerChoice,
  method: 'GET' | 'POST',
  path: string,
  authorization: string,
): Promise<Response> {
  const timeout = AbortSignal.timeout(SIGN_IN_TIMEOUT_MS);
  try {
    return await fetch(server.url + path, {
      method,
      headers: { Authorization: authorization, ...(method === 'GET' ? {} : { 'X-Requested-By': REQUESTED_BY }) },
      credentials: 'omit',
      cache: 'no-store',
      // The API never redirects: a 30x must not take the credential to another origin (m5).
      redirect: 'error',
      signal: a.signal === undefined ? timeout : anySignal([a.signal, timeout]),
    });
  } catch {
    const why = a.gone();
    if (why !== null) throw why;
    throw unreachable(server);
  }
}

/** Throws what a refused res means; a 401 is refused's. */
function accept(server: ServerChoice, res: Response, refused: () => SignInError): void {
  switch (res.status) {
    case 200:
      return;
    case 401:
      throw refused();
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
}

/** Drops res unread and throws when the attempt is gone. */
function current(a: Attempt, res: Response): void {
  const why = a.gone();
  if (why === null) return;
  discard(res);
  throw why;
}

function discard(res: Response) {
  void res.body?.cancel().catch(() => {});
}

/** The JSON of a 200; a body that is cut off or is not JSON is some other web server's. */
async function documentOf(a: Attempt, res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    const why = a.gone();
    if (why !== null) throw why;
    throw unsupported();
  }
}

const wrongPassword = () => new SignInError('credentials', "That user name and password don't match.");

/** What a kept session that no longer counts says; the login page asks for the password. */
export const SESSION_ENDED = 'That session has ended. Sign in with your password.';
const ended = () => new SignInError('ended', SESSION_ENDED);

/**
 * Signs in to server (R-CN7): POST /api/v1/login with Basic, or, where the
 * server has no login, GET /api/v1/me with it. On 200 the credential is held
 * and the session is published, unless a later signIn or a signOut began
 * meanwhile: then nothing changes and it rejects with an AbortError. signal
 * cancels it the same way, with its own reason.
 */
export async function signIn(
  server: ServerChoice,
  user: string,
  password: string,
  signal?: AbortSignal,
): Promise<Session> {
  const a = begin(signal);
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
  // signal stops the request only until it is answered: a login session that
  // the answer opened must be read, to be ended (opened).
  const unanswered = new AbortController();
  const cancel = () => unanswered.abort(signal?.reason);
  signal?.addEventListener('abort', cancel);
  let res: Response;
  try {
    res = await ask({ ...a, signal: unanswered.signal }, server, 'POST', LOGIN_PATH, header);
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
  // A path no route has: 404 from the servers before v2.0.2, which ask for no credential there.
  if (res.status === 404 || res.status === 405) {
    discard(res);
    current(a, res);
    res = await ask(a, server, 'GET', ME_PATH, header);
    current(a, res);
    accept(server, res, wrongPassword);
    const me = await documentOf(a, res);
    const why = a.gone();
    if (why !== null) throw why;
    const s = sessionOf(server, me);
    if (s === null) throw unsupported();
    const old = readSession(server.url);
    if (old !== null) dropSession(server.url, old.token);
    return publish(s, { base: server.url, user: s.user, authorization: header, token: null, kept: false });
  }
  if (res.status !== 200) current(a, res);
  accept(server, res, wrongPassword);
  return signal === undefined ? opened(a, server, res) : Promise.race([opened(a, server, res), aborted(signal)]);
}

/** Rejects with signal's reason once it aborts. */
function aborted(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    const stop = () => reject(signal.reason ?? superseded());
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

/** Holds the login session that a 200 of login opened, or ends it when the sign-in is gone. */
async function opened(a: Attempt, server: ServerChoice, res: Response): Promise<Session> {
  const doc = await documentOf(a, res);
  const { token, expires_at, me } = (typeof doc === 'object' && doc !== null ? doc : {}) as Record<string, unknown>;
  if (!isSessionToken(token)) throw a.gone() ?? unsupported();
  const why = a.gone();
  const expires = typeof expires_at === 'string' ? Date.parse(expires_at) : Number.NaN;
  const s = sessionOf(server, me);
  if (why !== null || s === null || Number.isNaN(expires)) {
    // Nobody will use this login session: it must not live on.
    revoke(server.url, token);
    throw why ?? unsupported();
  }
  const old = readSession(server.url);
  const kept = writeSession(server.url, { token, user: s.user, expires, active: Date.now() });
  // The one this replaces is nobody's now: the other tabs take the new one, or sign out.
  if (old !== null && old.token !== token) revoke(server.url, old.token);
  return publish(s, bearer(server.url, s.user, token, kept), expires);
}

/**
 * Signs in to server with the session this browser keeps for it, once GET
 * /api/v1/me has answered. One that ended (its end, the idle limit, a 401) is
 * dropped and rejects with 'ended'; any other failure rejects as signIn's
 * does, and the entry stays, for another try.
 */
export async function resumeSession(server: ServerChoice, signal?: AbortSignal): Promise<Session> {
  const a = begin(signal);
  sweepSessions();
  const kept = readSession(server.url);
  if (kept === null) throw ended();
  const res = await ask(a, server, 'GET', ME_PATH, `Bearer ${kept.token}`);
  current(a, res);
  accept(server, res, () => {
    expireSession(server.url, kept.token);
    return ended();
  });
  const me = await documentOf(a, res);
  const why = a.gone();
  if (why !== null) throw why;
  const s = sessionOf(server, me);
  if (s === null) throw unsupported();
  // Another tab may have signed out while this one waited.
  if (readSession(server.url)?.token !== kept.token) throw ended();
  return publish(s, bearer(server.url, s.user, kept.token, true), kept.expires);
}

function bearer(base: string, user: string, token: string, kept: boolean): Held {
  return { base, user, authorization: `Bearer ${token}`, token, kept };
}

/** Holds cred until expires, if it has an end. */
function hold(cred: Held | null, expires?: number) {
  credential = cred;
  if (endTimer !== undefined) clearTimeout(endTimer);
  endTimer = undefined;
  // The server's clock and this one may differ: an end already past is left to the server's 401.
  const left = expires === undefined ? 0 : expires - Date.now();
  if (left > 0) endTimer = setTimeout(() => signOut('expired'), Math.min(left, 2 ** 31 - 1));
}

function publish(s: Session, cred: Held, expires?: number): Session {
  hold(cred, expires);
  session = s;
  notify();
  return s;
}

/**
 * Ends a login session on the server, without waiting: POST /api/v1/logout,
 * safe to repeat, and sent even as the page closes. When it cannot reach the
 * server, the session, whose token nobody holds, ends there by its limits.
 */
function revoke(base: string, token: string): void {
  fetch(base + LOGOUT_PATH, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'X-Requested-By': REQUESTED_BY },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    keepalive: true,
    signal: AbortSignal.timeout(SIGN_IN_TIMEOUT_MS),
  }).then(discard, () => {});
}

/** Drops the session kept for the server at url, and ends it there. */
export function forgetSession(url: string): void {
  const kept = readSession(url);
  if (kept !== null && dropSession(url, kept.token)) revoke(url, kept.token);
}

/**
 * Drops every kept session that no longer counts, whatever its server, and
 * ends the idle ones on theirs. Returns why each one ended, by address.
 */
export function sweepSessions(): Map<string, 'expired' | 'idle'> {
  const out = new Map<string, 'expired' | 'idle'>();
  const { idleMinutes } = readPrefs();
  const now = Date.now();
  for (const { url, kept } of allSessions()) {
    const why = endOf(kept, now, idleMinutes);
    if (why === null || !dropSession(url, kept.token)) continue;
    if (why === 'idle') revoke(url, kept.token);
    out.set(url, why);
  }
  return out;
}

/** Tells the listeners why the session a page was opened with ended before it could be used. */
export function reportEnded(reason: 'expired' | 'idle'): void {
  if (session === null) notify(reason);
}

/** Whether this tab's session is still there after a reload. */
export function survivesReload(): boolean {
  return credential?.kept === true;
}

/** When a user was last active in any tab on this session, in Unix ms; null when the session is this tab's alone. */
export function sharedActivity(): number | null {
  return credential?.kept === true ? (readSession(credential.base)?.active ?? null) : null;
}

/** Tells every tab on this session that its user was active at Unix ms at. */
export function shareActivity(at: number): void {
  if (credential?.kept !== true) return;
  const kept = readSession(credential.base);
  if (kept !== null && kept.token === credential.token && kept.active < at)
    writeSession(credential.base, { ...kept, active: at });
}

/** Follows the entry this tab's session is kept in, now that it is now; before is the last it was, when known. */
function follow(now: KeptSession | null, before: KeptSession | null) {
  if (credential === null || !credential.kept || now?.token === credential.token) return;
  if (now !== null && now.user === credential.user) {
    // The same user signed in again in another tab.
    hold(bearer(credential.base, now.user, now.token, true), now.expires);
    void refreshSession();
    return;
  }
  // An entry that went because its time was up went for that in every tab.
  const why = now === null && before !== null ? endOf(before, Date.now(), readPrefs().idleMinutes) : null;
  signOut(why ?? 'elsewhere');
}

/** follow, from what is stored now: a page that was frozen heard no storage event. */
function recheck() {
  if (credential?.kept === true) follow(readSession(credential.base), null);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (credential === null || (e.key !== null && e.key !== sessionKey(credential.base))) return;
    const { base, token } = credential;
    const [now, before] = [parseSession(e.newValue), parseSession(e.oldValue)];
    // A token never comes back: an entry with it now is this tab's own write (shareActivity), as another removed it.
    if (now === null && token !== null && before?.token === token) dropSession(base, token);
    // What is stored, not the event's value: the event may be late, and older than this tab's sign-in.
    follow(readSession(base), now ?? before);
  });
  window.addEventListener('pageshow', recheck);
  document.addEventListener('visibilitychange', recheck);
}

function unsupported(): SignInError {
  return new SignInError(
    'unsupported',
    "This server doesn't support this console. Use the console it serves at /console/.",
  );
}

/**
 * Drops the credential and the session, and tells every listener why (see
 * SignOutReason for what becomes of a kept one). It also drops a sign-in
 * still waiting. Signed out already, it notifies no one.
 */
export function signOut(reason: SignOutReason): void {
  // A sign-in still waiting is dropped too.
  attempt++;
  if (session === null && credential === null) return;
  const held = credential;
  hold(null);
  session = null;
  if (held !== null && held.token !== null) leave(held.base, held.token, held.kept, reason);
  notify(reason);
}

/** What a sign-out does with the login session. */
function leave(base: string, token: string, kept: boolean, reason: SignOutReason) {
  switch (reason) {
    case 'user':
    case 'idle':
      dropSession(base, token);
      revoke(base, token);
      // The user is as long away from the servers no tab is on.
      if (reason === 'idle') sweepSessions();
      return;
    case 'expired':
      expireSession(base, token);
      return;
    case 'switch':
      // Kept, it is there to come back to; else this tab was its only holder.
      if (!kept) revoke(base, token);
      return;
    case 'elsewhere':
      return;
  }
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
    me = (await api<unknown>(ME_PATH)).data;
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
