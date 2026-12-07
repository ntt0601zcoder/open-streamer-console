import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { PER_TAB_FEED_WARNING } from '../api/feedHub';
import type { ServerChoice, Session } from '../api/session';
import { currentSession, signOut } from '../api/session';
import { renderUi, signInAs } from '../test/render';
import { Slate } from './Slate';
import { CONSOLE_VERSION } from './version';

const CLEAR = 'Not encrypted: your password crosses the network in clear.';

const THIS: ServerChoice = { name: null, url: location.origin, sameOrigin: true, kind: 'this' };
const LISTED: ServerChoice = { name: 'Lab', url: 'http://10.0.0.5:8081', sameOrigin: false, kind: 'listed' };
const TYPED: ServerChoice = { name: null, url: 'https://edge.example.net:8443', sameOrigin: false, kind: 'typed' };

afterEach(() => {
  signOut('user');
  document.title = '';
});

async function slate(role: 'viewer' | 'editor' | 'token', server: ServerChoice, page = 'Streams') {
  const s: Session = await signInAs(role, server);
  return renderUi(<Slate session={s} page={page} />);
}

function serverBlock(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-stripe]');
  if (el === null) throw new Error('no server block');
  return el;
}

describe('Slate', () => {
  it('"This server" shows location.host with the blue stripe', async () => {
    const { container } = await slate('editor', THIS);
    const block = serverBlock(container);
    expect(block).toHaveAttribute('data-stripe', 'signal');
    expect(within(block).getByText(location.host)).toBeInTheDocument();
    // The address alone: no second, muted line.
    expect(block.querySelector('.slate-address')).toBeNull();
  });

  it('a listed server shows its name and its address muted', async () => {
    const { container } = await slate('editor', LISTED);
    const block = serverBlock(container);
    expect(block).toHaveAttribute('data-stripe', 'ink');
    expect(within(block).getByText('Lab')).toHaveClass('slate-name');
    expect(within(block).getByText('10.0.0.5:8081')).toHaveClass('slate-address');
  });

  it('a typed address shows the address alone with the amber stripe', async () => {
    const { container } = await slate('editor', TYPED);
    const block = serverBlock(container);
    expect(block).toHaveAttribute('data-stripe', 'standby');
    expect(within(block).getByText('https://edge.example.net:8443')).toHaveClass('slate-name');
    expect(block.querySelector('.slate-address')).toBeNull();
  });

  it('user and role chip shown', async () => {
    await slate('editor', LISTED);
    const banner = screen.getByRole('banner');
    expect(within(banner).getByText('alice')).toBeInTheDocument();
    expect(within(banner).getByText('editor')).toHaveClass('role-chip');
  });

  it('viewer chip says viewer: read-only', async () => {
    await slate('viewer', LISTED);
    expect(screen.getByText('viewer: read-only')).toHaveClass('role-chip');
  });

  it('http server on a non-loopback host warns even from a loopback page', async () => {
    // jsdom's page is http://localhost:3000, a loopback page.
    expect(location.hostname).toBe('localhost');
    await slate('editor', LISTED);
    expect(screen.getByText(CLEAR)).toBeInTheDocument();
  });

  it('an https or loopback server does not warn', async () => {
    const { unmount } = await slate('editor', TYPED);
    expect(screen.queryByText(CLEAR)).toBeNull();
    unmount();
    await slate('editor', { name: 'Local', url: 'http://127.0.0.1:8080', sameOrigin: false, kind: 'listed' });
    expect(screen.queryByText(CLEAR)).toBeNull();
  });

  it('document.title is "<page> · <server>"', async () => {
    const { unmount } = await slate('editor', LISTED, 'Streams');
    expect(document.title).toBe('Streams · Lab');
    unmount();
    await slate('editor', THIS, 'Rundown');
    expect(document.title).toBe(`Rundown · ${location.host}`);
  });

  it('the menu shows the console and server versions', async () => {
    const user = userEvent.setup();
    await slate('editor', LISTED);
    const menu = screen.getByRole('button', { name: 'Menu' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    await user.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(`Console ${CONSOLE_VERSION}`)).toBeInTheDocument();
    expect(screen.getByText('Server 2.0.0')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveFocus();
  });

  it('Settings opens from the menu and focus returns to the menu button', async () => {
    const user = userEvent.setup();
    await slate('editor', LISTED);
    const menu = screen.getByRole('button', { name: 'Menu' });
    await user.click(menu);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    expect(dialog).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(menu).toHaveFocus();
  });

  it('Sign out goes to /login and ends the session', async () => {
    const user = userEvent.setup();
    const { history } = await slate('editor', LISTED);
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(currentSession()).toBeNull();
    expect(history.at(-1)).toBe('/login');
  });

  it('Switch server signs out first and goes to /login', async () => {
    const user = userEvent.setup();
    const { history } = await slate('editor', LISTED);
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    await user.click(screen.getByRole('button', { name: 'Switch server' }));
    expect(currentSession()).toBeNull();
    expect(history.at(-1)).toBe('/login');
  });

  it('a click outside closes the menu', async () => {
    const user = userEvent.setup();
    await slate('editor', LISTED);
    const menu = screen.getByRole('button', { name: 'Menu' });
    await user.click(menu);
    await user.click(screen.getByText('alice'));
    expect(menu).toHaveAttribute('aria-expanded', 'false');
  });

  it('tabbing past the last item closes the menu', async () => {
    const user = userEvent.setup();
    await slate('editor', LISTED);
    const menu = screen.getByRole('button', { name: 'Menu' });
    await user.click(menu);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveFocus();
    // Something focusable after the slate, as the rail is in the app.
    const after = document.createElement('button');
    after.textContent = 'after';
    document.body.append(after);
    await user.tab();
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    after.remove();
  });

  it('without shared Web Locks the menu says each tab opens its own feed (P-9)', async () => {
    // jsdom has no navigator.locks.
    const user = userEvent.setup();
    await slate('editor', LISTED);
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.getByText(PER_TAB_FEED_WARNING)).toBeInTheDocument();
  });

  it('feed states that need the operator are shown in the slate', async () => {
    const s = await signInAs('editor', LISTED);
    const { rerender } = renderUi(<Slate session={s} page="Streams" feed="paused-full" />);
    expect(screen.getByText('Live updates paused: too many open feeds')).toBeInTheDocument();
    // jsdom has no Web Locks: the per-tab feed is why the cap bites, so the slate says so (P-9).
    expect(screen.getByText(PER_TAB_FEED_WARNING)).toBeInTheDocument();
    rerender(<Slate session={s} page="Streams" feed="unavailable" />);
    expect(screen.queryByText(PER_TAB_FEED_WARNING)).toBeNull();
    rerender(<Slate session={s} page="Streams" feed="open" />);
    expect(screen.queryByText('Live updates paused: too many open feeds')).toBeNull();
  });
});
