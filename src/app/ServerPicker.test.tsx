import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADDRESS_ERROR } from '../api/address';
import { signOut } from '../api/session';
import { PREFS_KEY, readPrefs, writePrefs } from '../lib/prefs';
import { Login } from '../pages/Login';
import { hangUntilAborted, json, ME, mockFetch } from '../test/http';
import { renderUi } from '../test/render';
import { addressMessage, OTHER_LABEL, optionLabel, recentOffered } from './ServerPicker';
import {
  CONFIG_TIMEOUT_MS,
  LIST_UNREADABLE,
  listNotServed,
  loadServers,
  MAX_LISTED,
  serversOf,
  thisServer,
  typedServer,
} from './useServers';

const EMBEDDED = { mode: 'embedded', version: '2.0.0' };
const STANDALONE = {
  mode: 'standalone',
  version: '2.0.0',
  servers: [
    { name: 'Lab', url: 'http://10.0.0.5:8081' },
    { name: 'Edge 2', url: 'https://edge2.example:8443' },
  ],
};

/** fetch answering config.json with config (a document, or a status) and /me with 200. */
function serve(config: object | number) {
  return mockFetch((url) => {
    if (url.endsWith('/config.json'))
      return typeof config === 'number' ? new Response('', { status: config }) : json(200, config);
    if (url.endsWith('/api/v1/me')) return json(200, ME);
    return new Response('', { status: 404 });
  });
}

const picker = () => screen.getByRole('combobox', { name: 'Server' });
const optionNames = () =>
  within(picker())
    .getAllByRole('option')
    .map((o) => o.textContent);

async function loaded() {
  await waitFor(() => expect(picker()).not.toBeDisabled());
  await waitFor(() => expect(within(picker()).queryByText('Loading the server list…')).toBeNull());
}

afterEach(() => {
  signOut('user');
  localStorage.clear();
});

