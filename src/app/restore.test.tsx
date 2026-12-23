import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentSession, signOut } from '../api/session';
import { writePrefs } from '../lib/prefs';
import { type KeptSession, readSession, writeSession } from '../lib/sessionStore';
import { headerOf, json, ME, mockFetch, pathOf, SERVER, tokenOf } from '../test/http';
import { App } from './App';
import { stopIdle } from './idleControl';
import { clearKeptRoute } from './kept';
import { restoreSession } from './restore';

const T = tokenOf('r');
const EDGE2 = 'http://10.0.0.6:8081';
const LIST = {
  mode: 'standalone',
  servers: [
    { name: 'Lab', url: SERVER.url },
    { name: 'edge-2', url: EDGE2 },
  ],
};
const kept = (o: Partial<KeptSession> = {}): KeptSession => ({
  token: T,
  user: 'alice',
  expires: Date.now() + 86_400_000,
  active: Date.now(),
  ...o,
});

function serve(me: () => Response | Promise<Response>) {
  return mockFetch((url) => {
    const path = pathOf(url);
    if (path.endsWith('/config.json')) return json(200, LIST);
    if (path === '/api/v1/me') return me();
    if (path === '/api/v1/logout') return new Response(null, { status: 204 });
    return json(404, {});
  });
}

const last = (url: string, idleMinutes: 0 | 30 = 0) =>
  writePrefs({ lastServerUrl: url, lastUser: 'alice', recent: [], idleMinutes, autoplay: true });

function open(hash: string, state: unknown = null) {
  history.replaceState(state, '', `/${hash}`);
  const done = restoreSession();
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  return done;
}

beforeEach(() => {
  last(SERVER.url);
});

afterEach(() => {
  stopIdle();
  mockFetch(() => new Response(null, { status: 204 }));
  act(() => signOut('user'));
  clearKeptRoute();
  localStorage.clear();
  history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('a page opened with a kept session', () => {
  it('checks it before it shows a page, and keeps the address with its query', async () => {
    writeSession(SERVER.url, kept());
    let answer: (r: Response) => void = () => {};
    const { calls } = serve(() => new Promise<Response>((r) => (answer = r)));
    const done = open('#/no-such-page?tag=a');
    expect(screen.getByText('Signing in to 10.0.0.5:8081…')).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('heading', { name: 'Sign in' })).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
    await waitFor(() => expect(calls.some((c) => pathOf(c.url) === '/api/v1/me')).toBe(true));
    expect(location.hash).toBe('#/no-such-page?tag=a');
    await act(async () => {
      answer(json(200, ME));
      await done;
    });
    // The server has its listed name again.
    expect(document.querySelector('.slate-name')).toHaveTextContent('Lab');
    expect(screen.getByRole('heading', { name: 'No page here' })).toBeInTheDocument();
    expect(location.hash).toBe('#/no-such-page?tag=a');
    const me = calls.find((c) => pathOf(c.url) === '/api/v1/me');
    expect(headerOf(me?.init ?? {}, 'Authorization')).toBe(`Bearer ${T}`);
  });

  it('a tab goes back to its own server, not to the one another tab signed in to last', async () => {
    writeSession(SERVER.url, kept());
    writeSession(EDGE2, kept({ token: tokenOf('2') }));
    serve(() => json(200, ME));
    await act(() => open('#/none', { oscServer: EDGE2 }));
    expect(currentSession()?.server).toMatchObject({ name: 'edge-2', url: EDGE2 });
    expect(readSession(SERVER.url)).not.toBeNull();
    // Every entry it goes to names the server, and using the tab makes it the last one.
    act(() => {
      location.hash = '#/none2';
    });
    await waitFor(() => expect(history.state).toMatchObject({ oscServer: EDGE2 }));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(JSON.parse(localStorage.getItem('osc.prefs') ?? '{}').lastServerUrl).toBe(EDGE2);
  });

  it('one the server refuses goes to sign-in with the reason, and the address is kept for after it', async () => {
    writeSession(SERVER.url, kept());
    serve(() => json(401, {}));
    await act(() => open('#/none'));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('You were signed out: the server no longer accepts your sign-in.')).toBeInTheDocument();
    expect(readSession(SERVER.url)).toBeNull();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('a browser closed for longer than the idle limit starts signed out', async () => {
    writeSession(SERVER.url, kept({ active: Date.now() - 31 * 60_000 }));
    last(SERVER.url, 30);
    const { calls } = serve(() => json(200, ME));
    await act(() => open('#/none'));
    expect(await screen.findByText('You were signed out after 30 minutes without activity.')).toBeInTheDocument();
    expect(localStorage.length).toBe(1);
    expect(calls.some((c) => pathOf(c.url) === '/api/v1/me')).toBe(false);
    expect(calls.some((c) => pathOf(c.url) === '/api/v1/logout')).toBe(true);
  });

  it('with no answer the session stays, and the login page offers it again', async () => {
    writeSession(SERVER.url, kept());
    let up = false;
    serve(() => (up ? json(200, ME) : Promise.reject(new TypeError('Failed to fetch'))));
    await act(() => open('#/sessions?stream=cam1'));
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach Lab.");
    const go = await screen.findByRole('button', { name: 'Continue as alice' });
    expect(screen.queryByLabelText('Password')).toBeNull();
    await waitFor(() => expect(go).toHaveFocus());
    up = true;
    await userEvent.setup().click(go);
    await waitFor(() => expect(location.hash).toBe('#/sessions?stream=cam1'));
    expect(currentSession()?.user).toBe('alice');
  });
});

describe('the login page and the other servers', () => {
  it('Forget this address signs out of its server too', async () => {
    writeSession(EDGE2, kept({ token: tokenOf('2') }));
    writePrefs({ lastServerUrl: EDGE2, recent: [EDGE2], idleMinutes: 0, autoplay: true });
    const { calls } = mockFetch((url) => {
      if (pathOf(url).endsWith('/config.json')) return json(200, { ...LIST, servers: LIST.servers.slice(0, 1) });
      if (pathOf(url) === '/api/v1/logout') return new Response(null, { status: 204 });
      return Promise.reject(new TypeError('Failed to fetch'));
    });
    await act(() => open('#/login'));
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Forget this address' }));
    expect(readSession(EDGE2)).toBeNull();
    const out = calls.filter((c) => pathOf(c.url) === '/api/v1/logout');
    expect(out.map((c) => [c.url, headerOf(c.init, 'Authorization')])).toEqual([
      [`${EDGE2}/api/v1/logout`, `Bearer ${tokenOf('2')}`],
    ]);
  });

  it('Use another account shows the form; another server has its own', async () => {
    writeSession(SERVER.url, kept());
    serve(() => Promise.reject(new TypeError('Failed to fetch')));
    await act(() => open('#/login'));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Use another account' }));
    expect(screen.getByLabelText('User name')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Server'), 'edge-2');
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    // Signed in to edge-2 in another tab meanwhile.
    act(() => {
      writeSession(EDGE2, kept({ user: 'bob', token: tokenOf('b') }));
    });
    expect(screen.getByRole('button', { name: 'Continue as bob' })).toBeInTheDocument();
  });
});
