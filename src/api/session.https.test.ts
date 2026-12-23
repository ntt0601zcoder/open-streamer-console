// @vitest-environment-options {"url": "https://console.example/"}
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hangUntilAborted, json, ME, mockFetch, olderServer, SERVER } from '../test/http';
import { MIXED_CONTENT_HINT, SignInError, signIn, signOut } from './session';

afterEach(() => {
  signOut('user');
});

describe('signIn from an https page', () => {
  it('refuses an http server as mixed-content without fetching', async () => {
    const { calls } = mockFetch(() => json(200, ME));
    expect(location.protocol).toBe('https:');
    const e = await signIn(SERVER, 'alice', 'pw').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(SignInError);
    expect((e as SignInError).kind).toBe('mixed-content');
    expect((e as SignInError).message).toBe(
      "This console is served over HTTPS, so the browser won't connect to an http:// server.",
    );
    expect(calls).toHaveLength(0);
  });

  it('lets an http loopback server through (potentially trustworthy) and refuses every other http one', async () => {
    for (const url of ['http://127.0.0.1:8081', 'http://127.9.0.1:1', 'http://localhost:8081', 'http://[::1]:8081']) {
      const { calls, spy } = olderServer(() => json(200, ME));
      await signIn({ ...SERVER, url }, 'alice', 'pw');
      expect(calls.map((c) => c.url)).toEqual([`${url}/api/v1/login`, `${url}/api/v1/me`]);
      spy.mockRestore();
      signOut('user');
    }
    for (const url of ['http://10.0.0.5:8081', 'http://128.0.0.1:1', 'http://localhost.example:1', 'http://[::2]:1']) {
      const { calls, spy } = mockFetch(() => json(200, ME));
      const e = await signIn({ ...SERVER, url }, 'alice', 'pw').catch((x: unknown) => x);
      expect((e as SignInError).kind).toBe('mixed-content');
      expect(calls).toHaveLength(0);
      spy.mockRestore();
    }
  });

  // The hedged text: Safari's block first, then R-CN7's CORS help, since in Chromium and
  // Firefox the same failure is a server that is down, slow or missing this origin.
  const hedged = (server: string) =>
    `Can't reach ${server}. This page is served over HTTPS and the server over http://: Safari blocks that, so open the ` +
    "console over http or serve the server's API over https. Otherwise, if this console isn't served by that server, " +
    'add https://console.example to server.api.cors.origins on it (and keep Content-Type and the methods the console ' +
    'uses in server.api.cors), then restart it.';

  it("a failed call to an http loopback server names Safari's block and keeps the CORS help", async () => {
    const { calls } = mockFetch(() => Promise.reject(new TypeError('Load failed')));
    const e = await signIn({ ...SERVER, url: 'http://127.0.0.1:8081' }, 'alice', 'pw').catch((x: unknown) => x);
    expect(calls).toHaveLength(1);
    expect((e as SignInError).kind).toBe('unreachable');
    expect((e as SignInError).message).toBe(hedged('Lab'));
    expect((e as SignInError).message).toContain(MIXED_CONTENT_HINT);
  });

  it('a timeout on an http loopback server gets the same hedged text', async () => {
    const timeouts = new AbortController();
    const spy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeouts.signal);
    mockFetch((_url, init) => hangUntilAborted(init));
    const p = signIn({ ...SERVER, url: 'http://127.0.0.1:8081' }, 'alice', 'pw').catch((x: unknown) => x);
    await Promise.resolve();
    expect(spy).toHaveBeenCalledWith(10_000);
    timeouts.abort(new DOMException('timed out', 'TimeoutError'));
    const e = await p;
    expect((e as SignInError).kind).toBe('unreachable');
    expect((e as SignInError).message).toBe(hedged('Lab'));
  });

  it('a failed call to an https server keeps the CORS advice', async () => {
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    const e = await signIn({ ...SERVER, url: 'https://h.example:8443' }, 'alice', 'pw').catch((x: unknown) => x);
    expect((e as SignInError).kind).toBe('unreachable');
    expect((e as SignInError).message).toContain('server.api.cors.origins');
  });

  it('signs in to an https server', async () => {
    const { calls } = olderServer(() => json(200, ME));
    await signIn({ ...SERVER, url: 'https://h.example:8443' }, 'alice', 'pw');
    expect(calls).toHaveLength(2);
  });
});
