import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../api/queries';
import { signOut } from '../api/session';
import { LeaveGuardHost, settleRescues } from '../app/leaveGuard';
import { MASK } from '../lib/redact';
import { renderUi, signInAs } from '../test/render';
import { fakeServer, RAW, RESOLVED } from '../test/streamServer';
import { status } from '../test/streams';
import { StreamEdit } from './StreamEdit';

// CodeMirror in jsdom is slow and hard to type into: the JSON editor is a plain textarea here.
vi.mock('../ui/CodeEditor', () => ({
  CodeEditor: (p: { label: string; value: string; onChange(v: string): void }) =>
    createElement('textarea', {
      'aria-label': p.label,
      value: p.value,
      onChange: (e: { target: { value: string } }) => p.onChange(e.target.value),
    }),
}));

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', location.pathname);
});

const RESTORED = 'Your edits from before you were signed out are back. They are not saved yet.';
const jsonBox = () => screen.getByRole('textbox', { name: 'Stream document (JSON)' }) as HTMLTextAreaElement;
const typeJson = (doc: Stream | string) =>
  fireEvent.change(jsonBox(), { target: { value: typeof doc === 'string' ? doc : JSON.stringify(doc, null, 2) } });
const pass = () => screen.getByLabelText('SRT passphrase') as HTMLInputElement;

/** cam1 writing its own outputs, with a stored passphrase. */
const WITH_PASS: Stream = { ...RAW, outputs: { hls: true, srt: true, srt_passphrase: MASK } };

async function open(o: Parameters<typeof fakeServer>[0] = {}) {
  await signInAs('editor');
  const srv = fakeServer(o);
  renderUi(<StreamEdit name="cam1" />, { path: '/streams/cam1/edit' });
  await screen.findByRole('heading', { level: 1, name: 'Edit cam1' });
  await screen.findByLabelText('Language tag');
  return srv;
}

// The editor mounts the form and the JSON together: a loaded parallel run needs more than 5 s.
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
    await u.type(await screen.findByLabelText('Language tag'), 'en');
    expect(await screen.findByText(/^Unsaved changes/)).toHaveAttribute('role', 'status');
    await u.click(screen.getByRole('link', { name: 'Stream cam1' }));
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
    expect(await screen.findByLabelText('Language tag')).toHaveValue('en');
    expect(screen.getByText(RESTORED)).toBeInTheDocument();
  });

  it('a rescued draft is dropped when the sign-in lands on another page', async () => {
    await signInAs('editor');
    fakeServer();
    const u = userEvent.setup();
    const first = renderUi(<StreamEdit name="cam1" />, { path: '/streams/cam1/edit' });
    await u.type(await screen.findByLabelText('Language tag'), 'en');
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
    expect(await screen.findByLabelText('Language tag')).toHaveValue('');
    expect(screen.queryByText(RESTORED)).toBeNull();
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

  it('the page has one Save and one Discard changes', async () => {
    await open();
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
    await userEvent.setup().type(screen.getByLabelText('Language tag'), 'v');
    expect(screen.getAllByRole('button', { name: 'Discard changes' })).toHaveLength(1);
    // The JSON follows the form: one draft.
    expect(jsonBox().value).toContain('"audio_language": "v"');
  });

  it('a JSON parse error refuses Save with "The JSON has an error: fix it, or undo it, before saving." and sends nothing', async () => {
    const srv = await open();
    const u = userEvent.setup();
    await u.type(screen.getByLabelText('Language tag'), 'v');
    typeJson('{ "name": "cam1", ');
    expect(screen.getByText('This is not valid JSON yet.')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The JSON has an error: fix it, or undo it, before saving.',
    );
    expect(srv.puts).toHaveLength(0);
    // Fixed: Save goes.
    typeJson({ ...RAW, audio_language: 'vi' });
    expect(screen.queryByText('The JSON has an error: fix it, or undo it, before saving.')).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...RAW, audio_language: 'vi' });
  });

  it('removing srt_passphrase in the JSON shows the SRT passphrase field empty, without Replace', async () => {
    await open({ raw: WITH_PASS, resolved: { ...RESOLVED, outputs: WITH_PASS.outputs } });
    expect(pass().value).toBe(MASK);
    expect(screen.getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    typeJson({ ...WITH_PASS, outputs: { hls: true, srt: true } });
    expect(pass().value).toBe('');
    expect(pass()).toHaveAttribute('type', 'password');
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    // The server still holds one: Keep brings the mask back.
    expect(screen.getByRole('button', { name: 'Keep' })).toBeInTheDocument();
  });

  it('a value typed in the JSON shows in the field as typed, not as xxxxx', async () => {
    await open({ raw: WITH_PASS, resolved: { ...RESOLVED, outputs: WITH_PASS.outputs } });
    typeJson({ ...WITH_PASS, outputs: { hls: true, srt: true, srt_passphrase: 'xxxxxAb9' } });
    expect(pass().value).toBe('xxxxxAb9');
    expect(pass()).toHaveAttribute('type', 'password');
  });

  it('Replace in the form, then Keep, writes xxxxx back, and the JSON shows it', async () => {
    await open({ raw: WITH_PASS, resolved: { ...RESOLVED, outputs: WITH_PASS.outputs } });
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Replace' }));
    // An empty passphrase is no passphrase: the form leaves the key out.
    expect(jsonBox().value).not.toContain('srt_passphrase');
    await u.keyboard('n3w');
    expect(jsonBox().value).toContain('"srt_passphrase": "n3w"');
    await u.click(screen.getByRole('button', { name: 'Keep' }));
    expect(jsonBox().value).toContain('"srt_passphrase": "xxxxx"');
    expect(pass().value).toBe(MASK);
  });
});
