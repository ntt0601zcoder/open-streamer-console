import { afterEach, describe, expect, it, vi } from 'vitest';
import { hangUntilAborted, headerOf, json, ME, mockFetch, olderServer, pathOf, SERVER } from '../test/http';
import { api } from './client';
import { cleartext, currentSession, onSession, refreshSession, SignInError, signIn, signOut } from './session';

/**
 * Sessions on a server without login (v2.0.0, v2.0.1), and what every sign-in
 * shares. session.login.test.ts has the servers with login.
 */
const PASSWORD = 'correct horse';
const B64 = btoa(`alice:${PASSWORD}`);

afterEach(() => {
  signOut('user');
  localStorage.clear();
  sessionStorage.clear();
});

async function failure(p: Promise<unknown>): Promise<SignInError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(SignInError);
    return e as SignInError;
  }
  throw new Error('signIn did not fail');
}

describe('signIn', () => {
  it('sends Basic, credentials omit, no-store and no X-Requested-By', async () => {
    const { calls } = olderServer(() => json(200, ME));
    const s = await signIn(SERVER, 'alice', PASSWORD);
    // Login is asked for first: 404 there means Basic with every call, as console v2.0.1 did.
    expect(calls.map((c) => pathOf(c.url))).toEqual(['/api/v1/login', '/api/v1/me']);
    const c = calls[1];
    expect(c?.url).toBe('http://10.0.0.5:8081/api/v1/me');
    expect(c?.init.method).toBe('GET');
    expect(headerOf(c?.init ?? {}, 'Authorization')).toBe(`Basic ${B64}`);
    expect(headerOf(c?.init ?? {}, 'X-Requested-By')).toBeNull();
    expect(c?.init.credentials).toBe('omit');
    expect(c?.init.cache).toBe('no-store');
    // A 30x is never followed: it must not take the password to another origin (m5).
    expect(c?.init.redirect).toBe('error');
    expect(c?.init.signal).toBeInstanceOf(AbortSignal);
    expect(s).toEqual({
      server: SERVER,
      user: 'alice',
      role: 'editor',
      streams: ['cam1'],
      version: '2.0.0',
      endpoints: ME.endpoints,
    });
    expect(currentSession()).toBe(s);
  });

  it('encodes a non-ASCII password as UTF-8', async () => {
    const { calls } = olderServer(() => json(200, ME));
    await signIn(SERVER, 'ålice', 'pässwörd');
    const bytes = new TextEncoder().encode('ålice:pässwörd');
    expect(headerOf(calls[0]?.init ?? {}, 'Authorization')).toBe(`Basic ${btoa(String.fromCharCode(...bytes))}`);
  });

  it('never stores the credential', async () => {
    olderServer(() => json(200, ME));
    await signIn(SERVER, 'alice', PASSWORD);
    const stores = [localStorage, sessionStorage];
    for (const st of stores) {
      for (let i = 0; i < st.length; i++) {
        const v = `${st.key(i)}=${st.getItem(st.key(i) ?? '')}`;
        expect(v).not.toContain(PASSWORD);
        expect(v).not.toContain(B64);
      }
    }
    const doc = JSON.stringify(currentSession());
    expect(doc).not.toContain(PASSWORD);
    expect(doc).not.toContain(B64);
    expect(document.cookie).toBe('');
  });

  it('maps 401 to credentials, 429 to throttled, TypeError to unreachable and 404 to unsupported', async () => {
    mockFetch(() => json(401, { error: { code: 'unauthorized', message: 'x' } }));
    let e = await failure(signIn(SERVER, 'alice', 'bad'));
    expect(e.kind).toBe('credentials');
    expect(e.message).toBe("That user name and password don't match.");

    mockFetch(() => json(429, {}, { 'Retry-After': '7' }));
    e = await failure(signIn(SERVER, 'alice', 'bad'));
    expect(e.kind).toBe('throttled');
    expect(e.retryAfter).toBe(7);
    expect(e.message).toBe('Too many attempts. Try again in 7 s.');

    mockFetch(() => json(429, {}));
    e = await failure(signIn(SERVER, 'alice', 'bad'));
    expect(e.retryAfter).toBeUndefined();
    expect(e.message).toBe('Too many attempts. Try again in a few seconds.');

    mockFetch(() => json(429, {}, { 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' }));
    e = await failure(signIn(SERVER, 'alice', 'bad'));
    expect(e.retryAfter).toBeUndefined();

    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    e = await failure(signIn(SERVER, 'alice', PASSWORD));
    expect(e.kind).toBe('unreachable');
    expect(e.message).toBe(
      "Can't reach Lab. If this console isn't served by that server, add http://localhost:3000 to " +
        'server.api.cors.origins on it (and keep Content-Type and the methods the console uses in ' +
        'server.api.cors), then restart it.',
    );
    expect(e.message).not.toContain(PASSWORD);

    mockFetch(() => json(404, { error: { code: 'not_found', message: 'not found' } }));
    e = await failure(signIn(SERVER, 'alice', PASSWORD));
    expect(e.kind).toBe('unsupported');
    expect(e.message).toBe("This server doesn't support this console. Use the console it serves at /console/.");
    expect(currentSession()).toBeNull();
  });

  it('gives a same-origin server no CORS advice, and other statuses and bodies their kinds', async () => {
    const here = { name: null, url: location.origin, sameOrigin: true, kind: 'this' as const };
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    let e = await failure(signIn(here, 'alice', PASSWORD));
    expect(e.message).toBe("Can't reach http://localhost:3000.");

    mockFetch(() => json(500, {}));
    e = await failure(signIn(SERVER, 'alice', PASSWORD));
    expect(e.kind).toBe('unreachable');
    expect(e.message).toBe('Lab answered 500. Try again later.');

    mockFetch(() => new Response('<html>', { status: 200 }));
    expect((await failure(signIn(SERVER, 'alice', PASSWORD))).kind).toBe('unsupported');

    mockFetch(() => json(200, { name: 'alice', role: 'root', streams: null, version: '1', endpoints: {} }));
    expect((await failure(signIn(SERVER, 'alice', PASSWORD))).kind).toBe('unsupported');
    expect(currentSession()).toBeNull();
  });

  it('a sign-in that gets no answer in 10 s is unreachable', async () => {
    const timeouts = new AbortController();
    const spy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeouts.signal);
    mockFetch((_url, init) => hangUntilAborted(init));
    const p = failure(signIn(SERVER, 'alice', PASSWORD));
    await Promise.resolve();
    expect(spy).toHaveBeenCalledWith(10_000);
    timeouts.abort(new DOMException('timed out', 'TimeoutError'));
    expect((await p).kind).toBe('unreachable');
  });
});

describe('overlapping sign-ins', () => {
  it('a late 200 to an abandoned sign-in does not replace the session', async () => {
    const pending: ((r: Response) => void)[] = [];
    olderServer(() => new Promise<Response>((r) => pending.push(r)));
    const toA = signIn(SERVER, 'alice', 'pw-a').catch((x: unknown) => x);
    const B = { ...SERVER, name: 'B', url: 'http://10.0.0.6:8081' };
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const toB = signIn(B, 'alice', 'pw-b');
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[1]?.(json(200, ME));
    const s = await toB;
    expect(currentSession()).toBe(s);
    pending[0]?.(json(200, { ...ME, name: 'a-user' }));
    const e = await toA;
    expect(e).toBeInstanceOf(DOMException);
    expect((e as DOMException).name).toBe('AbortError');
    expect(currentSession()).toBe(s);
    expect(currentSession()?.server.url).toBe(B.url);
  });

  it('a later sign-in drops an earlier one whose answer is an error, and a sign-out drops one in flight', async () => {
    const pending: ((r: Response) => void)[] = [];
    olderServer(() => new Promise<Response>((r) => pending.push(r)));
    const first = signIn(SERVER, 'alice', 'x').catch((x: unknown) => x);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const second = signIn(SERVER, 'alice', PASSWORD);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[0]?.(json(401, {}));
    expect(((await first) as DOMException).name).toBe('AbortError');
    pending[1]?.(json(200, ME));
    await second;

    signOut('user');
    const third = signIn(SERVER, 'alice', PASSWORD).catch((x: unknown) => x);
    await vi.waitFor(() => expect(pending).toHaveLength(3));
    signOut('switch');
    pending[2]?.(json(200, ME));
    expect(((await third) as DOMException).name).toBe('AbortError');
    expect(currentSession()).toBeNull();
  });

  it('the caller signal cancels with its reason, combined with the 10 s timeout', async () => {
    const timeouts = new AbortController();
    const spy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeouts.signal);
    mockFetch((_url, init) => hangUntilAborted(init));
    const ac = new AbortController();
    const p = signIn(SERVER, 'alice', PASSWORD, ac.signal).catch((x: unknown) => x);
    await Promise.resolve();
    expect(spy).toHaveBeenCalledWith(10_000);
    ac.abort('cancelled');
    expect(await p).toBe('cancelled');

    const q = failure(signIn(SERVER, 'alice', PASSWORD, new AbortController().signal));
    await Promise.resolve();
    timeouts.abort(new DOMException('t', 'TimeoutError'));
    expect((await q).kind).toBe('unreachable');

    const done = new AbortController();
    done.abort('early');
    await expect(signIn(SERVER, 'alice', PASSWORD, done.signal)).rejects.toBe('early');
    expect(currentSession()).toBeNull();
  });

  it('a body that fails after a later sign-in began is dropped, not unsupported', async () => {
    let answer: (r: Response) => void = () => {};
    mockFetch(() => new Promise<Response>((r) => (answer = r)));
    const p = signIn(SERVER, 'alice', PASSWORD).catch((x: unknown) => x);
    await Promise.resolve();
    const res = new Response('{broken', { status: 200 });
    const json0 = res.json.bind(res);
    vi.spyOn(res, 'json').mockImplementation(async () => {
      signOut('switch');
      return json0();
    });
    answer(res);
    expect(((await p) as DOMException).name).toBe('AbortError');
  });
});

describe('refreshSession', () => {
  it('a changed role, mint list or endpoints replace the session and notify; the same answer does not (I3)', async () => {
    olderServer(() => json(200, ME));
    const first = await signIn(SERVER, 'alice', PASSWORD);
    const seen: unknown[] = [];
    const off = onSession((s) => seen.push(s));
    const { calls } = olderServer(() => json(200, ME));
    await refreshSession();
    // Read with the held credential, never followed.
    expect(calls[0]?.url).toBe('http://10.0.0.5:8081/api/v1/me');
    expect(headerOf(calls[0]?.init ?? {}, 'Authorization')).toBe(`Basic ${B64}`);
    expect(calls[0]?.init.redirect).toBe('error');
    expect(currentSession()).toBe(first);
    expect(seen).toEqual([]);
    mockFetch(() =>
      json(200, { ...ME, role: 'viewer', streams: null, endpoints: { http: 9090, srt: 9999, srt_app: 'live' } }),
    );
    await refreshSession();
    const next = currentSession();
    expect(next).toEqual({
      ...first,
      role: 'viewer',
      streams: null,
      endpoints: { http: 9090, srt: 9999, srt_app: 'live' },
    });
    expect(next?.server).toBe(first.server);
    expect(seen).toEqual([next]);
    off();
  });

  it('a failure keeps the session; a 401 signs out as expired; signed out it reads nothing', async () => {
    olderServer(() => json(200, ME));
    const first = await signIn(SERVER, 'alice', PASSWORD);
    mockFetch(() => json(500, {}));
    await refreshSession();
    mockFetch(() => json(200, { name: 'alice', role: 'root' }));
    await refreshSession();
    mockFetch(() => json(200, { ...ME, name: 'bob' }));
    await refreshSession();
    expect(currentSession()).toBe(first);
    const reasons: unknown[] = [];
    const off = onSession((s, r) => {
      if (s === null) reasons.push(r);
    });
    mockFetch(() => json(401, {}));
    await refreshSession();
    expect(currentSession()).toBeNull();
    expect(reasons).toEqual(['expired']);
    const { calls } = olderServer(() => json(200, ME));
    await refreshSession();
    expect(calls).toHaveLength(0);
    off();
  });

  it('an answer that arrives after a sign-out and a new sign-in, or after a later refresh, is dropped', async () => {
    olderServer(() => json(200, ME));
    await signIn(SERVER, 'alice', PASSWORD);
    let answer: (r: Response) => void = () => {};
    mockFetch(() => new Promise<Response>((r) => (answer = r)));
    const late = refreshSession();
    signOut('user');
    olderServer(() => json(200, ME));
    const again = await signIn(SERVER, 'alice', PASSWORD);
    answer(json(200, { ...ME, role: 'viewer' }));
    await late;
    expect(currentSession()).toBe(again);

    const answers: ((r: Response) => void)[] = [];
    mockFetch(() => new Promise<Response>((r) => answers.push(r)));
    const older = refreshSession();
    const newer = refreshSession();
    answers[1]?.(json(200, { ...ME, role: 'token' }));
    await newer;
    answers[0]?.(json(200, { ...ME, role: 'viewer' }));
    await older;
    expect(currentSession()?.role).toBe('token');
  });
});

describe('signOut', () => {
  it('clears and notifies with the reason', async () => {
    olderServer(() => json(200, ME));
    const seen: [unknown, unknown][] = [];
    const off = onSession((s, r) => seen.push([s, r]));
    const s = await signIn(SERVER, 'alice', PASSWORD);
    signOut('idle');
    expect(currentSession()).toBeNull();
    expect(seen).toEqual([
      [s, undefined],
      [null, 'idle'],
    ]);
    signOut('user');
    expect(seen).toHaveLength(2);
    off();
    await signIn(SERVER, 'alice', PASSWORD);
    expect(seen).toHaveLength(2);
    await expect(api('/api/v1/streams')).resolves.toMatchObject({ status: 200 });
    signOut('user');
    // The credential is gone with the session.
    await expect(api('/api/v1/streams')).rejects.toMatchObject({ code: 'signed-out' });
  });
});

describe('cleartext', () => {
  it('is http: to a host that is not loopback', () => {
    expect(cleartext('http://10.0.0.5:1')).toBe(true);
    expect(cleartext('http://h.example:8080')).toBe(true);
    for (const u of ['http://127.0.0.2:1', 'http://[::1]:1', 'http://localhost:1', 'https://10.0.0.5:1']) {
      expect(cleartext(u)).toBe(false);
    }
    expect(cleartext('not a url')).toBe(true);
    expect(cleartext('https:// broken')).toBe(false);
  });
});
