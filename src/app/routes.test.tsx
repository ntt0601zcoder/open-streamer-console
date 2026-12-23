import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useLayoutEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useSession } from '../api/queries';
import { signIn, signOut } from '../api/session';
import { json, ME, mockFetch, olderServer, SERVER } from '../test/http';
import { signInAs } from '../test/render';
import { App } from './App';
import { clearKeptRoute, peekKeptRoute } from './kept';
import { peekRescue, useLeaveGuard } from './leaveGuard';
import { allowed, landingFor, matchPath, ROUTES } from './routes';

function Editing() {
  useLeaveGuard({ key: 'draft', dirty: true, ask: () => ({ title: 't', body: 'b' }), rescue: () => 'mine' });
  return null;
}

/** A dirty editor until the session ends, as a page's is: the shell unmounts it then. */
function Draft() {
  const s = useSession();
  const ended = useRef(false);
  if (s === null) ended.current = true;
  return s !== null && !ended.current ? <Editing /> : null;
}

/** One concrete path per route of the table, plus an unknown one. */
const SAMPLES: Record<string, string> = {
  '/': '/',
  '/streams': '/streams',
  '/streams/:name': '/streams/cam1',
  '/streams/:name/edit': '/streams/cam1/edit',
  '/new-stream': '/new-stream',
  '/sessions': '/sessions',
  '/dvr': '/dvr',
  '/dvr/:name': '/dvr/cam1',
  '/tokens': '/tokens',
  '/policies': '/policies',
  '/policies/:code': '/policies/geo-vn',
  '/policies/:code/edit': '/policies/geo-vn/edit',
  '/new-policy': '/new-policy',
  '/assets': '/assets',
  '/vod/:mount?/*?': '/vod/media/shows/a.mp4',
  '/config': '/config',
  '/events': '/events',
  '/webhooks': '/webhooks',
  '/metrics': '/metrics',
};

function go(path: string) {
  history.replaceState(null, '', `/#${path}`);
}

