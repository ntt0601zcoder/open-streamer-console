import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { signOut } from '../api/session';
import { navigateNow, useHashRoute } from '../app/hashLocation';
import { LeaveGuardHost } from '../app/leaveGuard';
import { NAME_RULE } from '../features/streams/actions';
import { SECTIONS } from '../features/streams/config/sections';
import { firstDraft } from '../features/streams/editor/Editors';
import { json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { status } from '../test/streams';
import { ToastProvider } from '../ui/Toasts';
import { StreamNew } from './StreamNew';

vi.mock('../ui/DiffView', () => ({
  DiffView: (p: { a: string; b: string; aLabel: string; bLabel: string }) =>
    createElement(
      'div',
      null,
      createElement('textarea', { 'aria-label': p.aLabel, readOnly: true, value: p.a }),
      createElement('textarea', { 'aria-label': p.bLabel, readOnly: true, value: p.b }),
    ),
}));

afterEach(() => {
  signOut('user');
  navigateNow('/', { replace: true });
});

const notFound = () => json(404, { error: { code: 'not_found', message: 'no such stream' } });

/** A server where name GET and status answer as given, and PUT creates. */
function server(o: { stream?: boolean; status?: boolean } = {}) {
  return mockFetch((url, init) => {
    const path = new URL(url).pathname;
    if (init.method === 'PUT')
      return json(201, { stream: JSON.parse(String(init.body)), applied: 'created' }, { ETag: '"n1"' });
    if (path === '/api/v1/streams') return json(200, { streams: [], runtime: [] });
    if (path === '/api/v1/policies') return json(200, { policies: [] });
    if (path.endsWith('/status')) return o.status ? json(200, status('cam1', { runtime: true })) : notFound();
    return o.stream ? json(200, { name: 'cam1' }, { ETag: '"e1"' }) : notFound();
  });
}

/** Renders the page (with the leave guard's host) and waits for the lazily loaded editor. */
async function openNew(path: string) {
  const r = renderUi(
    <>
      <StreamNew />
      <LeaveGuardHost />
    </>,
    { path },
  );
  await screen.findByRole('textbox', { name: 'Name' }, { timeout: 10_000 });
  return r;
}

async function nameIt(n: string, url = 'srt://cam.example:9000') {
  const u = userEvent.setup();
  await u.type(screen.getByRole('textbox', { name: 'Name' }), n);
  if (screen.queryByRole('textbox', { name: 'Input 1 URL' }) === null) {
    await u.click(screen.getByRole('button', { name: 'Add input' }));
    await u.type(screen.getByRole('textbox', { name: 'Input 1 URL' }), url);
  }
  await u.click(screen.getByRole('button', { name: 'Create stream' }));
  return u;
}

const puts = (calls: { init: RequestInit }[]) => calls.filter((c) => c.init.method === 'PUT');

describe('StreamNew', { timeout: 15_000 }, () => {
  it('a configured name (GET 200) → "A stream named cam1 exists" without PUT', async () => {
    await signInAs('editor');
    const { calls } = server({ stream: true });
    await openNew('/new-stream');
    await nameIt('cam1');
    expect(await screen.findByRole('alert')).toHaveTextContent('A stream named cam1 exists.');
    expect(screen.getByRole('link', { name: 'Open cam1' })).toHaveAttribute('href', '/streams/cam1');
    expect(puts(calls)).toHaveLength(0);
  });

  it('a runtime name (GET 404, status 200) → "A runtime stream named cams-cam1 is running: use Make permanent on it."', async () => {
    await signInAs('editor');
    const { calls } = server({ status: true });
    await openNew('/new-stream');
    await nameIt('cams-cam1');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A runtime stream named cams-cam1 is running: use Make permanent on it.',
    );
    expect(calls.map((c) => new URL(c.url).pathname).filter((p) => p.startsWith('/api/v1/streams/'))).toEqual([
      '/api/v1/streams/cams-cam1',
      '/api/v1/streams/cams-cam1/status',
    ]);
  });

  it('"con", "lpt3" and "Cam" refused before any request', async () => {
    await signInAs('editor');
    const { calls } = server();
    await openNew('/new-stream');
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Add input' }));
    await u.type(screen.getByRole('textbox', { name: 'Input 1 URL' }), 'srt://x:1');
    const name = screen.getByRole('textbox', { name: 'Name' });
    const before = calls.length;
    for (const bad of ['con', 'lpt3', 'Cam']) {
      await u.clear(name);
      await u.type(name, bad);
      await u.click(screen.getByRole('button', { name: 'Create stream' }));
      expect(name).toHaveAttribute('aria-invalid', 'true');
      expect(name).toHaveAccessibleDescription(expect.stringContaining(NAME_RULE));
    }
    await u.clear(name);
    await u.click(screen.getByRole('button', { name: 'Create stream' }));
    expect(name).toHaveAccessibleDescription(expect.stringContaining('Give the stream a name.'));
    expect(calls.slice(before).filter((c) => new URL(c.url).pathname.startsWith('/api/v1/streams/'))).toHaveLength(0);
  });

  it('?input=<url> prefills the first input; Create stream reviews, then creates and opens the stream', async () => {
    await signInAs('editor');
    const { calls } = server();
    const { history } = await openNew('/new-stream?input=movies%3A%2F%2Fclips%2Fa.mp4');
    expect(screen.getByRole('textbox', { name: 'Input 1 URL' })).toHaveValue('movies://clips/a.mp4');
    // The query leaves the address once read, with no '?' left behind.
    expect(history.at(-1)).toBe('/new-stream');
    // The prefill is the first draft: nothing is unsaved.
    expect(document.querySelector('p.editor-status')).toHaveTextContent('No unsaved changes');
    const u = await nameIt('cam1');
    const review = await screen.findByRole('region', { name: 'Review the new stream' });
    expect(within(review).getByLabelText('Nothing yet')).toHaveValue('{}\n');
    expect(within(review).getByText('Name: cam1')).toBeInTheDocument();
    expect(puts(calls)).toHaveLength(0);
    await u.click(within(review).getByRole('button', { name: 'Create stream' }));
    await waitFor(() => expect(history.at(-1)).toBe('/streams/cam1'));
    const put = puts(calls)[0];
    expect(put?.init.headers && new Headers(put.init.headers).get('If-Match')).toBeNull();
    expect(JSON.parse(String(put?.init.body))).toEqual({ name: 'cam1', inputs: [{ url: 'movies://clips/a.mp4' }] });
    expect(await screen.findByText('Saved: applied as created')).toBeInTheDocument();
  });

  it('a 422 after Create stream returns to the form, with its error in the summary and on the Inputs card', async () => {
    await signInAs('editor');
    mockFetch((url, init) => {
      if (new URL(url).pathname === '/api/v1/streams') return json(200, { streams: [], runtime: [] });
      return init.method === 'PUT'
        ? json(422, {
            error: {
              code: 'invalid_config',
              message: 'the config is invalid',
              errors: ['stream "cam1": inputs: 0 inputs, want 1 to 8'],
            },
          })
        : notFound();
    });
    await openNew('/new-stream');
    const u = await nameIt('cam1');
    await u.click(
      within(await screen.findByRole('region', { name: 'Review the new stream' })).getByRole('button', {
        name: 'Create stream',
      }),
    );
    const summary = await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(summary.parentElement).toHaveTextContent('Inputs: Inputs: stream "cam1": inputs: 0 inputs, want 1 to 8');
    expect(screen.getByRole('region', { name: 'Inputs' })).toHaveTextContent('inputs: 0 inputs, want 1 to 8');
  });

  it("with a template, turning an output on warns that the template's protection is replaced", async () => {
    await signInAs('editor');
    server();
    await openNew('/new-stream');
    const u = userEvent.setup();
    const hint = /Writing outputs replaces template cams's outputs, its play token and SRT passphrase included/;
    await u.click(screen.getByRole('checkbox', { name: 'HLS' }));
    // No template: nothing to replace.
    expect(screen.queryByText(hint)).toBeNull();
    await u.type(screen.getByRole('combobox', { name: 'Template' }), 'cams');
    expect(screen.getByText(hint)).toBeInTheDocument();
    await u.click(screen.getByRole('checkbox', { name: 'HLS' }));
    // Off again, outputs is still written, as {}: the off value, which also replaces the template's.
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it('a new stream starts with no input row; a dirty page has Discard changes', async () => {
    await signInAs('editor');
    server();
    await openNew('/new-stream');
    expect(screen.getByText('No inputs yet. Add one, or choose a template that has them.')).toBeInTheDocument();
    expect(firstDraft(null).inputs).toBeUndefined();
    expect(firstDraft('srt://x').inputs?.[0]?.url).toBe('srt://x');
    await userEvent.setup().type(screen.getByRole('textbox', { name: 'Name' }), 'n');
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeInTheDocument();
  });

  it('New stream has the same sections and nav, without Reset buttons', async () => {
    await signInAs('editor');
    server();
    await openNew('/new-stream');
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    const items = within(nav)
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(items).toEqual([...SECTIONS.map((x) => x.title), 'Advanced (JSON)']);
    for (const x of SECTIONS) expect(document.getElementById(`sec-${x.id}`)).not.toBeNull();
    expect(screen.queryByRole('button', { name: /^Reset to template/ })).toBeNull();
    // A template typed: every unit left alone comes from it, still with nothing to reset.
    await userEvent.setup().type(screen.getByRole('combobox', { name: 'Template' }), 'cams');
    expect(screen.getAllByText('Left alone, this comes from cams.').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Reset to template/ })).toBeNull();
  });

  it('the Transcoder says the stream is passed through only while its ladder is known: a template typed leaves it to the template', async () => {
    await signInAs('editor');
    server();
    await openNew('/new-stream');
    const tr = screen.getByRole('region', { name: 'Transcoder' });
    expect(tr).toHaveTextContent('No renditions: the stream is passed through.');
    await userEvent.setup().type(screen.getByRole('combobox', { name: 'Template' }), 'cams');
    expect(within(tr).getAllByText('Left alone, this comes from cams.').length).toBeGreaterThan(0);
    expect(tr).not.toHaveTextContent('passed through');
    expect(tr).not.toHaveTextContent("the template's ladder is not used");
  });

  it('the name is probed at both presses: taken between them, the review closes with the taken banner and no PUT', async () => {
    await signInAs('editor');
    let taken = false;
    const { calls } = mockFetch((url, init) => {
      const path = new URL(url).pathname;
      if (init.method === 'PUT') return json(201, { applied: 'created' });
      if (path === '/api/v1/streams') return json(200, { streams: [], runtime: [] });
      if (path.endsWith('/status')) return notFound();
      return taken ? json(200, { name: 'cam1' }, { ETag: '"e1"' }) : notFound();
    });
    await openNew('/new-stream');
    const u = await nameIt('cam1');
    const review = await screen.findByRole('region', { name: 'Review the new stream' });
    taken = true;
    await u.click(within(review).getByRole('button', { name: 'Create stream' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A stream named cam1 exists.');
    expect(screen.queryByRole('region', { name: 'Review the new stream' })).toBeNull();
    const probes = calls.filter((c) => new URL(c.url).pathname === '/api/v1/streams/cam1');
    expect(probes).toHaveLength(2);
    expect(puts(calls)).toHaveLength(0);
  });

  it('a dirty New stream asks before leaving', async () => {
    await signInAs('editor');
    server();
    const { history } = await openNew('/new-stream');
    const u = userEvent.setup();
    await u.type(screen.getByRole('textbox', { name: 'Name' }), 'cam1');
    await u.click(screen.getByRole('link', { name: 'Streams' }));
    const ask = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    expect(ask).toHaveTextContent('This new stream is not created yet.');
    await u.click(within(ask).getByRole('button', { name: 'Stay' }));
    expect(history.at(-1)).toBe('/new-stream');
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('cam1');
  });

  it('create navigates without asking', async () => {
    await signInAs('editor');
    server();
    // On the app's hash router, whose navigate() goes through the leave gate.
    navigateNow('/new-stream');
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <Router hook={useHashRoute}>
            <StreamNew />
            <LeaveGuardHost />
          </Router>
        </ToastProvider>
      </QueryClientProvider>,
    );
    await screen.findByRole('textbox', { name: 'Name' }, { timeout: 10_000 });
    const u = await nameIt('cam1');
    await u.click(
      within(await screen.findByRole('region', { name: 'Review the new stream' })).getByRole('button', {
        name: 'Create stream',
      }),
    );
    await waitFor(() => expect(location.hash).toBe('#/streams/cam1'));
    expect(screen.queryByRole('dialog', { name: 'Leave without saving?' })).toBeNull();
  });

  it('a ?input= prefill is not dirty: leaving does not ask', async () => {
    await signInAs('editor');
    server();
    const { history } = await openNew('/new-stream?input=srt%3A%2F%2Fcam.example%3A9000');
    expect(screen.getByRole('textbox', { name: 'Input 1 URL' })).toHaveValue('srt://cam.example:9000');
    await userEvent.setup().click(screen.getByRole('link', { name: 'Streams' }));
    await waitFor(() => expect(history.at(-1)).toBe('/streams'));
    expect(screen.queryByRole('dialog', { name: 'Leave without saving?' })).toBeNull();
  });
});
