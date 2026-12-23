import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Link, Router, useLocation } from 'wouter';
import { currentSession, type Session, signOut } from '../api/session';
import { signInAs } from '../test/render';
import { ToastProvider } from '../ui/Toasts';
import { navigateHash, navigateNow, useHashRoute } from './hashLocation';
import { peekSignOutReason } from './kept';
import { LeaveGuardHost, peekRescue, RESCUE_TTL_MS, requestLeave, settleRescues, useLeaveGuard } from './leaveGuard';
import { Slate } from './Slate';

const ASK = { title: 'Leave without saving?', body: 'Your edits to cam1 are not saved.' };

function Editor({ dirty }: { dirty: boolean }) {
  useLeaveGuard({ key: 'test', dirty, ask: () => ASK, rescue: () => ({ draft: 'mine' }) });
  return <p>Editing</p>;
}

let dirty = true;

/** The app's pieces on the real hash router: the top bar, an editor on /edit, a link, the guard's host. */
function Harness({ session }: { session: Session }) {
  const [loc] = useLocation();
  const [isDirty, setDirty] = useState(dirty);
  return (
    <>
      <Slate session={session} page="Edit" navId="nav" navOpen={false} onNavToggle={() => {}} onSettings={() => {}} />
      <output data-testid="loc">{loc}</output>
      {loc === '/edit' && <Editor dirty={isDirty} />}
      <button type="button" onClick={() => setDirty(false)}>
        Save
      </button>
      <Link href="/streams">Streams</Link>
      <a href="/dvr/cam1/clip.ts" download>
        Download the clip
      </a>
      <LeaveGuardHost />
    </>
  );
}

