import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Link, Router, useLocation, useSearch, useSearchParams } from 'wouter';
import { signOut } from '../api/session';
import { json, mockFetch } from '../test/http';
import { signInAs } from '../test/render';
import { App } from './App';
import { navigateHash, splitHash, useHashRoute } from './hashLocation';

function Probe() {
  const [path] = useLocation();
  const search = useSearch();
  const [, setParams] = useSearchParams();
  return (
    <div>
      <p data-testid="path">{path}</p>
      <p data-testid="search">{search}</p>
      <Link href="/streams/cam1?x=1">go</Link>
      <button type="button" onClick={() => setParams({ stream: 'cam2' }, { replace: true })}>
        filter
      </button>
    </div>
  );
}

beforeEach(() => {
  history.replaceState(null, '', '/#/');
});

afterEach(() => {
  signOut('user');
});

describe('splitHash', () => {
  it('splits the path from the query, the leading # and / optional', () => {
    expect(splitHash('#/sessions?stream=cam1&output=hls')).toEqual(['/sessions', 'stream=cam1&output=hls']);
    expect(splitHash('#/dvr/cam1')).toEqual(['/dvr/cam1', '']);
    expect(splitHash('')).toEqual(['/', '']);
    expect(splitHash('sessions?')).toEqual(['/sessions', '']);
  });
});

describe('useHashRoute', () => {
  it('the location is the path; the hash query is the search', () => {
    history.replaceState(null, '', '/#/sessions?stream=cam1');
    render(
      <Router hook={useHashRoute}>
        <Probe />
      </Router>,
    );
    expect(screen.getByTestId('path')).toHaveTextContent('/sessions');
    expect(screen.getByTestId('search')).toHaveTextContent('stream=cam1');
  });

  it('a link and a search change keep the query inside the hash', () => {
    history.replaceState(null, '', '/#/sessions');
    render(
      <Router hook={useHashRoute}>
        <Probe />
      </Router>,
    );
    expect(screen.getByRole('link', { name: 'go' })).toHaveAttribute('href', '#/streams/cam1?x=1');
    act(() => screen.getByRole('button', { name: 'filter' }).click());
    expect(location.hash).toBe('#/sessions?stream=cam2');
    expect(location.search).toBe('');
    expect(screen.getByTestId('search')).toHaveTextContent('stream=cam2');
    act(() => screen.getByRole('link', { name: 'go' }).click());
    expect(location.hash).toBe('#/streams/cam1?x=1');
    expect(screen.getByTestId('path')).toHaveTextContent('/streams/cam1');
  });

  it('Back over a pushState entry reaches the hook through popstate', () => {
    history.replaceState(null, '', '/#/sessions');
    render(
      <Router hook={useHashRoute}>
        <Probe />
      </Router>,
    );
    act(() => {
      history.replaceState(null, '', '/#/streams?x=2');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByTestId('path')).toHaveTextContent('/streams');
    expect(screen.getByTestId('search')).toHaveTextContent('x=2');
  });

  it('navigateHash pushes unless replace', () => {
    const before = history.length;
    navigateHash('/streams');
    expect(history.length).toBe(before + 1);
    navigateHash('/sessions?direction=publish', { replace: true });
    expect(history.length).toBe(before + 1);
    expect(location.hash).toBe('#/sessions?direction=publish');
    // An emptied query drops its '?'.
    navigateHash('/new-stream?', { replace: true });
    expect(location.hash).toBe('#/new-stream');
  });

  it('the app opens a page whose hash carries a query', async () => {
    await signInAs('viewer');
    mockFetch(() => json(200, { sessions: [], total: 0 }));
    history.replaceState(null, '', '/#/sessions?direction=publish');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sessions' })).toBeInTheDocument();
    // Sessions sits in the Live group: the toggle is current, and the link once it is open.
    const live = screen.getByRole('button', { name: 'Live' });
    expect(live).toHaveAttribute('aria-current', 'true');
    await userEvent.setup().click(live);
    expect(screen.getByRole('link', { name: 'Sessions' })).toHaveAttribute('aria-current', 'page');
  });
});
