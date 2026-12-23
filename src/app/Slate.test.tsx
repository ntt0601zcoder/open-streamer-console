import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PER_TAB_FEED_WARNING } from '../api/feedHub';
import type { ServerChoice, Session } from '../api/session';
import { currentSession, signOut } from '../api/session';
import { renderUi, signInAs } from '../test/render';
import { App } from './App';
import { Slate, SlateNotices } from './Slate';
import { CONSOLE_VERSION } from './version';

const CLEAR = 'Not encrypted: your password and your session cross the network in clear.';

const THIS: ServerChoice = { name: null, url: location.origin, sameOrigin: true, kind: 'this' };
const LISTED: ServerChoice = { name: 'Lab', url: 'http://10.0.0.5:8081', sameOrigin: false, kind: 'listed' };
const TYPED: ServerChoice = { name: null, url: 'https://edge.example.net:8443', sameOrigin: false, kind: 'typed' };

afterEach(() => {
  signOut('user');
  document.title = '';
  history.replaceState(null, '', '/');
});

const noop = () => {};

async function slate(role: 'viewer' | 'editor' | 'token', server: ServerChoice, page = 'Streams', onSettings = noop) {
  const s: Session = await signInAs(role, server);
  return renderUi(
    <>
      <Slate session={s} page={page} navId="nav" navOpen={false} onNavToggle={noop} onSettings={onSettings} />
      <SlateNotices session={s} />
    </>,
  );
}

