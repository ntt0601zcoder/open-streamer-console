import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { lazy, Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signIn, signOut } from '../api/session';
import { json, loginDoc, mockFetch, SERVER } from '../test/http';
import { signInAs } from '../test/render';
import { App } from './App';
import { PageBoundary } from './PageBoundary';

/** The config editor's code fails. */
vi.mock('../features/config/Editor', () => ({
  default: () => {
    throw new TypeError('Failed to fetch dynamically imported module');
  },
}));

function Broken(): never {
  throw new TypeError('gone');
}

const TITLE = "This page didn't load";

beforeEach(() => {
  // React reports each caught error on the console.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  signOut('user');
  history.replaceState(null, '', '/#/');
});

describe('PageBoundary', () => {
  it('a page that fails says so and offers Reload, with the navigation still there', async () => {
    mockFetch(() => json(200, {}));
    await signInAs('editor');
    history.replaceState(null, '', '/#/config');
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(TITLE);
    expect(screen.getByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
    const reload = vi.fn();
    vi.stubGlobal('location', { ...location, reload });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('says whether a reload stays signed in', async () => {
    const page = (
      <PageBoundary at="/x">
        <Broken />
      </PageBoundary>
    );
    await signInAs('editor');
    const { unmount } = render(page);
    expect(screen.getByRole('alert')).toHaveTextContent('you sign in once more, then come back here.');
    unmount();
    signOut('user');
    mockFetch((url) => (url.endsWith('/login') ? json(200, loginDoc()) : new Response(null, { status: 204 })));
    await signIn(SERVER, 'alice', 'correct horse');
    render(page);
    expect(screen.getByRole('alert')).toHaveTextContent('you stay signed in and come back here.');
  });

  it('a page whose code is gone: another address gets its page, and coming back tries again', async () => {
    const Gone = lazy(() => Promise.reject(new TypeError('gone')));
    const page = (at: string) => (
      <PageBoundary at={at}>
        <Suspense fallback={null}>{at === '/gone' ? <Gone /> : <p>Here</p>}</Suspense>
      </PageBoundary>
    );
    const { rerender } = render(page('/gone'));
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
    rerender(page('/there'));
    expect(screen.getByText('Here')).toBeInTheDocument();
    expect(screen.queryByText(TITLE)).toBeNull();
    rerender(page('/gone'));
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
  });
});
