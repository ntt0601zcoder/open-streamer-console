import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import openapiText from '../../api/openapi.json?raw';
import { writePrefs } from '../lib/prefs';
import { type KeptSession, readSession, sessionKey, writeSession } from '../lib/sessionStore';
import { type FetchCall, headerOf, json, loginDoc, ME, mockFetch, pathOf, SERVER, tokenOf } from '../test/http';
import { installXhr } from '../test/xhr';
import { api, apiBlob, feedRequest, uploadWithProgress } from './client';
import {
  currentSession,
  forgetSession,
  onSession,
  resumeSession,
  SESSION_ENDED,
  type SignInError,
  type SignOutReason,
  signIn,
  signOut,
  survivesReload,
  sweepSessions,
} from './session';

/** Sessions on a server with POST /api/v1/login (v2.0.2): session.test.ts has the servers without. */

const PASSWORD = 'correct horse';
const T1 = tokenOf('1');
const T2 = tokenOf('2');
const OTHER = { ...SERVER, name: 'edge-2', url: 'http://10.0.0.6:8081' };
const KEY = sessionKey(SERVER.url);

let reasons: (SignOutReason | undefined)[];
let off: () => void;

beforeEach(() => {
  reasons = [];
  off = onSession((s, r) => {
    if (s === null) reasons.push(r);
  });
});

afterEach(() => {
  off();
  vi.useRealTimers();
  mockFetch(() => new Response(null, { status: 204 }));
  signOut('user');
  localStorage.clear();
  sessionStorage.clear();
});

/** A v2.0.2 server: login answers token, logout 204, and any other path rest. */
function server(token = T1, rest: (path: string, init: RequestInit) => Response = () => json(200, ME)) {
  return mockFetch((url, init) => {
    const path = pathOf(url);
    if (path === '/api/v1/login') return json(200, loginDoc(token));
    if (path === '/api/v1/logout') return new Response(null, { status: 204 });
    return rest(path, init);
  });
}

const auth = (c: FetchCall | undefined) => headerOf(c?.init ?? {}, 'Authorization');
const logouts = (calls: FetchCall[]) => calls.filter((c) => pathOf(c.url) === '/api/v1/logout');
const kept = (o: Partial<KeptSession> = {}): KeptSession => ({
  token: T1,
  user: 'alice',
  expires: Date.now() + 86_400_000,
  active: Date.now(),
  ...o,
});

/** What another tab's change of the entry does here: the storage, then its event. */
function elsewhere(now: KeptSession | null) {
  const oldValue = localStorage.getItem(KEY);
  const newValue = now === null ? null : JSON.stringify(now);
  if (newValue === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, newValue);
  window.dispatchEvent(new StorageEvent('storage', { key: KEY, oldValue, newValue }));
}