const hashPath = () => location.hash.replace(/^#/, '');

beforeEach(() => {
  go('/');
});

afterEach(() => {
  signOut('user');
  clearKeptRoute();
  go('/');
});

/**
 * What a link or a typed address does right after a load: the redirect to
 * /login has run, but React subscribes to the hash only after it, and
 * never sees the hash change.
 */
function GoesBack() {
  useLayoutEffect(() => {
    location.hash = '#/streams/cam1';
  }, []);
  return null;
}

describe('route table', () => {
  it('is exactly the brief’s table', () => {
    expect(ROUTES.map((r) => [r.path, r.roles.join(',')])).toEqual([
      ['/', 'viewer,editor'],
      ['/streams', 'viewer,editor'],
      ['/streams/:name', 'viewer,editor'],
      ['/streams/:name/edit', 'editor'],
      ['/new-stream', 'editor'],
      ['/sessions', 'viewer,editor'],
      ['/dvr', 'viewer,editor'],
      ['/dvr/:name', 'viewer,editor'],
      ['/tokens', 'editor,token'],
      ['/policies', 'viewer,editor'],
      ['/policies/:code', 'viewer,editor'],
      ['/policies/:code/edit', 'editor'],
      ['/new-policy', 'editor'],
      ['/assets', 'viewer,editor'],
      ['/vod/:mount?/*?', 'viewer,editor'],
      ['/config', 'editor'],
      ['/events', 'viewer,editor'],
      ['/webhooks', 'viewer,editor'],
      ['/metrics', 'viewer,editor'],
    ]);
    expect(Object.keys(SAMPLES)).toEqual(ROUTES.map((r) => r.path));
  });

  it('landing pages: / for viewers and editors, /tokens for token users', () => {
    expect(landingFor('viewer')).toBe('/');
    expect(landingFor('editor')).toBe('/');
    expect(landingFor('token')).toBe('/tokens');
  });

  it('allowed matches the table, the VOD pattern included', () => {
    expect(allowed('/vod', 'viewer')).toBe(true);
    expect(allowed('/vod/media', 'viewer')).toBe(true);
    expect(allowed('/vod/media/a/b.mp4', 'viewer')).toBe(true);
    expect(allowed('/config', 'viewer')).toBe(false);
    expect(allowed('/nope', 'editor')).toBe(false);
    // A hash query is ignored: the path decides.
    expect(allowed('/sessions?stream=cam1', 'viewer')).toBe(true);
    expect(allowed('/config?tab=users', 'viewer')).toBe(false);
    expect(allowed('/tokens', 'token')).toBe(true);
  });

  it('/streams/edit still opens the stream named edit', () => {
    expect(matchPath('/streams/edit')).toMatchObject({ route: { path: '/streams/:name' }, params: { name: 'edit' } });
    expect(matchPath('/streams/edit/edit')).toMatchObject({
      route: { path: '/streams/:name/edit' },
      params: { name: 'edit' },
    });
    expect(ROUTES.find((r) => r.path === '/streams/:name/edit')?.title({ name: 'cam1' })).toBe('Edit cam1');
  });
});

describe('role routing', () => {
  it('token role redirected to /tokens from every other route', async () => {
    await signInAs('token');
    for (const path of [...Object.values(SAMPLES), '/login', '/nope']) {
      go(path);
      const { unmount } = render(<App />);
      await waitFor(() => expect(hashPath()).toBe('/tokens'));
      expect(await screen.findByRole('heading', { level: 1, name: 'Tokens' })).toBeInTheDocument();
      unmount();
    }
    // Its own timeout: it mounts the whole app once per route, slow under the parallel suite's load.
  }, 20_000);

  it('/dvr opens the DVR list for viewers and editors; a token user goes to /tokens', async () => {
    expect(matchPath('/dvr')).toMatchObject({ route: { path: '/dvr' } });
    expect(matchPath('/dvr/cam1')).toMatchObject({ route: { path: '/dvr/:name' }, params: { name: 'cam1' } });
    expect(ROUTES.find((r) => r.path === '/dvr')?.title({})).toBe('DVR');
    for (const role of ['viewer', 'editor'] as const) {
      await signInAs(role);
      go('/dvr');
      const { unmount } = render(<App />);
      expect(await screen.findByRole('heading', { level: 1, name: 'DVR' })).toBeInTheDocument();
      expect(hashPath()).toBe('/dvr');
      unmount();
      signOut('user');
    }
    await signInAs('token');
    go('/dvr');
    render(<App />);
    await waitFor(() => expect(hashPath()).toBe('/tokens'));
  });

  it('/policies and /policies/:code open for viewers and editors; a token user goes to /tokens', async () => {
    expect(matchPath('/policies/geo-vn')).toMatchObject({
      route: { path: '/policies/:code' },
      params: { code: 'geo-vn' },
    });
    const title = (path: string) => ROUTES.find((r) => r.path === path)?.title({ code: 'geo-vn' });
    expect(title('/policies')).toBe('Playback policies');
    expect(title('/policies/:code')).toBe('geo-vn');
    const pages = [
      ['/policies', 'Playback policies'],
      ['/policies/geo-vn', 'geo-vn'],
    ] as const;
    for (const [path, name] of pages) {
      expect(allowed(path, 'token')).toBe(false);
      for (const role of ['viewer', 'editor'] as const) {
        await signInAs(role);
        go(path);
        const { unmount } = render(<App />);
        expect(await screen.findByRole('heading', { level: 1, name })).toBeInTheDocument();
        expect(hashPath()).toBe(path);
        unmount();
        signOut('user');
      }
      await signInAs('token');
      go(path);
      const { unmount } = render(<App />);
      await waitFor(() => expect(hashPath()).toBe('/tokens'));
      unmount();
      signOut('user');
    }
  });

  it('a stream or a policy named new has its own pages, for a viewer too', () => {
    for (const [path, route, params] of [
      ['/streams/new', '/streams/:name', { name: 'new' }],
      ['/policies/new', '/policies/:code', { code: 'new' }],
    ] as const) {
      expect(matchPath(path)?.route.path, path).toBe(route);
      expect(matchPath(path)?.params, path).toEqual(params);
      expect(allowed(path, 'viewer'), path).toBe(true);
      expect(matchPath(`${path}/edit`)?.params, path).toEqual(params);
    }
  });

  it('the policy editor is for editors only; a viewer goes to /', async () => {
    const pages = [
      ['/new-policy', 'New policy'],
      ['/policies/geo-vn/edit', 'Edit geo-vn'],
    ] as const;
    expect(matchPath('/policies/geo-vn/edit')?.params).toEqual({ code: 'geo-vn' });
    for (const [path, name] of pages) {
      expect(matchPath(path)?.route.title({ code: 'geo-vn' })).toBe(name);
      await signInAs('viewer');
      go(path);
      const { unmount } = render(<App />);
      await waitFor(() => expect(hashPath()).toBe('/'));
      unmount();
      signOut('user');
      await signInAs('editor');
      go(path);
      const editor = render(<App />);
      expect(await screen.findByRole('heading', { level: 1, name })).toBeInTheDocument();
      expect(hashPath()).toBe(path);
      editor.unmount();
      signOut('user');
    }
  });

  it('a viewer on /config goes to /', async () => {
    await signInAs('viewer');
    go('/config');
    render(<App />);
    await waitFor(() => expect(hashPath()).toBe('/'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
  });

  it('/streams/:name/edit is for editors only; a viewer goes to /', async () => {
    expect(allowed('/streams/cam1/edit', 'viewer')).toBe(false);
    expect(allowed('/streams/cam1/edit', 'editor')).toBe(true);
    await signInAs('viewer');
    go('/streams/cam1/edit');
    render(<App />);
    await waitFor(() => expect(hashPath()).toBe('/'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
  });

  it('a viewer on /new-stream and /tokens goes to /', async () => {
    await signInAs('viewer');
    for (const path of ['/new-stream', '/tokens']) {
      go(path);
      const { unmount } = render(<App />);
      await waitFor(() => expect(hashPath()).toBe('/'));
      unmount();
    }
  });

  it('an editor reaches every route', async () => {
    await signInAs('editor');
    for (const path of Object.values(SAMPLES)) {
      go(path);
      const { unmount } = render(<App />);
      await screen.findByRole('heading', { level: 1 });
      expect(hashPath()).toBe(path);
      unmount();
    }
  });

  it('signed out → /login keeping the route', async () => {
    go('/streams/cam1');
    render(<App />);
    await waitFor(() => expect(hashPath()).toBe('/login'));
    expect(peekKeptRoute()).toBe('/streams/cam1');
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    // Signing in returns to the kept route.
    await act(async () => {
      await signInAs('editor');
    });
    await waitFor(() => expect(hashPath()).toBe('/streams/cam1'));
    expect(peekKeptRoute()).toBeNull();
  });

  it('signed out → /login even when the address changes back as the page starts', async () => {
    go('/streams/cam1');
    render(
      <>
        <App />
        <GoesBack />
      </>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(hashPath()).toBe('/login');
    expect(peekKeptRoute()).toBe('/streams/cam1');
  });

  it('a draft rescued at expiry survives landing on its page, and is dropped landing elsewhere (m9)', async () => {
    // Landing back on the draft's page: kept for its editor.
    await signInAs('editor');
    go('/streams/cam1');
    const first = render(
      <>
        <App />
        <Draft />
      </>,
    );
    await screen.findByRole('heading', { level: 1 });
    act(() => signOut('expired'));
    await waitFor(() => expect(hashPath()).toBe('/login'));
    await act(async () => {
      await signInAs('editor');
    });
    await waitFor(() => expect(hashPath()).toBe('/streams/cam1'));
    expect(peekRescue('draft')).toBe('mine');
    first.unmount();
    signOut('user');

    // Landing elsewhere (here the kept route is gone): dropped.
    await signInAs('editor');
    go('/streams/cam1');
    render(
      <>
        <App />
        <Draft />
      </>,
    );
    await screen.findByRole('heading', { level: 1 });
    act(() => signOut('expired'));
    await waitFor(() => expect(hashPath()).toBe('/login'));
    clearKeptRoute();
    await act(async () => {
      await signInAs('editor');
    });
    await waitFor(() => expect(hashPath()).toBe('/'));
    await waitFor(() => expect(peekRescue('draft')).toBeUndefined());
  });

  it('under StrictMode, signing in still returns to the kept route', async () => {
    go('/streams/cam1');
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    await waitFor(() => expect(hashPath()).toBe('/login'));
    await act(async () => {
      await signInAs('editor');
    });
    await screen.findByRole('heading', { level: 1, name: 'cam1' });
    expect(hashPath()).toBe('/streams/cam1');
  });

  it('a kept route the new role may not open falls back to its landing page', async () => {
    go('/config');
    render(<App />);
    await waitFor(() => expect(hashPath()).toBe('/login'));
    await act(async () => {
      await signInAs('viewer');
    });
    await waitFor(() => expect(hashPath()).toBe('/'));
  });

  it('a deep link keeps its hash query through sign-in, and the filter applies', async () => {
    const { calls } = olderServer((url) =>
      url.endsWith('/api/v1/me') ? json(200, ME) : json(200, { sessions: [], total: 0 }),
    );
    go('/sessions?stream=cam1');
    render(<App />);
    await waitFor(() => expect(hashPath()).toBe('/login'));
    expect(peekKeptRoute()).toBe('/sessions?stream=cam1');
    await act(async () => {
      await signIn(SERVER, 'alice', 'correct horse');
    });
    await waitFor(() => expect(hashPath()).toBe('/sessions?stream=cam1'));
    expect(location.search).toBe('');
    expect(await screen.findByRole('textbox', { name: 'Stream' })).toHaveValue('cam1');
    await waitFor(() =>
      expect(calls.some((c) => c.url.endsWith('/api/v1/sessions?stream=cam1&limit=1000'))).toBe(true),
    );
  });

  it('an editor deep link to /new-stream?input= keeps the input through sign-in', async () => {
    go('/new-stream?input=media://shows/a.mp4');
    render(<App />);
    await waitFor(() => expect(hashPath()).toBe('/login'));
    await act(async () => {
      await signInAs('editor');
    });
    await screen.findByRole('heading', { level: 1, name: 'New stream' });
    // The page reads the input once, prefills it, and takes the query out of the address.
    // The heading can come before the form's controls: wait for the field itself.
    expect(await screen.findByRole('textbox', { name: 'Input 1 URL' })).toHaveValue('media://shows/a.mp4');
    await waitFor(() => expect(hashPath()).toBe('/new-stream'));
  });

  it('a kept route with a query that the role may not open still falls back to its landing page', async () => {
    go('/config?tab=users');
    render(<App />);
    await waitFor(() => expect(hashPath()).toBe('/login'));
    expect(peekKeptRoute()).toBe('/config?tab=users');
    await act(async () => {
      await signInAs('viewer');
    });
    await waitFor(() => expect(hashPath()).toBe('/'));
  });

  it('a 401 mid-session keeps the hash query too', async () => {
    await signInAs('editor');
    mockFetch(() => json(200, { sessions: [], total: 0 }));
    go('/sessions?direction=publish');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Sessions' });
    act(() => signOut('expired'));
    await waitFor(() => expect(hashPath()).toBe('/login'));
    expect(peekKeptRoute()).toBe('/sessions?direction=publish');
  });

  it('a 401 mid-session goes to /login and keeps the route', async () => {
    await signInAs('editor');
    go('/sessions');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Sessions' });
    act(() => signOut('expired'));
    await waitFor(() => expect(hashPath()).toBe('/login'));
    expect(peekKeptRoute()).toBe('/sessions');
  });

  it('a route kept on one server is not reopened on another', async () => {
    await signInAs('editor');
    go('/sessions');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Sessions' });
    act(() => signOut('expired'));
    await waitFor(() => expect(hashPath()).toBe('/login'));
    await act(async () => {
      await signInAs('editor', { name: 'Other', url: 'http://10.0.0.6:8081', sameOrigin: false, kind: 'listed' });
    });
    await waitFor(() => expect(hashPath()).toBe('/'));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    // The shell, once mounted, drops the route.
    expect(peekKeptRoute()).toBeNull();
  });

  it('an unknown address shows 404 with "No page here" and Go to the dashboard', async () => {
    await signInAs('editor');
    go('/nope');
    render(<App />);
    const h1 = await screen.findByRole('heading', { level: 1, name: 'No page here' });
    // Tabler's empty state: the 404 in its header, the title, the sentence, then the action.
    const empty = h1.closest('.empty');
    expect(empty).not.toBeNull();
    expect(empty?.querySelector('.empty-header')).toHaveTextContent('404');
    expect(empty?.querySelector('p.empty-subtitle')).toHaveTextContent(
      "This address doesn't match a page of the console.",
    );
    const link = screen.getByRole('link', { name: 'Go to the dashboard' });
    expect(link).toHaveAttribute('href', '#/');
    expect(link).toHaveClass('btn', 'btn-primary');
    expect(link.closest('.empty-action')).not.toBeNull();
    expect(document.title).toMatch(/^No page here · /);
  });

  it('the shell has one banner, a main nav, a main region and a skip link', async () => {
    await signInAs('editor');
    go('/streams');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Streams' });
    expect(screen.getAllByRole('banner')).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('id', 'content');
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#content');
    expect(document.title).toBe('Streams · Lab');
    expect(document.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
  });

  it('the skip link moves focus to main without changing the route; a navigation focuses main', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    go('/streams');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Streams' });
    await user.click(screen.getByRole('link', { name: 'Skip to content' }));
    expect(screen.getByRole('main')).toHaveFocus();
    expect(hashPath()).toBe('/streams');
    await user.click(screen.getByRole('button', { name: 'Live' }));
    await user.click(screen.getByRole('link', { name: 'Events' }));
    await screen.findByRole('heading', { level: 1, name: 'Events' });
    expect(screen.getByRole('main')).toHaveFocus();
    expect(document.title).toBe('Events · Lab');
  });

  it('the skip link is visually-hidden-focusable', async () => {
    await signInAs('editor');
    go('/streams');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Streams' });
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveClass('skip-link', 'visually-hidden-focusable');
  });

  it('Admin → Settings opens the Settings dialog', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    go('/streams');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Streams' });
    await user.click(screen.getByRole('button', { name: 'Admin' }));
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    expect(hashPath()).toBe('/streams');
  });

  it('closing Settings opened from Admin returns focus to the Admin toggle', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    go('/streams');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Streams' });
    await user.click(screen.getByRole('button', { name: 'Admin' }));
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await screen.findByRole('dialog', { name: 'Settings' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Admin' }));
  });

  it('Settings from the user menu returns focus to the user menu', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    go('/streams');
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Streams' });
    await user.click(screen.getByRole('button', { name: /^User menu/ }));
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await screen.findByRole('dialog', { name: 'Settings' });
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^User menu/ }));
  });
});