function mount(session: Session) {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <Router hook={useHashRoute}>
          <Harness session={session} />
        </Router>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const where = () => screen.getByTestId('loc').textContent;
const ask = () => screen.findByRole('dialog', { name: ASK.title });

let session: Session;
beforeEach(async () => {
  dirty = true;
  session = await signInAs('editor');
  navigateNow('/streams');
  navigateNow('/edit');
});

afterEach(() => {
  signOut('user');
  navigateNow('/', { replace: true });
});

describe('the leave guard', () => {
  it('a link asks; Stay stays, Leave goes', async () => {
    const user = userEvent.setup();
    mount(session);
    await user.click(screen.getByRole('link', { name: 'Streams' }));
    const d = await ask();
    expect(d).toHaveTextContent(ASK.body);
    await user.click(within(d).getByRole('button', { name: 'Stay' }));
    expect(where()).toBe('/edit');
    expect(screen.getByText('Editing')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Streams' }));
    await user.click(within(await ask()).getByRole('button', { name: 'Leave and lose my edits' }));
    expect(where()).toBe('/streams');
    expect(location.hash).toBe('#/streams');
  });

  it('Back and Forward ask, with the URL put back until the user leaves', async () => {
    const user = userEvent.setup();
    mount(session);
    // The browser's Back: the URL changes first, then popstate (and hashchange) fire.
    act(() => {
      history.pushState(null, '', '#/streams');
      dispatchEvent(new PopStateEvent('popstate'));
      dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const d = await ask();
    // The router never moved, and the address is the editor's again.
    expect(where()).toBe('/edit');
    expect(location.hash).toBe('#/edit');
    await user.click(within(d).getByRole('button', { name: 'Stay' }));
    expect(where()).toBe('/edit');
    // Forward (to a page with a query), then Leave: the router goes there.
    act(() => {
      history.pushState(null, '', '#/sessions?stream=cam1');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await user.click(within(await ask()).getByRole('button', { name: 'Leave and lose my edits' }));
    expect(where()).toBe('/sessions');
    expect(location.hash).toBe('#/sessions?stream=cam1');
  });

  it('history.back() is held too', async () => {
    mount(session);
    act(() => history.back());
    expect(await ask()).toBeInTheDocument();
    expect(where()).toBe('/edit');
    expect(location.hash).toBe('#/edit');
  });

  it('Sign out asks; leaving signs out', async () => {
    const user = userEvent.setup();
    mount(session);
    await user.click(screen.getByRole('button', { name: /^User menu/ }));
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await user.click(within(await ask()).getByRole('button', { name: 'Stay' }));
    expect(currentSession()).not.toBeNull();
    expect(where()).toBe('/edit');
    await user.click(screen.getByRole('button', { name: /^User menu/ }));
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await user.click(within(await ask()).getByRole('button', { name: 'Leave and lose my edits' }));
    expect(currentSession()).toBeNull();
    expect(peekSignOutReason()).toBe('user');
    expect(location.hash).toBe('#/login');
    // A sign-out the user chose keeps nothing.
    await signInAs('editor');
    expect(peekRescue('test')).toBeUndefined();
  });

  it('Switch server asks; leaving switches', async () => {
    const user = userEvent.setup();
    mount(session);
    await user.click(screen.getByRole('button', { name: /^User menu/ }));
    await user.click(screen.getByRole('button', { name: 'Switch server' }));
    await user.click(within(await ask()).getByRole('button', { name: 'Stay' }));
    expect(currentSession()).not.toBeNull();
    await user.click(screen.getByRole('button', { name: /^User menu/ }));
    await user.click(screen.getByRole('button', { name: 'Switch server' }));
    await user.click(within(await ask()).getByRole('button', { name: 'Leave and lose my edits' }));
    expect(currentSession()).toBeNull();
    expect(peekSignOutReason()).toBe('switch');
  });

  it('a redirect while signed in asks (navigate with replace, as Go does)', async () => {
    mount(session);
    act(() => navigateHash('/', { replace: true }));
    expect(await ask()).toBeInTheDocument();
    expect(where()).toBe('/edit');
    // A query change on the same page is no leave.
    act(() => navigateHash('/edit?tab=json', { replace: true }));
    expect(location.hash).toBe('#/edit?tab=json');
  });

  it('a redirect because the session ended (a 401) goes, and keeps the edits for the same user', async () => {
    mount(session);
    act(() => signOut('expired'));
    // The app's ToLogin then navigates: nothing holds it.
    act(() => navigateHash('/login', { replace: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(location.hash).toBe('#/login');
    // Signed in again as alice on the same server: the edits are there to take.
    await signInAs('editor');
    expect(peekRescue('test')).toEqual({ draft: 'mine' });
    // As another user they are gone.
    signOut('expired');
    await signInAs('editor', undefined, { name: 'bob' });
    expect(peekRescue('test')).toBeUndefined();
  });

  it('a rescued draft is dropped after an hour (m9)', async () => {
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    mount(session);
    act(() => signOut('expired'));
    expect(RESCUE_TTL_MS).toBe(60 * 60_000);
    now += RESCUE_TTL_MS - 1;
    await signInAs('editor');
    expect(peekRescue('test')).toEqual({ draft: 'mine' });
    now += 1;
    expect(peekRescue('test')).toBeUndefined();
  });

  it('the hour runs on a timer too, so an unclaimed draft leaves memory (m9)', async () => {
    mount(session);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      act(() => signOut('idle'));
      vi.advanceTimersByTime(RESCUE_TTL_MS);
      vi.useRealTimers();
      await signInAs('editor');
      expect(peekRescue('test')).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('signing in again and landing elsewhere drops the draft; landing on its page keeps it (m9)', async () => {
    mount(session);
    act(() => signOut('expired'));
    await signInAs('editor');
    settleRescues('/edit');
    expect(peekRescue('test')).toEqual({ draft: 'mine' });
    settleRescues('/streams');
    expect(peekRescue('test')).toBeUndefined();
  });

  it('the idle sign-out keeps them as a 401 does', async () => {
    mount(session);
    act(() => signOut('idle'));
    await signInAs('editor');
    expect(peekRescue('test')).toEqual({ draft: 'mine' });
  });

  it('a sign-out in another tab keeps them too', async () => {
    mount(session);
    act(() => signOut('elsewhere'));
    await signInAs('editor');
    expect(peekRescue('test')).toEqual({ draft: 'mine' });
  });

  it('a reload or a closed tab is held only while an editor is dirty', async () => {
    mount(session);
    const held = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save' }));
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
  });

  it('a download link is not a leave: it is not held or asked about', async () => {
    const user = userEvent.setup();
    mount(session);
    let held: boolean | undefined;
    const seen = (e: MouseEvent) => {
      held = e.defaultPrevented;
      // jsdom cannot download: stop it here, after the guard has had its say.
      e.preventDefault();
    };
    document.addEventListener('click', seen);
    try {
      await user.click(screen.getByRole('link', { name: 'Download the clip' }));
    } finally {
      document.removeEventListener('click', seen);
    }
    expect(held).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(where()).toBe('/edit');
  });

  it('with no dirty editor, nothing asks', async () => {
    dirty = false;
    const user = userEvent.setup();
    mount(session);
    await user.click(screen.getByRole('link', { name: 'Streams' }));
    expect(where()).toBe('/streams');
    let ran = false;
    requestLeave(() => {
      ran = true;
    });
    expect(ran).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