describe('ServerPicker', () => {
  it('embedded: "This server (location.host)" first, then Other address…; no list even if config.json had one', async () => {
    serve({ ...EMBEDDED, servers: STANDALONE.servers });
    renderUi(<Login />);
    await loaded();
    expect(optionNames()).toEqual([`This server (${location.host})`, OTHER_LABEL]);
    expect(picker()).toHaveValue(`c:${location.origin}`);
  });

  it('standalone: the config.json names, then Other address…', async () => {
    serve(STANDALONE);
    renderUi(<Login />);
    await loaded();
    expect(optionNames()).toEqual(['Lab', 'Edge 2', OTHER_LABEL]);
    // The panel names the picked server and its address, like the slate.
    expect(screen.getByText('10.0.0.5:8081')).toHaveClass('login-target-address');
  });

  it('Other address… validates with parseAddress and shows its message', async () => {
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await user.selectOptions(picker(), OTHER_LABEL);
    const address = screen.getByRole('textbox', { name: 'Address' });
    await user.type(address, '10.0.0.9');
    await user.type(screen.getByLabelText('User name'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    const msg = addressMessage(ADDRESS_ERROR);
    expect(msg).toBe('The address is not [http:// or https://]host:port.');
    expect(screen.getByText(msg)).toBeInTheDocument();
    expect(address).toHaveAttribute('aria-invalid', 'true');
    expect(address).toHaveFocus();
    // Typing again clears it.
    await user.type(address, ':8081');
    expect(screen.queryByText(msg)).toBeNull();
  });

  it('an empty Other address is refused with the same rule', async () => {
    serve(404);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    expect(picker()).toHaveValue('other');
    await user.type(screen.getByLabelText('User name'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText(addressMessage(ADDRESS_ERROR))).toBeInTheDocument();
  });

  it('recent typed addresses offered, max 5, removable', async () => {
    writePrefs({
      ...readPrefs(),
      recent: ['http://a:1', 'http://b:2', 'https://c:3', 'http://d:4', 'http://e:5', 'http://f:6'],
    });
    serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    const group = within(picker()).getByRole('group', { name: 'Recently typed' });
    expect(
      within(group)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['a:1', 'b:2', 'https://c:3', 'd:4', 'e:5']);
    expect(screen.queryByRole('button', { name: 'Forget this address' })).toBeNull();
    await user.selectOptions(picker(), 'b:2');
    await user.click(screen.getByRole('button', { name: 'Forget this address' }));
    expect(within(picker()).queryByRole('option', { name: 'b:2' })).toBeNull();
    expect(readPrefs().recent).toEqual(['http://a:1', 'https://c:3', 'http://d:4', 'http://e:5']);
    expect(picker()).toHaveFocus();
    expect(picker()).toHaveValue('c:http://10.0.0.5:8081');
  });

  it('a typed address that signs in becomes the newest recent one', async () => {
    writePrefs({ ...readPrefs(), recent: ['http://a:1'] });
    serve(EMBEDDED);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    await user.selectOptions(picker(), OTHER_LABEL);
    await user.type(screen.getByRole('textbox', { name: 'Address' }), ' HTTPS://Edge.Example:08443 ');
    await user.type(screen.getByLabelText('User name'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(readPrefs().recent).toEqual(['https://edge.example:8443', 'http://a:1']));
    expect(readPrefs().lastServerUrl).toBe('https://edge.example:8443');
  });

  it(`standalone config.json 404 (an unlisted Host): the -hosts notice, and Other address… still offered`, async () => {
    serve(404);
    renderUi(<Login />);
    await loaded();
    const notice = `This console's server list isn't served for the host name ${location.hostname}. Start osconsole with -hosts ${location.hostname}, or open it by its IP address.`;
    expect(listNotServed(location.hostname)).toBe(notice);
    expect(screen.getByText(notice)).toBeInTheDocument();
    expect(picker()).toHaveAccessibleDescription(notice);
    expect(optionNames()).toEqual([OTHER_LABEL]);
    expect(screen.getByRole('textbox', { name: 'Address' })).toHaveFocus();
  });
});

describe('planted recent entries (review round 1)', () => {
  it('userinfo, javascript: and ?token= are never offered, shown or fetched', async () => {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        lastServerUrl: 'http://alice:secret@h:1',
        recent: ['http://alice:secret@h:1', 'javascript:alert(1)', 'http://h:1/?token=abc', 'http://ok:1'],
      }),
    );
    const { calls } = serve(STANDALONE);
    const user = userEvent.setup();
    renderUi(<Login />);
    await loaded();
    expect(optionNames()).toEqual(['Lab', 'Edge 2', 'ok:1', OTHER_LABEL]);
    for (const bad of ['secret', 'javascript', 'token']) expect(document.body.innerHTML).not.toContain(bad);
    await user.selectOptions(picker(), 'ok:1');
    await user.type(screen.getByLabelText('User name'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(calls.some((c) => c.url === 'http://ok:1/api/v1/me')).toBe(true));
    for (const c of calls) expect(c.url).not.toMatch(/secret|javascript|token/);
  });
});

describe('loadServers', () => {
  it('reads config.json next to the page, no-cache, same-origin, with a timeout', async () => {
    const { calls } = serve(EMBEDDED);
    const s = await loadServers();
    expect(s).toEqual({ mode: 'embedded', choices: [thisServer()], loading: false, notice: null });
    expect(calls[0]?.url).toBe(new URL('config.json', document.baseURI).href);
    expect(calls[0]?.init.cache).toBe('no-cache');
    expect(calls[0]?.init.credentials).toBe('same-origin');
    expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
    expect(CONFIG_TIMEOUT_MS).toBe(10_000);
  });

  it('a network error, a 500, a body that is not JSON, or an unknown mode: no list and a notice', async () => {
    const unreadable = { mode: 'standalone', choices: [], loading: false, notice: LIST_UNREADABLE };
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await loadServers()).toEqual(unreadable);
    mockFetch(() => new Response('', { status: 500 }));
    expect(await loadServers()).toEqual(unreadable);
    mockFetch(() => new Response('<!doctype html>', { status: 200 }));
    expect(await loadServers()).toEqual(unreadable);
    mockFetch(() => json(200, { mode: 'other' }));
    expect(await loadServers()).toEqual(unreadable);
  });

  it('a config.json that never answers gives up at the timeout: no list and the notice', async () => {
    const timer = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal);
    mockFetch((_url, init) => hangUntilAborted(init));
    renderUi(<Login />);
    expect(within(picker()).getByText('Loading the server list…')).toBeInTheDocument();
    expect(timeout).toHaveBeenCalledWith(CONFIG_TIMEOUT_MS);
    act(() => timer.abort(new DOMException('timed out', 'TimeoutError')));
    expect(await screen.findByText(LIST_UNREADABLE)).toBeInTheDocument();
    expect(optionNames()).toEqual([OTHER_LABEL]);
  });

  it('a caller abort is passed to the request', async () => {
    const ac = new AbortController();
    let seen: AbortSignal | undefined;
    mockFetch((_url, init) => {
      seen = init.signal ?? undefined;
      return json(200, EMBEDDED);
    });
    await loadServers(ac.signal);
    ac.abort();
    expect(seen?.aborted).toBe(true);
  });
});

