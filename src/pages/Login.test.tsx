import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentSession, signOut } from '../api/session';
import { App } from '../app/App';
import { clearKeptRoute } from '../app/kept';
import { OTHER_LABEL } from '../app/ServerPicker';
import { CONSOLE_VERSION } from '../app/version';
import { PREFS_KEY, readPrefs, writePrefs } from '../lib/prefs';
import { hangUntilAborted, json, ME, mockFetch, olderServer } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { CANCELLED, initialPick, LIST_LOADING, Login, PASSWORD_REQUIRED, reasonText, USER_REQUIRED } from './Login';

const CLEAR = 'Not encrypted: your password and your session cross the network in clear.';
const PW = 'correct horse battery';

const STANDALONE = {
  mode: 'standalone',
  version: '2.0.0',
  servers: [
    { name: 'Lab', url: 'http://10.0.0.5:8081' },
    { name: 'Edge 2', url: 'https://edge2.example:8443' },
  ],
};

type MeAnswer = (url: string, init: RequestInit) => Response | Promise<Response>;

/** fetch: config.json gets config, /me gets me. */
function serve(config: object | number, me: MeAnswer = () => json(200, ME)) {
  return mockFetch((url, init) => {
    if (url.endsWith('/config.json')) {
      return typeof config === 'number' ? new Response('', { status: config }) : json(200, config);
    }
    if (url.endsWith('/api/v1/me')) return me(url, init);
    return new Response('', { status: 404 });
  });
}

const picker = () => screen.getByRole('combobox', { name: 'Server' });
const userField = () => screen.getByLabelText('User name');
const passwordField = () => screen.getByLabelText('Password');
const signInButton = () => screen.getByRole('button', { name: 'Sign in' });

async function loaded() {
  await waitFor(() => expect(within(picker()).queryByText('Loading the server list…')).toBeNull());
}

async function fill(user: ReturnType<typeof userEvent.setup>, name = 'alice', pw = PW) {
  await user.clear(userField());
  if (name !== '') await user.type(userField(), name);
  if (pw !== '') await user.type(passwordField(), pw);
}

function go(path: string) {
  history.replaceState(null, '', `/#${path}`);
}

beforeEach(() => {
  go('/login');
});

afterEach(async () => {
  // A sign-in then a chosen sign-out, so no test inherits another's sign-out reason.
  vi.restoreAllMocks();
  await signInAs('editor');
  signOut('user');
  clearKeptRoute();
  localStorage.clear();
  go('/');
});

