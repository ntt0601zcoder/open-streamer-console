import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../api/session';
import { renderUi, signInAs } from '../test/render';
import { App } from './App';
import { Nav } from './Nav';

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', '/#/');
});

const main = () => screen.getByRole('navigation', { name: 'Main' });

/** The labels of the main nav's top level: its links and its group toggles. */
const top = () =>
  within(main())
    .getAllByRole('listitem')
    .filter((li) => li.parentElement?.parentElement === main())
    .map((li) => (li.querySelector(':scope > a, :scope > .dropdown > button')?.textContent ?? '').trim());

/** Opens the group named label and returns the names of its links and buttons. */
async function open(user: ReturnType<typeof userEvent.setup>, label: string): Promise<string[]> {
  const toggle = within(main()).getByRole('button', { name: label });
  if (toggle.getAttribute('aria-expanded') !== 'true') await user.click(toggle);
  const panel = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
  if (panel === null) throw new Error(`no panel for ${label}`);
  return [...panel.querySelectorAll('a, button')].map((el) => (el.textContent ?? '').trim());
}

async function nav(role: 'viewer' | 'editor' | 'token', path = '/', onSettings = () => {}) {
  const s = await signInAs(role);
  return renderUi(<Nav role={s.role} onSettings={onSettings} onNavigate={() => {}} />, { path });
}