describe('signIn with login', () => {
  it('sends the password once, to login, then the token with every call', async () => {
    const { calls } = server();
    const s = await signIn(SERVER, 'alice', PASSWORD);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://10.0.0.5:8081/api/v1/login');
    expect(calls[0]?.init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
    });
    expect(calls[0]?.init.body).toBeUndefined();
    expect(auth(calls[0])).toBe(`Basic ${btoa(`alice:${PASSWORD}`)}`);
    expect(headerOf(calls[0]?.init ?? {}, 'X-Requested-By')).toBe('open-streamer-console');
    expect(s).toMatchObject({ user: 'alice', role: 'editor', server: SERVER });

    await api('/api/v1/streams');
    await api('/api/v1/config', { method: 'PUT', json: {} });
    await apiBlob('/api/v1/streams/cam1/thumbnail');
    await feedRequest('/api/v1/events', new AbortController().signal);
    expect(calls).toHaveLength(5);
    for (const c of calls.slice(1)) expect(auth(c)).toBe(`Bearer ${T1}`);
    const xhr = installXhr();
    void uploadWithProgress('/api/v1/assets/a.png', new Blob(['x']), { onProgress: () => {} });
    expect(xhr.last().headers.Authorization).toBe(`Bearer ${T1}`);
    vi.unstubAllGlobals();
    // Never in a URL.
    for (const c of calls) expect(c.url).not.toContain('ossi_');
  });

  it('keeps the token, the user and the end, and nothing of the password', async () => {
    server();
    await signIn(SERVER, 'alice', PASSWORD);
    expect(Object.keys(localStorage)).toEqual([KEY]);
    expect(Object.keys(JSON.parse(localStorage.getItem(KEY) ?? '{}')).sort()).toEqual([
      'active',
      'expires',
      'token',
      'user',
    ]);
    expect(readSession(SERVER.url)).toMatchObject({ token: T1, user: 'alice' });
    const all = JSON.stringify(localStorage);
    expect(all).not.toContain(PASSWORD);
    expect(all).not.toContain(btoa(`alice:${PASSWORD}`));
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
    // The session a page can read holds no token.
    expect(JSON.stringify(currentSession())).not.toContain('ossi_');
    expect(survivesReload()).toBe(true);
  });

  it('a server without login gets Basic on /me, and nothing is stored', async () => {
    writeSession(SERVER.url, kept());
    const { calls } = mockFetch((url) =>
      pathOf(url) === '/api/v1/login' ? new Response('404 page not found\n', { status: 404 }) : json(200, ME),
    );
    await signIn(SERVER, 'alice', PASSWORD);
    expect(calls.map((c) => pathOf(c.url))).toEqual(['/api/v1/login', '/api/v1/me']);
    expect(auth(calls[1])).toMatch(/^Basic /);
    expect(localStorage.length).toBe(0);
    expect(survivesReload()).toBe(false);
    signOut('user');
    expect(logouts(calls)).toHaveLength(0);
  });

  it('an answer that is not a login session signs nobody in, and ends the one it named', async () => {
    const bad: [object, number][] = [
      [ME, 0],
      [{ ...loginDoc(T1), token: 'short' }, 0],
      [{ ...loginDoc(T1), expires_at: 'soon' }, 1],
      [{ ...loginDoc(T1), me: { name: 'alice' } }, 1],
    ];
    for (const [doc, ends] of bad) {
      const { calls } = mockFetch((url) =>
        pathOf(url) === '/api/v1/login' ? json(200, doc) : new Response(null, { status: 204 }),
      );
      await expect(signIn(SERVER, 'alice', PASSWORD)).rejects.toMatchObject({ kind: 'unsupported' });
      expect(logouts(calls)).toHaveLength(ends);
      expect(localStorage.length).toBe(0);
    }
  });

  it('a session opened for a sign-in that was abandoned is ended', async () => {
    let answer: (r: Response) => void = () => {};
    const { calls } = mockFetch((url) =>
      pathOf(url) === '/api/v1/login'
        ? new Promise<Response>((r) => (answer = r))
        : new Response(null, { status: 204 }),
    );
    const p = signIn(SERVER, 'alice', PASSWORD).catch((x: unknown) => x);
    await Promise.resolve();
    signOut('switch');
    answer(json(200, loginDoc(T1)));
    expect(((await p) as DOMException).name).toBe('AbortError');
    expect(auth(logouts(calls)[0])).toBe(`Bearer ${T1}`);
    expect(localStorage.length).toBe(0);
    expect(currentSession()).toBeNull();
  });

  it('one cancelled while its answer is read rejects at once, and is ended when the rest comes', async () => {
    let finish = () => {};
    const { calls } = mockFetch((url, init) => {
      if (pathOf(url) !== '/api/v1/login') return new Response(null, { status: 204 });
      // As a browser does, an abort of the request cuts its body off.
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          const text = new TextEncoder().encode(JSON.stringify(loginDoc(T1)));
          c.enqueue(text.slice(0, 10));
          init.signal?.addEventListener('abort', () => c.error(init.signal?.reason));
          finish = () => {
            c.enqueue(text.slice(10));
            c.close();
          };
        },
      });
      return new Response(body, { status: 200 });
    });
    const ac = new AbortController();
    const p = signIn(SERVER, 'alice', PASSWORD, ac.signal).catch((x: unknown) => x);
    await new Promise((r) => setTimeout(r, 0));
    ac.abort('cancelled');
    expect(await p).toBe('cancelled');
    expect(logouts(calls)).toHaveLength(0);
    finish();
    await vi.waitFor(() => expect(logouts(calls)).toHaveLength(1));
    expect(auth(logouts(calls)[0])).toBe(`Bearer ${T1}`);
    expect(localStorage.length).toBe(0);
    expect(currentSession()).toBeNull();
  });

  it('a browser that refuses storage keeps the session in the tab, and ends it on Switch server', async () => {
    const { calls } = server();
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('off', 'SecurityError');
    });
    await signIn(SERVER, 'alice', PASSWORD);
    set.mockRestore();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(currentSession()).not.toBeNull();
    expect(survivesReload()).toBe(false);
    signOut('switch');
    expect(logouts(calls)).toHaveLength(1);
  });
});

