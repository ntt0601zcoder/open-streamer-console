import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../api/session';
import { LeaveGuardHost, settleRescues } from '../app/leaveGuard';
import { json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { fakeServer, RESOLVED } from '../test/streamServer';
import { status } from '../test/streams';
import { StreamEdit } from './StreamEdit';

vi.mock('../ui/CodeEditor', () => import('../test/editorMocks').then((m) => m.codeEditor));

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', location.pathname);
});

const RESTORED = 'Your edits from before you were signed out are back. They are not saved yet.';
// The editor's first read and its section cards, mounted cold, can take
// over findBy's 1 s default under the parallel suite with coverage.
const SLOW = { timeout: 5000 };
/** The Language tag field once the editor has read the stream. */
const languageTag = () => screen.findByLabelText('Language tag', {}, SLOW);

const jsonBox = () => screen.getByRole('textbox', { name: 'Stream document (JSON)' }) as HTMLTextAreaElement;

async function open(o: Parameters<typeof fakeServer>[0] = {}) {
  await signInAs('editor');
  const srv = fakeServer(o);
  renderUi(<StreamEdit name="cam1" />, { path: '/streams/cam1/edit' });
  await screen.findByRole('heading', { level: 1, name: 'Edit cam1' });
  await languageTag();
  return srv;
}

describe('StreamEdit', { timeout: 15_000 }, () => {
  it('unsaved edits register with the leave guard, and come back on /streams/<name>/edit after a forced sign-out', async () => {
    await signInAs('editor');
    fakeServer();
    const u = userEvent.setup();
    const first = renderUi(
      <>
        <StreamEdit name="cam1" />
        <LeaveGuardHost />
      </>,
      { path: '/streams/cam1/edit' },
    );
    await u.type(await languageTag(), 'en');
    expect(await screen.findByText(/^Unsaved changes/)).toHaveAttribute('role', 'status');
    await u.click(screen.getByRole('link', { name: 'cam1' }));
    const ask = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    expect(ask).toHaveTextContent('Your edits to cam1 are not saved.');
    await u.click(within(ask).getByRole('button', { name: 'Stay' }));
    expect(first.history.at(-1)).toBe('/streams/cam1/edit');

    act(() => {
      location.hash = '#/streams/cam1/edit';
      signOut('expired');
    });
    first.unmount();
    await signInAs('editor');
    settleRescues('/streams/cam1/edit');
    fakeServer();
    renderUi(<StreamEdit name="cam1" />, { path: '/streams/cam1/edit' });
    expect(await languageTag()).toHaveValue('en');
    expect(screen.getByText(RESTORED)).toBeInTheDocument();
  });

  it('a rescued draft is dropped when the sign-in lands on another page', async () => {
    await signInAs('editor');
    fakeServer();
    const u = userEvent.setup();
    const first = renderUi(<StreamEdit name="cam1" />, { path: '/streams/cam1/edit' });
    await u.type(await languageTag(), 'en');
    await screen.findByText(/^Unsaved changes/);
    act(() => {
      location.hash = '#/streams/cam1/edit';
      signOut('expired');
    });
    first.unmount();
    await signInAs('editor');
    settleRescues('/streams/cam1');
    fakeServer();
    renderUi(<StreamEdit name="cam1" />, { path: '/streams/cam1/edit' });
    expect(await languageTag()).toHaveValue('');
    expect(screen.queryByText(RESTORED)).toBeNull();
  });

  it('a failed background read keeps the draft, says so beside the editor, and Retry reads again', async () => {
    await signInAs('editor');
    fakeServer();
    const u = userEvent.setup();
    const { client } = renderUi(<StreamEdit name="cam1" />, { path: '/streams/cam1/edit' });
    await u.type(await languageTag(), 'en');
    // The server fails every read from now on, and the page reads again.
    const down = mockFetch(() => json(503, { error: { code: 'unavailable', message: 'the server is busy' } }));
    await act(async () => {
      await client.refetchQueries();
    });
    const note = await screen.findByText(/could not be read again/);
    expect(note.closest('[role="status"]')).not.toBeNull();
    expect(screen.getByLabelText('Language tag')).toHaveValue('en');
    expect(screen.getByText(/^Unsaved changes/)).toBeInTheDocument();
    // Retry reads both again; the draft stays.
    const before = down.calls.length;
    await u.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(down.calls.length).toBeGreaterThan(before));
    expect(screen.getByLabelText('Language tag')).toHaveValue('en');
  });

  it('the status reads "No unsaved changes", then matches /^Unsaved changes/', async () => {
    await open();
    const st = document.querySelector('p.editor-status[role="status"]');
    expect(st).toHaveTextContent(/^No unsaved changes$/);
    expect(screen.queryByText(/^Unsaved changes/)).toBeNull();
    await userEvent.setup().type(screen.getByLabelText('Language tag'), 'v');
    expect(screen.getByText(/^Unsaved changes/)).toBe(st);
  });

  it('a runtime name says "A runtime stream has nothing to edit" and links to its page', async () => {
    await signInAs('editor');
    fakeServer({ raw: null, resolved: { ...RESOLVED, name: 'cams-c1' }, status: status('cams-c1', { runtime: true }) });
    renderUi(<StreamEdit name="cams-c1" />);
    expect(
      await screen.findByText('A runtime stream has nothing to edit. Make it permanent on its page first.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open cams-c1' })).toHaveAttribute('href', '/streams/cams-c1');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it("a gone name shows the stream page's EmptyState", async () => {
    await signInAs('editor');
    fakeServer({ raw: null, resolved: null, status: null });
    renderUi(<StreamEdit name="gone" />);
    expect(await screen.findByRole('heading', { name: 'No stream named gone' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See every stream' })).toHaveAttribute('href', '/streams');
  });

  it('the page has one Save and one Discard changes, in the form and in JSON', async () => {
    await open();
    const u = userEvent.setup();
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
    await u.type(screen.getByLabelText('Language tag'), 'v');
    expect(screen.getAllByRole('button', { name: 'Discard changes' })).toHaveLength(1);
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    // The JSON is the document a save would send: the form's edit is in it.
    expect(jsonBox().value).toContain('"audio_language": "v"');
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Discard changes' })).toHaveLength(1);
  });
});