describe('serversOf', () => {
  it('drops entries that break R-CN6: bad name, bad or non-canonical address, repeated name', () => {
    const s = serversOf({
      mode: 'standalone',
      servers: [
        { name: 'ok', url: 'http://10.0.0.5:8081' },
        { name: '', url: 'http://10.0.0.6:1' },
        { name: 'x'.repeat(41), url: 'http://10.0.0.6:1' },
        { name: 'bad/name', url: 'http://10.0.0.6:1' },
        { name: 'nourl' },
        { name: 'noscheme', url: '10.0.0.6:1' },
        { name: 'path', url: 'http://10.0.0.6:1/x' },
        { name: 'OK', url: 'http://10.0.0.7:1' },
        'junk',
        null,
      ],
    });
    expect(s?.choices.map((c) => c.name)).toEqual(['ok']);
    expect(s?.choices[0]).toEqual({ name: 'ok', url: 'http://10.0.0.5:8081', sameOrigin: false, kind: 'listed' });
  });

  it('drops an entry whose address repeats an earlier one, so every option can be picked', () => {
    const s = serversOf({
      mode: 'standalone',
      servers: [
        { name: 'A', url: 'http://10.0.0.5:8081' },
        { name: 'B', url: 'http://10.0.0.5:8081' },
        { name: 'C', url: 'https://10.0.0.5:8081' },
      ],
    });
    expect(s?.choices.map((c) => c.name)).toEqual(['A', 'C']);
  });

  it(`keeps at most ${MAX_LISTED} entries, and no list when servers is missing`, () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ name: `s${i}`, url: `http://10.0.0.1:${i + 1}` }));
    expect(serversOf({ mode: 'standalone', servers: many })?.choices).toHaveLength(MAX_LISTED);
    expect(serversOf({ mode: 'standalone' })?.choices).toEqual([]);
    expect(serversOf(null)).toBeNull();
    expect(serversOf('x')).toBeNull();
  });

  it('marks a listed server on this origin as same-origin', () => {
    const s = serversOf({ mode: 'standalone', servers: [{ name: 'me', url: location.origin }] });
    // location.origin has an explicit port in the test page, so it is a canonical address.
    expect(s?.choices[0]?.sameOrigin).toBe(true);
    expect(typedServer('http://10.0.0.5:1').sameOrigin).toBe(false);
  });
});

describe('picker helpers', () => {
  it('labels: "This server (host)", the name, or the address without http://', () => {
    expect(optionLabel(thisServer())).toBe(`This server (${location.host})`);
    expect(optionLabel({ name: 'Lab', url: 'http://10.0.0.5:8081', sameOrigin: false, kind: 'listed' })).toBe('Lab');
    expect(optionLabel(typedServer('https://h:1'))).toBe('https://h:1');
    expect(optionLabel(typedServer('http://h:1'))).toBe('h:1');
  });

  it('a recent address that is also listed is offered once, as the listed server', () => {
    const s = serversOf(STANDALONE);
    if (s === null) throw new Error('no servers');
    expect(recentOffered(s, ['http://10.0.0.5:8081', 'http://a:1'])).toEqual(['http://a:1']);
  });
});