describe('resumeSession', () => {
  it('checks the kept token with /me and signs in', async () => {
    writeSession(SERVER.url, kept());
    const { calls } = server();
    const s = await resumeSession(SERVER);
    expect(calls.map((c) => [c.init.method, pathOf(c.url), auth(c)])).toEqual([['GET', '/api/v1/me', `Bearer ${T1}`]]);
    expect(s).toMatchObject({ user: 'alice', role: 'editor' });
    expect(currentSession()).toBe(s);
    await api('/api/v1/streams');
    expect(auth(calls[1])).toBe(`Bearer ${T1}`);
  });

  it('a 401 drops the entry; no answer, a 503 and a 429 keep it', async () => {
    writeSession(SERVER.url, kept());
    const failure = () => resumeSession(SERVER).catch((e: SignInError) => e.kind);
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await failure()).toBe('unreachable');
    mockFetch(() => json(503, {}));
    expect(await failure()).toBe('unreachable');
    mockFetch(() => json(429, {}));
    expect(await failure()).toBe('throttled');
    expect(readSession(SERVER.url)?.token).toBe(T1);
    mockFetch(() => json(401, {}));
    await expect(resumeSession(SERVER)).rejects.toMatchObject({ kind: 'ended', message: SESSION_ENDED });
    expect(localStorage.length).toBe(0);
    expect(await failure()).toBe('ended');
  });

  it('one that another tab signed out meanwhile does not come back', async () => {
    writeSession(SERVER.url, kept());
    mockFetch(() => {
      localStorage.clear();
      return json(200, ME);
    });
    await expect(resumeSession(SERVER)).rejects.toMatchObject({ kind: 'ended' });
    expect(currentSession()).toBeNull();
  });

  it('one past its end or the idle limit is dropped, and the idle one ended on its server', async () => {
    writeSession(SERVER.url, kept({ expires: Date.now() - 1 }));
    writeSession(OTHER.url, kept({ token: T2, active: Date.now() - 31 * 60_000 }));
    const { calls } = server();
    expect(sweepSessions()).toEqual(new Map([[SERVER.url, 'expired']]));
    writePrefs({ recent: [], idleMinutes: 30, autoplay: true });
    await expect(resumeSession(OTHER)).rejects.toMatchObject({ kind: 'ended' });
    expect(calls.map((c) => [c.url, auth(c)])).toEqual([[`${OTHER.url}/api/v1/logout`, `Bearer ${T2}`]]);
    expect(Object.keys(localStorage)).toEqual(['osc.prefs']);
  });
});