const userMenu = () => screen.getByRole('button', { name: /^User menu/ });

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
    await slate('editor', THIS, 'Dashboard');
    expect(document.title).toBe(`Dashboard · ${location.host}`);
  });

  it('the menu shows the console and server versions', async () => {
    const user = userEvent.setup();
    await slate('editor', LISTED);
    const menu = userMenu();
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    await user.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(`Console ${CONSOLE_VERSION}`)).toBeInTheDocument();
    expect(screen.getByText('Server 2.0.0')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveFocus();
  });

  it('the same major version: no mismatch mark', async () => {
    const user = userEvent.setup();
    await slate('editor', LISTED);
    expect(userMenu()).not.toHaveAccessibleName(/versions differ/);
    await user.click(userMenu());
    expect(screen.queryByText(/versions differ/)).toBeNull();
  });

  it('a server of another major version: a warning mark on the toggle and the menu says so', async () => {
    const user = userEvent.setup();
    const major = Number(CONSOLE_VERSION.split('.')[0]) + 1;
    const s = await signInAs('editor', LISTED, { version: `v${major}.1.0` });
    renderUi(<Slate session={s} page="Streams" navId="nav" navOpen={false} onNavToggle={noop} onSettings={noop} />);
    const menu = userMenu();
    expect(menu).toHaveAccessibleName(/, versions differ$/);
    expect(menu.querySelector('.slate-mismatch svg')).not.toBeNull();
    await user.click(menu);
    expect(screen.getByText(`Console ${CONSOLE_VERSION} / Server v${major}.1.0: versions differ`)).toHaveClass(
      'menu-mismatch',
    );
  });

  it('a version that is no x.y.z (a dev build) is never called a mismatch', async () => {
    const s = await signInAs('editor', LISTED, { version: 'dev' });
    renderUi(<Slate session={s} page="Streams" navId="nav" navOpen={false} onNavToggle={noop} onSettings={noop} />);
    expect(userMenu()).not.toHaveAccessibleName(/versions differ/);
  });

  it('the menu lists the media listeners by port and app, never an address', async () => {
    const user = userEvent.setup();
    const s = await signInAs('editor', LISTED, {
      endpoints: { http: 8080, https: 8443, rtmp: 1935, rtmp_app: 'live', srt: 9999, srt_app: 'live' },
    });
    renderUi(<Slate session={s} page="Streams" navId="nav" navOpen={false} onNavToggle={noop} onSettings={noop} />);
    await user.click(userMenu());
    const line = document.querySelector('.menu-listeners');
    expect(line).toHaveTextContent('Media listeners: HTTP 8080, HTTPS 8443, RTMP 1935/live, SRT 9999/live');
    // Each port/app is a machine literal, set in the mono face and never upper-cased.
    expect([...(line?.querySelectorAll('.mono') ?? [])].map((el) => el.textContent)).toEqual([
      '8080',
      '8443',
      '1935/live',
      '9999/live',
    ]);
  });

  it('with no media listener on, the menu says none', async () => {
    const user = userEvent.setup();
    const s = await signInAs('editor', LISTED, { endpoints: {} });
    renderUi(<Slate session={s} page="Streams" navId="nav" navOpen={false} onNavToggle={noop} onSettings={noop} />);
    await user.click(userMenu());
    expect(document.querySelector('.menu-listeners')).toHaveTextContent('Media listeners: none');
  });

  it('Settings opens from the menu and focus returns to the menu button', async () => {
    const user = userEvent.setup();
    const onSettings = vi.fn();
    await slate('editor', LISTED, 'Streams', onSettings);
    const menu = userMenu();
    await user.click(menu);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onSettings).toHaveBeenCalledTimes(1);
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    // The menu's toggle has focus before the dialog opens, so the dialog returns it there.
    expect(menu).toHaveFocus();
  });

  it('the user menu is named for the user and the role, and shows their initial', async () => {
    await slate('viewer', LISTED);
    const menu = userMenu();
    expect(menu).toHaveAccessibleName('User menu: alice, viewer: read-only');
    expect(menu.querySelector('.avatar')).toHaveAttribute('data-initial', 'A');
    expect(within(menu).getByText('alice')).toHaveClass('slate-username');
    expect(within(menu).getByText('alice')).toHaveAttribute('title', 'alice');
  });

  it('the server name carries its full text in a title', async () => {
    const { container } = await slate('editor', TYPED);
    expect(container.querySelector('.slate-name')).toHaveAttribute('title', 'https://edge.example.net:8443');
  });

  it('the toggler is named Navigation and controls the nav row', async () => {
    const user = userEvent.setup();
    const s = await signInAs('editor', LISTED);
    const onNavToggle = vi.fn();
    const { rerender } = renderUi(
      <Slate session={s} page="Streams" navId="main-nav" navOpen={false} onNavToggle={onNavToggle} onSettings={noop} />,
    );
    const toggler = screen.getByRole('button', { name: 'Navigation' });
    expect(toggler).toHaveClass('navbar-toggler');
    expect(toggler).toHaveAttribute('aria-controls', 'main-nav');
    expect(toggler).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggler);
    expect(onNavToggle).toHaveBeenCalledTimes(1);
    rerender(<Slate session={s} page="Streams" navId="main-nav" navOpen onNavToggle={onNavToggle} onSettings={noop} />);
    expect(toggler).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Open Streamer' })).toHaveAttribute('href', '/');
  });

  it('the top row is the one banner landmark', async () => {
    await signInAs('editor', LISTED);
    history.replaceState(null, '', '/#/streams');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Streams' });
    const banners = screen.getAllByRole('banner');
    expect(banners).toHaveLength(1);
    expect(banners[0]).toHaveClass('slate', 'navbar');
  });

  it('Sign out goes to /login and ends the session', async () => {
    const user = userEvent.setup();
    const { history } = await slate('editor', LISTED);
    await user.click(userMenu());
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(currentSession()).toBeNull();
    expect(history.at(-1)).toBe('/login');
  });

  it('Switch server signs out first and goes to /login', async () => {
    const user = userEvent.setup();
    const { history } = await slate('editor', LISTED);
    await user.click(userMenu());
    await user.click(screen.getByRole('button', { name: 'Switch server' }));
    expect(currentSession()).toBeNull();
    expect(history.at(-1)).toBe('/login');
  });

  it('a click outside closes the menu', async () => {
    const user = userEvent.setup();
    await slate('editor', LISTED);
    const menu = userMenu();
    await user.click(menu);
    await user.click(screen.getByText('Lab'));
    expect(menu).toHaveAttribute('aria-expanded', 'false');
  });

  it('tabbing past the last item closes the menu', async () => {
    const user = userEvent.setup();
    await slate('editor', LISTED);
    const menu = userMenu();
    await user.click(menu);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveFocus();
    // Something focusable after the top bar, as the nav is in the app.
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
    await user.click(userMenu());
    expect(screen.getByText(PER_TAB_FEED_WARNING)).toBeInTheDocument();
  });

  it('feed states that need the operator are shown under the top bar', async () => {
    const s = await signInAs('editor', LISTED);
    const { rerender } = renderUi(<SlateNotices session={s} feed="paused-full" />);
    expect(screen.getByText('Live updates paused: too many open feeds')).toBeInTheDocument();
    // jsdom has no Web Locks: the per-tab feed is why the cap bites, so the notice says so (P-9).
    expect(screen.getByText(PER_TAB_FEED_WARNING)).toBeInTheDocument();
    rerender(<SlateNotices session={s} feed="unavailable" />);
    expect(screen.queryByText(PER_TAB_FEED_WARNING)).toBeNull();
    rerender(<SlateNotices session={s} feed="open" />);
    expect(screen.queryByText('Live updates paused: too many open feeds')).toBeNull();
  });

  it('SlateNotices renders nothing when there is nothing to say', async () => {
    const s = await signInAs('editor', TYPED);
    const { container } = renderUi(<SlateNotices session={s} feed="open" />);
    expect(container.querySelector('.slate-notices')).toBeNull();
  });
});