describe('Login: R-CN7 messages', () => {
  const cases: [string, MeAnswer, string][] = [
    ['401', () => json(401, { error: 'unauthorized' }), "That user name and password don't match."],
    ['429 with Retry-After', () => json(429, {}, { 'Retry-After': '7' }), 'Too many attempts. Try again in 7 s.'],
    ['429 without Retry-After', () => json(429, {}), 'Too many attempts. Try again in a few seconds.'],
    [
      '404 from /me',
      () => new Response('', { status: 404 }),
      "This server doesn't support this console. Use the console it serves at /console/.",
    ],
  ];

  for (const [what, me, text] of cases) {
    it(`exact message for ${what}`, async () => {
      serve(STANDALONE, me);
      const user = userEvent.setup();
      renderUi(<Login />);
      await loaded();
      await fill(user);
      await user.click(signInButton());
      expect(await screen.findByRole('alert')).toHaveTextContent(text);
      expect(currentSession()).toBeNull();
    });
  }

  it("Tabler's sign-in layout: the brand, a card with the h1 and the form, then the console's version", async () => {
    serve(STANDALONE);
    renderUi(<Login />);
    await loaded();
    const main = screen.getByRole('main');
    expect(main).toHaveClass('login', 'page', 'page-center');
    const column = main.querySelector(':scope > .container.container-tight.py-4') as HTMLElement;
    expect(column).not.toBeNull();
    const cardBody = column.querySelector('.card.card-md > .card-body') as HTMLElement;
    expect(within(cardBody).getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(cardBody.querySelector('form.login-form')).not.toBeNull();
    expect(cardBody.querySelector('.login-target[data-stripe] .login-target-name')).toHaveTextContent('Lab');
    expect(column.querySelector('.navbar-brand')).toHaveTextContent('Open Streamer');
    expect(column.lastElementChild).toHaveClass('text-secondary');
    expect(column.lastElementChild).toHaveTextContent(`Open Streamer console ${CONSOLE_VERSION}`);
  });

  it('the cross-origin unreachable message names location.origin and server.api.cors.origins', async () => {
    serve(STANDALONE, () => Promise.reject(new TypeError('Failed to fetch')));
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await fill(user);
    await user.click(signInButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      `Can't reach Lab. If this console isn't served by that server, add ${location.origin} to server.api.cors.origins on it (and keep Content-Type and the methods the console uses in server.api.cors), then restart it.`,
    );
    // A server problem: focus returns to the picker.
    await waitFor(() => expect(picker()).toHaveFocus());
  });

  it('"This server" unreachable says only that, with no CORS advice', async () => {
    serve({ mode: 'embedded', version: '2.0.0' }, () => Promise.reject(new TypeError('Failed to fetch')));
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await fill(user);
    await user.click(signInButton());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(`Can't reach ${location.origin}.`);
    expect(alert).not.toHaveTextContent('server.api.cors');
  });

  it('a wrong password moves focus back to the password field', async () => {
    serve(STANDALONE, () => json(401, {}));
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await fill(user);
    await user.click(signInButton());
    await screen.findByRole('alert');
    await waitFor(() => expect(passwordField()).toHaveFocus());
  });

  it('an empty user name or password is asked for before any request', async () => {
    const { calls } = serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await user.click(signInButton());
    expect(screen.getByText(USER_REQUIRED)).toBeInTheDocument();
    expect(userField()).toHaveFocus();
    await user.type(userField(), 'alice');
    expect(screen.queryByText(USER_REQUIRED)).toBeNull();
    await user.click(signInButton());
    expect(screen.getByText(PASSWORD_REQUIRED)).toBeInTheDocument();
    expect(passwordField()).toHaveFocus();
    expect(calls.filter((c) => c.url.endsWith('/api/v1/me'))).toHaveLength(0);
  });
});

describe('Login: the cleartext warning (I-5)', () => {
  it('a cleartext server shows the warning before submit, judged by the target server', async () => {
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    // Lab is http://10.0.0.5:8081.
    expect(screen.getByText(CLEAR)).toBeInTheDocument();
    await user.selectOptions(picker(), 'Edge 2');
    expect(screen.queryByText(CLEAR)).toBeNull();
    await user.selectOptions(picker(), OTHER_LABEL);
    const address = screen.getByRole('textbox', { name: 'Address' });
    await user.type(address, '127.0.0.1:8081');
    expect(screen.queryByText(CLEAR)).toBeNull();
    await user.clear(address);
    await user.type(address, '10.0.0.9:8081');
    expect(screen.getByText(CLEAR)).toBeInTheDocument();
    await user.clear(address);
    await user.type(address, 'https://10.0.0.9:8443');
    expect(screen.queryByText(CLEAR)).toBeNull();
  });

  it('"This server" on a loopback page is not cleartext', async () => {
    serve({ mode: 'embedded', version: '2.0.0' });
    renderUi(<Login />);
    await loaded();
    expect(location.hostname).toBe('localhost');
    expect(screen.queryByText(CLEAR)).toBeNull();
  });
});

describe('Login: after sign-in', () => {
  it('success goes to the role landing page', async () => {
    serve(STANDALONE);
    const user = userEvent.setup();
    render(<App />);
    await loaded();
    await fill(user);
    await user.click(signInButton());
    await waitFor(() => expect(location.hash).toBe('#/'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
  });

  it('a token user lands on /tokens', async () => {
    serve(STANDALONE, () => json(200, { ...ME, role: 'token' }));
    const user = userEvent.setup();
    render(<App />);
    await loaded();
    await fill(user);
    await user.click(signInButton());
    await waitFor(() => expect(location.hash).toBe('#/tokens'));
  });

  it('success goes back to a kept route on the same server', async () => {
    await signInAs('editor');
    act(() => signOut('expired'));
    go('/streams/cam1');
    serve(STANDALONE);
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(location.hash).toBe('#/login'));
    await loaded();
    await fill(user);
    await user.click(signInButton());
    await waitFor(() => expect(location.hash).toBe('#/streams/cam1'));
  });

  it('a kept route is not reopened on another server', async () => {
    await signInAs('editor');
    act(() => signOut('expired'));
    go('/streams/cam1');
    serve(STANDALONE);
    const user = userEvent.setup();
    render(<App />);
    await loaded();
    await user.selectOptions(picker(), 'Edge 2');
    await fill(user);
    await user.click(signInButton());
    await waitFor(() => expect(location.hash).toBe('#/'));
  });

  it('stores the server and user name, never the password, and starts no second idle timer', async () => {
    writePrefs({ ...readPrefs(), idleMinutes: 15 });
    const timers = vi.spyOn(globalThis, 'setTimeout');
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await user.selectOptions(picker(), 'Edge 2');
    await fill(user);
    const before = timers.mock.calls.filter(([, ms]) => ms === 15 * 60_000).length;
    await user.click(signInButton());
    await waitFor(() => expect(currentSession()).not.toBeNull());
    const p = readPrefs();
    expect(p.lastServerUrl).toBe('https://edge2.example:8443');
    expect(p.lastUser).toBe('alice');
    // A listed server is not a typed address.
    expect(p.recent).toEqual([]);
    const raw = localStorage.getItem(PREFS_KEY) ?? '';
    expect(raw).not.toContain(PW);
    expect(raw).not.toContain(btoa(`alice:${PW}`));
    // The login page itself arms no idle timer: the app owns it.
    expect(timers.mock.calls.filter(([, ms]) => ms === 15 * 60_000).length).toBe(before);
  });
});

describe('Login: the password', () => {
  it('is cleared after a failure', async () => {
    serve(STANDALONE, () => json(401, {}));
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await fill(user);
    await user.click(signInButton());
    await screen.findByRole('alert');
    expect(passwordField()).toHaveValue('');
    // Nothing of the credential reaches the page or the console.
    expect(document.body.innerHTML).not.toContain(PW);
    expect(document.body.innerHTML).not.toContain(btoa(`alice:${PW}`));
  });

  it('is cleared after success', async () => {
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await fill(user);
    await user.click(signInButton());
    await waitFor(() => expect(currentSession()).not.toBeNull());
    await waitFor(() => expect(passwordField()).toHaveValue(''));
  });

  it('is cleared after an unreachable server', async () => {
    serve(STANDALONE, () => Promise.reject(new TypeError('Failed to fetch')));
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await fill(user);
    await user.click(signInButton());
    await screen.findByRole('alert');
    expect(passwordField()).toHaveValue('');
  });
});

describe('Login: Cancel', () => {
  it('aborts the sign-in in flight; nothing is signed in', async () => {
    let signal: AbortSignal | undefined;
    serve(STANDALONE, (_url, init) => {
      signal = init.signal ?? undefined;
      return hangUntilAborted(init);
    });
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await fill(user);
    await user.click(signInButton());
    expect(await screen.findByText('Signing in to Lab…')).toHaveAttribute('role', 'status');
    expect(signInButton()).toHaveAttribute('aria-busy', 'true');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText(CANCELLED)).toHaveAttribute('role', 'status');
    expect(signal?.aborted).toBe(true);
    expect(currentSession()).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(passwordField()).toHaveValue('');
    await waitFor(() => expect(passwordField()).toHaveFocus());
  });

  it('leaving the page aborts it too', async () => {
    let signal: AbortSignal | undefined;
    serve(STANDALONE, (_url, init) => {
      signal = init.signal ?? undefined;
      return hangUntilAborted(init);
    });
    const user = userEvent.setup();
    const { unmount } = renderUi(<Login />);
    await loaded();
    await fill(user);
    await user.click(signInButton());
    await waitFor(() => expect(signal).toBeDefined());
    unmount();
    expect(signal?.aborted).toBe(true);
    expect(currentSession()).toBeNull();
  });
});

describe('Login: prefill, reasons, focus', () => {
  it('server and user prefilled from prefs, never the password', async () => {
    writePrefs({ ...readPrefs(), lastServerUrl: 'https://edge2.example:8443', lastUser: 'bob' });
    serve(STANDALONE);
    renderUi(<Login />);
    await loaded();
    expect(picker()).toHaveValue('c:https://edge2.example:8443');
    expect(userField()).toHaveValue('bob');
    expect(passwordField()).toHaveValue('');
    // Focus moves in an effect after the list loads: awaited, as the other first-focus tests do.
    await waitFor(() => expect(passwordField()).toHaveFocus());
  });

  it('a last server that was typed comes back as its recent address', async () => {
    writePrefs({ ...readPrefs(), lastServerUrl: 'http://a:1', recent: ['http://a:1'] });
    serve(STANDALONE);
    renderUi(<Login />);
    await loaded();
    expect(picker()).toHaveValue('r:http://a:1');
    expect(screen.getByText(CLEAR)).toBeInTheDocument();
  });

  it('with nothing stored, focus starts on the user name', async () => {
    serve(STANDALONE);
    renderUi(<Login />);
    await loaded();
    await waitFor(() => expect(userField()).toHaveFocus());
  });

  it('the sign-out reason (expired) shown once', async () => {
    await signInAs('editor');
    act(() => signOut('expired'));
    serve(STANDALONE, () => json(401, {}));
    const user = userEvent.setup();
    const { unmount } = renderUi(<Login />);
    await loaded();
    const text = 'You were signed out: the server no longer accepts your sign-in.';
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getAllByText(text)).toHaveLength(1);
    // Trying again puts it away.
    await fill(user);
    await user.click(signInButton());
    await screen.findByRole('alert');
    expect(screen.queryByText(text)).toBeNull();
    unmount();
  });

  it('the sign-out reason (idle) shown with the minutes; a chosen sign-out says nothing', async () => {
    writePrefs({ ...readPrefs(), idleMinutes: 30 });
    await signInAs('editor');
    act(() => signOut('idle'));
    serve(STANDALONE);
    const first = renderUi(<Login />);
    await loaded();
    expect(screen.getByText('You were signed out after 30 minutes without activity.')).toBeInTheDocument();
    first.unmount();

    await signInAs('editor');
    act(() => signOut('user'));
    renderUi(<Login />);
    await loaded();
    expect(screen.queryByText(/You were signed out/)).toBeNull();
  });

  it('after Switch server, focus starts on the picker', async () => {
    writePrefs({ ...readPrefs(), lastUser: 'bob' });
    await signInAs('editor');
    act(() => signOut('switch'));
    serve(STANDALONE);
    renderUi(<Login />);
    await loaded();
    await waitFor(() => expect(picker()).toHaveFocus());
  });

  it('tab order picker → user → password → Sign in', async () => {
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    picker().focus();
    await user.tab();
    expect(userField()).toHaveFocus();
    await user.tab();
    expect(passwordField()).toHaveFocus();
    await user.tab();
    expect(signInButton()).toHaveFocus();
  });

  it('the button says Sign in and the page has one h1', async () => {
    serve(STANDALONE);
    renderUi(<Login />);
    await loaded();
    expect(signInButton()).toHaveAttribute('type', 'submit');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});

/** A config.json answer the test releases when it chooses. */
function slowConfig() {
  let release: (r: Response) => void = () => {};
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const { calls } = olderServer((url) => {
    if (url.endsWith('/config.json')) return pending;
    return json(200, ME);
  });
  return { calls, release: (r: Response) => act(async () => release(r)) };
}

/** The aria-describedby an element had at the moment it received focus. */
function describedAtFocus(el: HTMLElement): string[] {
  const seen: string[] = [];
  el.addEventListener('focus', () => seen.push(el.getAttribute('aria-describedby') ?? ''));
  return seen;
}

describe('Login: review round 1', () => {
  it('typing during a slow config.json load: focus stays where the user is', async () => {
    const config = slowConfig();
    const user = userEvent.setup();
    renderUi(<Login />);
    await user.click(userField());
    await user.keyboard('ali');
    await config.release(new Response('', { status: 404 }));
    expect(screen.getByRole('textbox', { name: 'Address' })).toBeInTheDocument();
    await user.keyboard('ce');
    expect(userField()).toHaveValue('alice');
    expect(userField()).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Address' })).toHaveValue('');
  });

  it('typing then leaving the form during a slow load: still no jump', async () => {
    writePrefs({ ...readPrefs(), lastUser: 'bob' });
    const config = slowConfig();
    const user = userEvent.setup();
    renderUi(<Login />);
    await user.click(userField());
    await user.keyboard('x');
    userField().blur();
    await config.release(json(200, STANDALONE));
    await loaded();
    expect(passwordField()).not.toHaveFocus();
  });

  it('Sign in while the list loads says so, and the notice goes once it has loaded', async () => {
    const config = slowConfig();
    const user = userEvent.setup();
    renderUi(<Login />);
    await user.click(signInButton());
    expect(screen.getByText(LIST_LOADING)).toHaveAttribute('role', 'status');
    expect(config.calls.filter((c) => c.url.includes('/api/v1/me'))).toHaveLength(0);
    await config.release(json(200, STANDALONE));
    await loaded();
    expect(screen.queryByText(LIST_LOADING)).toBeNull();
  });

  it('the user name error is an alert, and focus lands after it is described', async () => {
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    const seen = describedAtFocus(userField());
    await user.click(signInButton());
    const err = screen.getByText(USER_REQUIRED);
    expect(err).toHaveAttribute('role', 'alert');
    await waitFor(() => expect(userField()).toHaveFocus());
    expect(seen.at(-1)).toContain(err.id);
    expect(userField()).toHaveAccessibleDescription(USER_REQUIRED);
  });

  it('the password error is an alert, also when Enter is pressed in the empty password field', async () => {
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await user.type(userField(), 'alice');
    await user.click(passwordField());
    await user.keyboard('{Enter}');
    const err = screen.getByText(PASSWORD_REQUIRED);
    expect(err).toHaveAttribute('role', 'alert');
    expect(passwordField()).toHaveFocus();
    expect(passwordField().getAttribute('aria-describedby')).toContain(err.id);
  });

  it('the address error is an alert, and focus lands after it is described', async () => {
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await user.selectOptions(picker(), OTHER_LABEL);
    const address = screen.getByRole('textbox', { name: 'Address' });
    await user.type(address, 'nope');
    await fill(user);
    const seen = describedAtFocus(address);
    await user.click(signInButton());
    const err = screen.getByText('The address is not [http:// or https://]host:port.');
    expect(err).toHaveAttribute('role', 'alert');
    await waitFor(() => expect(address).toHaveFocus());
    expect(seen.at(-1)).toContain(err.id);
  });

  it('the cleartext warning describes the password field', async () => {
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    expect(passwordField()).toHaveAccessibleDescription(CLEAR);
    await user.selectOptions(picker(), 'Edge 2');
    expect(passwordField()).not.toHaveAttribute('aria-describedby');
  });

  it('tab order with a recent address picked: picker → Forget this address → user → password → Sign in', async () => {
    writePrefs({ ...readPrefs(), lastServerUrl: 'http://a:1', recent: ['http://a:1'] });
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    expect(picker()).toHaveValue('r:http://a:1');
    picker().focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Forget this address' })).toHaveFocus();
    await user.tab();
    expect(userField()).toHaveFocus();
    await user.tab();
    expect(passwordField()).toHaveFocus();
    await user.tab();
    expect(signInButton()).toHaveFocus();
  });
});

describe('Login helpers', () => {
  it('reasonText: expired, idle (with or without minutes), and nothing for user or switch', () => {
    expect(reasonText('expired', 0)).toBe('You were signed out: the server no longer accepts your sign-in.');
    expect(reasonText('elsewhere', 0)).toBe('You were signed out in another tab.');
    expect(reasonText('idle', 15)).toBe('You were signed out after 15 minutes without activity.');
    expect(reasonText('idle', 0)).toBe('You were signed out after a time without activity.');
    expect(reasonText('user', 15)).toBeNull();
    expect(reasonText('switch', 15)).toBeNull();
    expect(reasonText(null, 15)).toBeNull();
  });

  it('initialPick: last listed, last recent, first choice, first recent, Other', () => {
    const none = { mode: 'standalone' as const, choices: [], loading: false, notice: null };
    const lab = { name: 'Lab', url: 'http://l:1', sameOrigin: false, kind: 'listed' as const };
    const two = { ...none, choices: [lab, { ...lab, name: 'B', url: 'http://b:2' }] };
    expect(initialPick(two, [], 'http://b:2')).toBe('c:http://b:2');
    expect(initialPick(two, ['http://r:3'], 'http://r:3')).toBe('r:http://r:3');
    expect(initialPick(two, [], 'http://gone:4')).toBe('c:http://l:1');
    expect(initialPick(none, ['http://r:3'], undefined)).toBe('r:http://r:3');
    expect(initialPick(none, [], undefined)).toBe('other');
  });
});