describe('sign-out with a kept session', () => {
  it('Sign out and the idle sign-out drop the entry and call logout', async () => {
    for (const reason of ['user', 'idle'] as const) {
      const { calls } = server();
      await signIn(SERVER, 'alice', PASSWORD);
      signOut(reason);
      expect(localStorage.length).toBe(0);
      expect(logouts(calls)).toHaveLength(1);
      expect(logouts(calls)[0]?.init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit' });
      expect(auth(logouts(calls)[0])).toBe(`Bearer ${T1}`);
      expect(headerOf(logouts(calls)[0]?.init ?? {}, 'X-Requested-By')).toBe('open-streamer-console');
    }
  });

  it('only the idle sign-out ends the idle sessions of the servers no tab is on', async () => {
    const { calls } = server();
    await signIn(SERVER, 'alice', PASSWORD);
    writePrefs({ recent: [], idleMinutes: 15, autoplay: true });
    writeSession(OTHER.url, kept({ token: T2, active: Date.now() - 16 * 60_000 }));
    signOut('user');
    expect(readSession(OTHER.url)?.token).toBe(T2);
    await signIn(SERVER, 'alice', PASSWORD);
    signOut('idle');
    expect(readSession(OTHER.url)).toBeNull();
    expect(logouts(calls).map((c) => [c.url, auth(c)])).toContainEqual([`${OTHER.url}/api/v1/logout`, `Bearer ${T2}`]);
  });

  it('a 401 drops the entry, with no logout', async () => {
    const { calls } = server(T1, () => json(401, {}));
    await signIn(SERVER, 'alice', PASSWORD);
    await expect(api('/api/v1/streams')).rejects.toMatchObject({ status: 401 });
    expect(reasons).toEqual(['expired']);
    expect(localStorage.length).toBe(0);
    expect(logouts(calls)).toHaveLength(0);
  });

  it("the session's end signs out", async () => {
    vi.useFakeTimers();
    server();
    await signIn(SERVER, 'alice', PASSWORD);
    vi.advanceTimersByTime(7 * 86_400_000 - 2_000);
    expect(currentSession()).not.toBeNull();
    vi.advanceTimersByTime(2_000);
    expect(reasons).toEqual(['expired']);
    expect(localStorage.length).toBe(0);
  });

  it('Switch server leaves the entry, one for each server, and the first is there to come back to', async () => {
    const { calls } = server();
    await signIn(SERVER, 'alice', PASSWORD);
    signOut('switch');
    expect(logouts(calls)).toHaveLength(0);
    server(T2);
    await signIn(OTHER, 'alice', PASSWORD);
    expect(readSession(SERVER.url)?.token).toBe(T1);
    expect(readSession(OTHER.url)?.token).toBe(T2);
    signOut('switch');
    const back = server();
    expect((await resumeSession(SERVER)).server).toBe(SERVER);
    expect(auth(back.calls[0])).toBe(`Bearer ${T1}`);
    // Signing out of one server leaves the other's.
    signOut('user');
    expect(Object.keys(localStorage)).toEqual([sessionKey(OTHER.url)]);
    forgetSession(OTHER.url);
    expect(localStorage.length).toBe(0);
    expect(logouts(back.calls).map((c) => auth(c))).toEqual([`Bearer ${T1}`, `Bearer ${T2}`]);
  });
});

describe('the other tabs of a server', () => {
  it('a sign-out in another tab signs this one out, and sends nothing', async () => {
    const { calls } = server();
    await signIn(SERVER, 'alice', PASSWORD);
    window.dispatchEvent(new StorageEvent('storage', { key: 'osc.prefs', newValue: '{}' }));
    window.dispatchEvent(new StorageEvent('storage', { key: sessionKey(OTHER.url), newValue: null }));
    expect(currentSession()).not.toBeNull();
    elsewhere(null);
    expect(reasons).toEqual(['elsewhere']);
    expect(calls).toHaveLength(1);
  });

  it('one that went at the idle limit says so in every tab', async () => {
    server();
    await signIn(SERVER, 'alice', PASSWORD);
    writePrefs({ recent: [], idleMinutes: 15, autoplay: true });
    writeSession(SERVER.url, kept({ active: Date.now() - 15 * 60_000 }));
    elsewhere(null);
    expect(reasons).toEqual(['idle']);
  });

  it('one the server refused in another tab says so here too', async () => {
    // What the other tab writes, as this tab hears it.
    const heard: { oldValue: string | null; newValue: string | null }[] = [];
    const watch = (run: () => void) => {
      const set = Storage.prototype.setItem;
      const remove = Storage.prototype.removeItem;
      const spies = [
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
          if (k === KEY) heard.push({ oldValue: this.getItem(k), newValue: v });
          set.call(this, k, v);
        }),
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, k) {
          if (k === KEY) heard.push({ oldValue: this.getItem(k), newValue: null });
          remove.call(this, k);
        }),
      ];
      run();
      for (const s of spies) s.mockRestore();
    };
    server();
    await signIn(SERVER, 'alice', PASSWORD);
    watch(() => signOut('expired'));
    expect(localStorage.length).toBe(0);
    // This tab: all of them at once, or one by one, whatever the storage already holds.
    for (const events of [heard, heard.slice(-1)]) {
      reasons.length = 0;
      server();
      await signIn(SERVER, 'alice', PASSWORD);
      localStorage.clear();
      for (const e of events) window.dispatchEvent(new StorageEvent('storage', { key: KEY, ...e }));
      expect(reasons).toEqual(['expired']);
    }
  });

  it('a late event of an earlier session leaves a fresh sign-in alone', async () => {
    server(T2);
    await signIn(SERVER, 'alice', PASSWORD);
    const old = JSON.stringify(kept());
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, oldValue: old, newValue: null }));
    window.dispatchEvent(
      new StorageEvent('storage', { key: KEY, oldValue: null, newValue: JSON.stringify(kept({ user: 'bob' })) }),
    );
    expect(reasons).toEqual([]);
    expect(currentSession()).not.toBeNull();
    expect(readSession(SERVER.url)?.token).toBe(T2);
  });

  it('an entry this tab wrote back as another removed it goes too', async () => {
    server();
    await signIn(SERVER, 'alice', PASSWORD);
    // The removal comes after this tab's own write of when its user was active.
    const entry = localStorage.getItem(KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, oldValue: entry, newValue: null }));
    expect(reasons).toEqual(['elsewhere']);
    expect(localStorage.length).toBe(0);
  });

  it('another user signs this tab out and keeps their own entry', async () => {
    server();
    await signIn(SERVER, 'alice', PASSWORD);
    elsewhere(kept({ token: T2, user: 'bob' }));
    expect(reasons).toEqual(['elsewhere']);
    expect(readSession(SERVER.url)?.user).toBe('bob');
  });

  it('the same user signed in again: this tab goes on with the new token', async () => {
    const { calls } = server();
    await signIn(SERVER, 'alice', PASSWORD);
    elsewhere(kept({ token: T2 }));
    expect(reasons).toEqual([]);
    await api('/api/v1/streams');
    expect(auth(calls.at(-1))).toBe(`Bearer ${T2}`);
  });

  it('signing in again ends the session it replaces', async () => {
    writeSession(SERVER.url, kept());
    const { calls } = server(T2);
    await signIn(SERVER, 'alice', PASSWORD);
    expect(logouts(calls).map((c) => auth(c))).toEqual([`Bearer ${T1}`]);
    expect(readSession(SERVER.url)?.token).toBe(T2);
  });

  it('a 401 to a token another tab replaced is sent again with the new one, a write too', async () => {
    const { calls } = server(T1, (_path, init) =>
      headerOf(init, 'Authorization') === `Bearer ${T2}` ? json(200, ME) : json(401, {}),
    );
    await signIn(SERVER, 'alice', PASSWORD);
    // The entry is new, and its event has not come yet.
    writeSession(SERVER.url, kept({ token: T2 }));
    await expect(api('/api/v1/config', { method: 'PUT', json: { a: 1 } })).resolves.toMatchObject({ status: 200 });
    const puts = calls.filter((c) => c.init.method === 'PUT');
    expect(puts.map((c) => [auth(c), c.init.body])).toEqual([
      [`Bearer ${T1}`, '{"a":1}'],
      [`Bearer ${T2}`, '{"a":1}'],
    ]);
    expect(reasons).toEqual([]);
  });

  it("a late 401 is never sent again as another user's", async () => {
    let answer: (r: Response) => void = () => {};
    server();
    await signIn(SERVER, 'alice', PASSWORD);
    mockFetch((url) =>
      pathOf(url) === '/api/v1/logout'
        ? new Response(null, { status: 204 })
        : new Promise<Response>((r) => (answer = r)),
    );
    const late = api('/api/v1/streams').catch((e: unknown) => e);
    await Promise.resolve();
    signOut('user');
    const { calls } = mockFetch(() => json(200, loginDoc(T2, { ...ME, name: 'bob' })));
    await signIn(SERVER, 'bob', PASSWORD);
    answer(json(401, {}));
    expect(await late).toMatchObject({ status: 401 });
    expect(calls).toHaveLength(1);
    expect(currentSession()?.user).toBe('bob');
  });

  it('a page back from the back/forward cache finds out by itself', async () => {
    server();
    await signIn(SERVER, 'alice', PASSWORD);
    localStorage.clear();
    window.dispatchEvent(new Event('pageshow'));
    expect(reasons).toEqual(['elsewhere']);
  });
});

describe("the server's document", () => {
  it('has login and logout as the console calls them', () => {
    const doc = JSON.parse(openapiText);
    const { login, logout } = { login: doc.paths['/api/v1/login']?.post, logout: doc.paths['/api/v1/logout']?.post };
    const ref: string = login?.responses['200'].content['application/json'].schema.$ref;
    const schema = doc.components.schemas[ref.split('/').at(-1) ?? ''];
    expect(schema.required).toEqual(expect.arrayContaining(['expires_at', 'me', 'token']));
    expect(new RegExp(schema.properties.token.pattern).test(T1)).toBe(true);
    expect(schema.properties.token.pattern).toBe('^ossi_[A-Za-z0-9_-]{43}$');
    expect(Object.keys(logout?.responses ?? {})).toContain('204');
  });
});
