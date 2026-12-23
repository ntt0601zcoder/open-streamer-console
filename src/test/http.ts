import { vi } from 'vitest';
import { type ServerChoice, type Session, signIn } from '../api/session';

/** A JSON response. */
export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export type FetchCall = { url: string; init: RequestInit };

/** Replaces fetch with handler and records every call. */
export function mockFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return handler(url, init);
  });
  return { calls, spy };
}

/** A fetch that never answers, and rejects with the signal's reason once its signal aborts. */
export function hangUntilAborted(init: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const s = init.signal;
    if (s?.aborted) reject(s.reason);
    s?.addEventListener('abort', () => reject(s.reason));
  });
}

export const ME = {
  name: 'alice',
  role: 'editor',
  streams: ['cam1'],
  version: '2.0.0',
  endpoints: { http: 8080, rtmp: 1935, rtmp_app: 'live' },
};

export const SERVER: ServerChoice = { name: 'Lab', url: 'http://10.0.0.5:8081', sameOrigin: false, kind: 'listed' };

/** A login session's token made of one repeated character. */
export const tokenOf = (c: string) => `ossi_${c.repeat(43)}`;

/** What POST /api/v1/login answers: a session of seven days from now, by default. */
export function loginDoc(token = tokenOf('a'), me: object = ME, expires = Date.now() + 7 * 86_400_000) {
  return { token, expires_at: new Date(expires).toISOString(), idle_sec: 43_200, me };
}

/** The path of a call. */
export const pathOf = (url: string) => new URL(url).pathname;

/** A server without login (v2.0.1 and older): 404 to it, else what handler answers. */
export function olderServer(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  return mockFetch((url, init) =>
    pathOf(url) === '/api/v1/login' ? new Response('404 page not found\n', { status: 404 }) : handler(url, init),
  );
}

/**
 * Signs in as alice to server with a one-off fetch mock, then restores
 * fetch. The server has no login, so nothing is stored and a sign-out sends
 * nothing: what a page test wants. session.login.test.ts has the servers with one.
 */
export async function signInForTest(server: ServerChoice = SERVER, me: object = ME): Promise<Session> {
  const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(404, {})).mockResolvedValueOnce(json(200, me));
  try {
    return await signIn(server, 'alice', 'correct horse');
  } finally {
    spy.mockRestore();
  }
}

export function headerOf(init: RequestInit, name: string): string | null {
  return new Headers(init.headers).get(name);
}
