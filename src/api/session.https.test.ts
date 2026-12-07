// @vitest-environment-options {"url": "https://console.example/"}
import { afterEach, describe, expect, it } from 'vitest';
import { json, ME, mockFetch, SERVER } from '../test/http';
import { SignInError, signIn, signOut } from './session';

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

  it('signs in to an https server', async () => {
    const { calls } = mockFetch(() => json(200, ME));
    await signIn({ ...SERVER, url: 'https://h.example:8443' }, 'alice', 'pw');
    expect(calls).toHaveLength(1);
  });
});