describe('Nav', () => {
  it('an editor sees Dashboard, Streams, Live, Library and Admin', async () => {
    const user = userEvent.setup();
    await nav('editor');
    expect(top()).toEqual(['Dashboard', 'Streams', 'Live', 'Library', 'Admin']);
    expect(await open(user, 'Live')).toEqual(['Sessions', 'Events', 'Metrics']);
    expect(await open(user, 'Library')).toEqual(['VOD', 'DVR', 'Assets']);
    expect(await open(user, 'Admin')).toEqual(['Config', 'Users', 'Tokens', 'Policies', 'Webhooks', 'Settings']);
  });

  it('Library lists VOD, DVR and Assets', async () => {
    const user = userEvent.setup();
    await nav('viewer', '/dvr/cam1');
    expect(within(main()).getByRole('button', { name: 'Library' })).toHaveAttribute('aria-current', 'true');
    expect(await open(user, 'Library')).toEqual(['VOD', 'DVR', 'Assets']);
    const dvr = screen.getByRole('link', { name: 'DVR' });
    expect(dvr).toHaveAttribute('href', '/dvr');
    expect(dvr).toHaveAttribute('aria-current', 'page');
  });

  it('a viewer sees no Config, Users or Tokens', async () => {
    const user = userEvent.setup();
    await nav('viewer');
    expect(top()).toEqual(['Dashboard', 'Streams', 'Live', 'Library', 'Admin']);
    expect(await open(user, 'Admin')).toEqual(['Policies', 'Webhooks', 'Settings']);
  });

  it('Admin lists Policies after Tokens, for a viewer too', async () => {
    const user = userEvent.setup();
    const { unmount } = await nav('editor', '/policies/geo-vn');
    const items = await open(user, 'Admin');
    expect(items[items.indexOf('Tokens') + 1]).toBe('Policies');
    // A policy's own page belongs to Policies.
    expect(within(main()).getByRole('button', { name: 'Admin' })).toHaveAttribute('aria-current', 'true');
    const link = screen.getByRole('link', { name: 'Policies' });
    expect(link).toHaveAttribute('href', '/policies');
    expect(link).toHaveAttribute('aria-current', 'page');
    unmount();
    signOut('user');

    // So does New policy, whose path no policy code can take.
    const fresh = await nav('editor', '/new-policy');
    await open(user, 'Admin');
    expect(screen.getByRole('link', { name: 'Policies' })).toHaveAttribute('aria-current', 'page');
    fresh.unmount();
    signOut('user');

    await nav('viewer', '/policies');
    expect(await open(user, 'Admin')).toContain('Policies');
  });

  it('a token user sees only Admin, with Tokens and Settings', async () => {
    const user = userEvent.setup();
    await nav('token', '/tokens');
    expect(top()).toEqual(['Admin']);
    expect(within(main()).getByRole('button', { name: 'Admin' })).toHaveAttribute('aria-current', 'true');
    expect(await open(user, 'Admin')).toEqual(['Tokens', 'Settings']);
    expect(screen.getByRole('link', { name: 'Tokens' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks the current section: a stream detail marks the Streams link; /sessions marks the Live toggle (aria-current="true") and the Sessions link (aria-current="page")', async () => {
    const user = userEvent.setup();
    const { unmount } = await nav('editor', '/streams/cam1');
    const streams = screen.getByRole('link', { name: 'Streams' });
    expect(streams).toHaveAttribute('aria-current', 'page');
    expect(streams.closest('.nav-item')).toHaveClass('active');
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
    expect(within(main()).getByRole('button', { name: 'Live' })).not.toHaveAttribute('aria-current');
    unmount();
    signOut('user');

    await nav('editor', '/sessions');
    expect(within(main()).getByRole('button', { name: 'Live' })).toHaveAttribute('aria-current', 'true');
    expect(within(main()).getByRole('button', { name: 'Admin' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Streams' })).not.toHaveAttribute('aria-current');
    await open(user, 'Live');
    expect(screen.getByRole('link', { name: 'Sessions' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Events' })).not.toHaveAttribute('aria-current');
  });

  it('/config marks Config; /config?tab=users marks Users and not Config', async () => {
    const user = userEvent.setup();
    const { unmount } = await nav('editor', '/config');
    await open(user, 'Admin');
    expect(screen.getByRole('link', { name: 'Config' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Users' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('href', '/config?tab=users');
    unmount();
    signOut('user');

    await nav('editor', '/config?tab=users');
    expect(within(main()).getByRole('button', { name: 'Admin' })).toHaveAttribute('aria-current', 'true');
    await open(user, 'Admin');
    expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Config' })).not.toHaveAttribute('aria-current');
  });

  it('Settings in Admin calls onSettings', async () => {
    const user = userEvent.setup();
    const onSettings = vi.fn();
    await nav('viewer', '/', onSettings);
    await open(user, 'Admin');
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onSettings).toHaveBeenCalledTimes(1);
    // The group closed first, focusing its toggle: the dialog's opener.
    const admin = within(main()).getByRole('button', { name: 'Admin' });
    expect(admin).toHaveAttribute('aria-expanded', 'false');
    expect(admin).toHaveFocus();
  });

  it('the Navigation toggler opens and closes the main nav, and a navigation closes it', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    history.replaceState(null, '', '/#/streams');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Streams' });
    const toggler = screen.getByRole('button', { name: 'Navigation' });
    const id = toggler.getAttribute('aria-controls') ?? '';
    const collapse = document.getElementById(id);
    expect(collapse).toHaveClass('collapse', 'navbar-collapse');
    expect(collapse).toContainElement(main());
    expect(collapse).not.toHaveClass('show');
    expect(toggler).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggler);
    expect(collapse).toHaveClass('show');
    expect(toggler).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggler);
    expect(collapse).not.toHaveClass('show');

    // A link to another page closes it.
    await user.click(toggler);
    await user.click(within(main()).getByRole('link', { name: 'Dashboard' }));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    expect(collapse).not.toHaveClass('show');
    expect(toggler).toHaveAttribute('aria-expanded', 'false');

    // So does a link to the page already shown.
    await user.click(toggler);
    expect(collapse).toHaveClass('show');
    await user.click(within(main()).getByRole('link', { name: 'Dashboard' }));
    expect(collapse).not.toHaveClass('show');
    expect(toggler).toHaveAttribute('aria-expanded', 'false');
  });

  it('the shell is full width: the top bar, the nav, the notices and the page use container-fluid', async () => {
    await signInAs('editor');
    history.replaceState(null, '', '/#/streams');
    const { container } = render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Streams' });
    expect(container.querySelector('.container-xl, .container')).toBeNull();
    const banner = screen.getByRole('banner');
    expect(banner.querySelector(':scope > .container-fluid')).not.toBeNull();
    expect(main().closest('.container-fluid')).not.toBeNull();
    expect(screen.getByRole('main').firstElementChild).toHaveClass('container-fluid');
  });

  it('no control is named Menu', async () => {
    await signInAs('editor');
    history.replaceState(null, '', '/#/streams');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Streams' });
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
  });
});
