import { EditorView } from '@codemirror/view';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Link } from 'wouter';
import { signOut } from '../../api/session';
import { navigateNow } from '../../app/hashLocation';
import { LeaveGuardHost } from '../../app/leaveGuard';
import { Config } from '../../pages/Config';
import { EXAMPLE_CONFIG } from '../../test/config';
import { type FetchCall, headerOf, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { APPLIED_TEXT, type ApplyResultDoc } from './ApplyResult';
import { ConfigEditor } from './Editor';

// CodeMirror loads lazily (waits of up to 5 s) and a test may wait twice: more than the default 5 s.
vi.setConfig({ testTimeout: 15_000 });

/**
 * CodeMirror runs under jsdom here: loading, the text, programmatic edits
 * and cursor moves are covered. Typing, selection by mouse and the merge
 * view's own editing are left to Task 20's e2e (config.spec), which runs a
 * real browser.
 */

const CM_TIMEOUT = { timeout: 5000 };
const STATUS = { etag: '"v1"', stale: false, restart_required: [], load_errors: [], loaded_at: '2026-12-07T00:00:00Z' };

interface Server {
  text: string;
  etag: string;
  put(init: RequestInit): Response;
  status: object;
}

function yaml(text: string, etag: string) {
  return new Response(text, { status: 200, headers: { 'Content-Type': 'application/yaml', ETag: etag } });
}

const ok = (streams: ApplyResultDoc['streams'] = [], restart: string[] = []): ApplyResultDoc => ({
  etag: '"v2"',
  restart_required: restart,
  streams,
});

function serve(s: Server) {
  return mockFetch((url, init) => {
    const path = new URL(url).pathname;
    const method = init.method ?? 'GET';
    if (path === '/api/v1/config' && method === 'GET') return yaml(s.text, s.etag);
    if (path === '/api/v1/config' && method === 'PUT') return s.put(init);
    if (path === '/api/v1/config/status') return json(200, s.status);
    if (path === '/api/v1/reload' && method === 'POST') return json(200, ok([{ name: 'cam1', applied: 'live' }]));
    return json(404, { error: { code: 'not_found', message: 'not found' } });
  });
}

function server(over: Partial<Server> = {}): Server {
  return {
    text: EXAMPLE_CONFIG,
    etag: '"v1"',
    status: STATUS,
    put: () => json(200, ok()),
    ...over,
  };
}

/** The CodeMirror view of the editor, once loaded. */
async function editor(): Promise<EditorView> {
  const box = await screen.findByRole('textbox', { name: 'Config YAML' }, CM_TIMEOUT);
  const v = EditorView.findFromDOM(box.closest('.cm-editor') as HTMLElement);
  if (v === null) throw new Error('no editor view');
  return v;
}

/** Replaces the editor's text as typing would (jsdom cannot type into CodeMirror). */
function setText(v: EditorView, text: string) {
  act(() => {
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } });
  });
}

const puts = (calls: FetchCall[]) => calls.filter((c) => c.init.method === 'PUT');
const EDITED = EXAMPLE_CONFIG.replace('rtmp: true', 'rtmp: false');

async function editAndReview(user: ReturnType<typeof userEvent.setup>, text = EDITED) {
  setText(await editor(), text);
  await user.click(screen.getByRole('button', { name: 'Review changes' }));
  await waitFor(() => expect(document.querySelector('.cm-mergeView')).not.toBeNull(), CM_TIMEOUT);
}

beforeEach(async () => {
  await signInAs('editor');
});

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', '/');
});

describe('ConfigEditor', () => {
  it('loads text and ETag', async () => {
    const s = server();
    const { calls } = serve(s);
    renderUi(<ConfigEditor />);
    const v = await editor();
    expect(v.state.doc.toString()).toBe(EXAMPLE_CONFIG);
    expect(screen.getByText('No edits')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeDisabled();
    const outline = screen.getByRole('navigation', { name: 'Outline' });
    expect(within(outline).getByRole('button', { name: 'cam4' })).toBeInTheDocument();
    expect(within(outline).getByRole('button', { name: /minter/ })).toHaveTextContent('token');
    const get = calls.find((c) => c.url.endsWith('/api/v1/config'));
    expect(get?.init.credentials).toBe('omit');
  });

  it('outline items move the cursor', async () => {
    serve(server());
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    const v = await editor();
    await user.click(within(screen.getByRole('navigation', { name: 'Outline' })).getByRole('button', { name: 'cam4' }));
    expect(v.state.selection.main.head).toBe(EXAMPLE_CONFIG.indexOf('name: cam4'));
  });

  it('Review changes shows the merge view; Apply sends PUT application/yaml with If-Match', async () => {
    const s = server();
    s.put = (init) => {
      s.text = String(init.body);
      s.etag = '"v2"';
      return json(200, ok([{ name: 'cam4', applied: 'outputs' }]), { ETag: '"v2"' });
    };
    const { calls } = serve(s);
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editAndReview(user);
    expect(screen.getByText('Edits not applied')).toBeInTheDocument();
    expect(screen.getByText('Loaded')).toBeInTheDocument();
    expect(screen.getByText('Yours')).toBeInTheDocument();
    expect(puts(calls)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await screen.findByRole('region', { name: 'Applied' });
    const [put] = puts(calls);
    expect(put?.url).toBe('http://10.0.0.5:8081/api/v1/config');
    expect(headerOf(put?.init ?? {}, 'Content-Type')).toBe('application/yaml');
    expect(headerOf(put?.init ?? {}, 'If-Match')).toBe('"v1"');
    expect(headerOf(put?.init ?? {}, 'X-Requested-By')).toBe('open-streamer-console');
    // Sent as edited: the masks go back as they are, so the server keeps each secret.
    expect(put?.init.body).toBe(EDITED);
    expect(String(put?.init.body)).toContain('token_secret: "xxxxx"');
    expect(String(put?.init.body)).toContain('rtsp://xxxxx@camera.example/stream1');

    // Back in the editor, on the text and ETag the server now has.
    expect((await editor()).state.doc.toString()).toBe(EDITED);
    expect(screen.getByText('No edits')).toBeInTheDocument();
    expect(await screen.findByText('Applied: 1 stream changed.')).toBeInTheDocument();
  });

  it('apply 412 keeps the edit and offers reload and merge', async () => {
    const s = server();
    let n = 0;
    s.put = (init) => {
      n++;
      if (n === 1) {
        // A stream's PUT elsewhere changed the whole config's ETag.
        s.text = EXAMPLE_CONFIG.replace('level: info', 'level: warn');
        s.etag = '"v2"';
        return json(412, { error: { code: 'precondition_failed', message: 'the If-Match header does not match' } });
      }
      s.text = String(init.body);
      return json(200, ok());
    };
    const { calls } = serve(s);
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editAndReview(user);
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    const dialog = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    expect(dialog).toHaveTextContent('your edits are kept');
    expect(within(dialog).getByRole('button', { name: 'Discard my edits and reload' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Merge with the stored config' }));

    // The stored text on the left, mine on the right; nothing applied on its own.
    expect(await screen.findByText('Stored now')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('Anything on the left that is not on the right is undone');
    expect(puts(calls)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await screen.findByRole('region', { name: 'Applied' });
    const second = puts(calls)[1];
    expect(headerOf(second?.init ?? {}, 'If-Match')).toBe('"v2"');
    expect(second?.init.body).toBe(EDITED);
  });

  it('after a 412, Discard my edits and reload takes the stored text', async () => {
    const s = server();
    s.put = () => {
      s.text = EXAMPLE_CONFIG.replace('level: info', 'level: warn');
      s.etag = '"v2"';
      return json(412, { error: { code: 'precondition_failed', message: 'the If-Match header does not match' } });
    };
    serve(s);
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editAndReview(user);
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await user.click(await screen.findByRole('button', { name: 'Discard my edits and reload' }));
    await waitFor(async () => expect((await editor()).state.doc.toString()).toBe(s.text), CM_TIMEOUT);
    expect(screen.getByText('No edits')).toBeInTheDocument();
  });

  it('409 config_changed offers Reload from disk with a confirm', async () => {
    const s = server();
    s.put = () =>
      json(409, { error: { code: 'config_changed', message: 'the config file changed on disk; reload first' } });
    const { calls } = serve(s);
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editAndReview(user);
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    const dialog = await screen.findByRole('dialog', { name: 'The config file changed on disk' });
    await user.click(within(dialog).getByRole('button', { name: 'Reload from disk…' }));
    const confirm = await screen.findByRole('dialog', { name: 'Reload from disk?' });
    // The confirm names the edits it loses.
    expect(confirm).toHaveTextContent('Your edits that are not applied are lost: stream cam4.');
    expect(calls.some((c) => c.url.endsWith('/api/v1/reload'))).toBe(false);

    s.text = EXAMPLE_CONFIG.replace('level: info', 'level: debug');
    s.etag = '"v3"';
    await user.click(within(confirm).getByRole('button', { name: 'Reload and lose my edits' }));
    await screen.findByRole('region', { name: 'Reloaded from disk' });
    const reload = calls.find((c) => c.url.endsWith('/api/v1/reload'));
    expect(reload?.init.method).toBe('POST');
    expect(headerOf(reload?.init ?? {}, 'X-Requested-By')).toBe('open-streamer-console');
    expect((await editor()).state.doc.toString()).toBe(s.text);
  });

  it('a stale file shows a notice with Reload from disk', async () => {
    const s = server({ status: { ...STATUS, stale: true, last_reload_error: 'config: line 3: bad rtsp://u:pw@h/s' } });
    const { calls } = serve(s);
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editor();
    expect(await screen.findByText(/The config file changed on the server's disk/)).toBeInTheDocument();
    expect(screen.getByText(/The last reload failed/)).toHaveTextContent('rtsp://xxxxx@h/s');
    expect(document.body.textContent).not.toContain('u:pw');
    await user.click(screen.getByRole('button', { name: 'Reload from disk' }));
    const confirm = await screen.findByRole('dialog', { name: 'Reload from disk?' });
    expect(confirm).not.toHaveTextContent('lost');
    await user.click(within(confirm).getByRole('button', { name: 'Reload from disk' }));
    await screen.findByRole('region', { name: 'Reloaded from disk' });
    expect(calls.some((c) => c.url.endsWith('/api/v1/reload'))).toBe(true);
  });

  it('422 errors listed; streams[3] jumps to that entry', async () => {
    const s = server();
    s.put = () =>
      json(422, {
        error: {
          code: 'invalid_config',
          message: 'the config is invalid',
          errors: [
            'streams[3] (cam4).outputs.rtmp: needs server.rtmp.listen',
            'users: no editor',
            'templates[0] (cams): line 41: inputs[0].url: rtsp://u:secretpw@cam/s?token=abc is refused',
          ],
        },
      });
    serve(s);
    const user = userEvent.setup();
    // StrictMode, as the app runs: the editor is built twice when the review closes.
    renderUi(<ConfigEditor />, { strict: true });
    await editAndReview(user);
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Not applied: the config is invalid');
    expect(alert).not.toHaveTextContent('line numbers may be off');
    const items = within(alert).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[1]).toHaveTextContent('users: no editor');
    expect(within(items[1] as HTMLElement).queryByRole('button')).toBeNull();
    // Shown as the server gave it, and redacted again.
    expect(items[2]).toHaveTextContent('rtsp://xxxxx@cam/s?token=xxxxx');
    expect(document.body.textContent).not.toContain('secretpw');
    expect(within(items[2] as HTMLElement).getByRole('button', { name: 'Go to line 41' })).toBeInTheDocument();

    await user.click(within(items[0] as HTMLElement).getByRole('button', { name: 'Go to streams[3]' }));
    const v = await editor();
    await waitFor(() => expect(v.state.selection.main.head).toBe(EDITED.indexOf('name: cam4')));

    // More edits after the refusal: entries are found in the text as it is now, and the
    // list says line numbers may be off; an error with both now goes to its entry.
    const moved = `# a new first line\n# and another\n${EDITED}`;
    setText(v, moved);
    const after = screen.getByRole('alert');
    expect(after).toHaveTextContent('The text has changed since, so the line numbers may be off.');
    const now = within(after).getAllByRole('listitem');
    expect(within(now[2] as HTMLElement).getByRole('button', { name: 'Go to templates[0]' })).toBeInTheDocument();
    await user.click(within(now[0] as HTMLElement).getByRole('button', { name: 'Go to streams[3]' }));
    await waitFor(() => expect(v.state.selection.main.head).toBe(moved.indexOf('name: cam4')));
  });

  it('400 shows the syntax error; another failure shows its message', async () => {
    const s = server();
    let n = 0;
    s.put = () =>
      ++n === 1
        ? json(400, { error: { code: 'bad_request', message: 'config: yaml: line 3: mapping values are not allowed' } })
        : json(500, { error: { code: 'internal', message: 'internal error' } });
    serve(s);
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editAndReview(user);
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('mapping values are not allowed');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('internal error')).toBeInTheDocument();
  });

  it('the result lists eight-valued outcomes and restart_required (server.api.cors.* among them)', async () => {
    const s = server();
    const values = ['created', 'started', 'stopped', 'unchanged', 'outputs', 'live', 'rebuild', 'deleted'] as const;
    s.put = () =>
      json(
        200,
        ok(
          values.map((applied, i) => ({ name: `s${i}`, applied })),
          ['server.api.cors.origins', 'server.http.listen'],
        ),
      );
    serve(s);
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editAndReview(user);
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    const region = await screen.findByRole('region', { name: 'Applied' });
    const rows = within(region).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual(
      values.filter((v) => v !== 'unchanged').map((v) => `s${values.indexOf(v)}${v}${APPLIED_TEXT[v]}`),
    );
    expect(within(region).getByText('1 stream unchanged')).toBeInTheDocument();
    expect(APPLIED_TEXT.rebuild).toContain('its viewers reconnected');
    expect(APPLIED_TEXT.stopped).toBe('Disabled: the stream stopped');
    expect(APPLIED_TEXT.started).toBe('Enabled: the stream started');
    const restart = within(region).getByRole('note');
    expect(
      within(restart)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['server.api.cors.origins', 'server.http.listen']);
    expect(restart).toHaveTextContent('cross-origin access the server started with');
    expect(await screen.findByText('Applied: 7 streams changed; 2 server keys need a restart.')).toBeInTheDocument();
    await user.click(within(region).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('region', { name: 'Applied' })).toBeNull();
  });

  it('xxxxx help', async () => {
    serve(server());
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editor();
    await user.click(screen.getByRole('tab', { name: 'Secrets' }));
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveTextContent('Leave xxxxx as it is to keep the stored secret.');
    expect(panel).toHaveTextContent('server.api.cors.headers lists header names, so it shows as written.');
    expect(panel).toHaveTextContent('A comment beside it is masked');
    expect(panel).toHaveTextContent('or copy it into another stream, and the server refuses it: retype the whole URL');
  });

  it('the Users and Templates tabs edit and read the same text', async () => {
    serve(server());
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    const v = await editor();
    await user.click(screen.getByRole('tab', { name: 'Templates' }));
    await user.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: 'cams' }));
    const v2 = await editor();
    expect(v2).toBe(v);
    expect(v.state.selection.main.head).toBe(EXAMPLE_CONFIG.indexOf('name: cams'));
    await user.click(screen.getByRole('tab', { name: 'Users' }));
    expect(within(screen.getByRole('tabpanel')).getAllByRole('row')).toHaveLength(4);
  });

  it('?tab=users opens the Users panel', async () => {
    serve(server());
    renderUi(<ConfigEditor />, { path: '/config?tab=users' });
    await editor();
    expect(screen.getByRole('tab', { name: 'Users' })).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByRole('tabpanel')).getAllByRole('row')).toHaveLength(4);
  });

  it('an unknown tab falls back to Outline', async () => {
    serve(server());
    renderUi(<ConfigEditor />, { path: '/config?tab=nope' });
    await editor();
    expect(screen.getByRole('tab', { name: 'Outline' })).toHaveAttribute('aria-selected', 'true');
  });

  it('a later ?tab=users while the editor is open switches the panel and keeps the draft', async () => {
    serve(server());
    const { navigate } = renderUi(<ConfigEditor />, { path: '/config' });
    const v = await editor();
    setText(v, EDITED);
    expect(screen.getByRole('tab', { name: 'Outline' })).toHaveAttribute('aria-selected', 'true');
    act(() => navigate('/config?tab=users'));
    expect(screen.getByRole('tab', { name: 'Users' })).toHaveAttribute('aria-selected', 'true');
    expect((await editor()).state.doc.toString()).toBe(EDITED);
    expect(await editor()).toBe(v);
  });

  it('choosing Templates replaces the URL with /config?tab=templates and asks no leave question', async () => {
    serve(server());
    const user = userEvent.setup();
    navigateNow('/config', { replace: true });
    const before = history.length;
    renderUi(
      <>
        <ConfigEditor />
        <LeaveGuardHost />
      </>,
      { path: '/config' },
    );
    const v = await editor();
    setText(v, EDITED);
    await user.click(screen.getByRole('tab', { name: 'Templates' }));
    expect(location.hash).toBe('#/config?tab=templates');
    expect(history.length).toBe(before);
    expect(screen.getByRole('tab', { name: 'Templates' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Outline' }));
    expect(location.hash).toBe('#/config');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(v.state.doc.toString()).toBe(EDITED);
  });

  it('leaving with unsaved edits asks', async () => {
    serve(server());
    const user = userEvent.setup();
    const { history } = renderUi(
      <>
        <Link href="/streams">Streams</Link>
        <ConfigEditor />
        <LeaveGuardHost />
      </>,
      { path: '/config' },
    );
    const v = await editor();

    // Clean: a link just goes, and a reload is not held.
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    setText(v, EDITED);
    const held = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);

    await user.click(screen.getByRole('link', { name: 'Streams' }));
    const ask = await screen.findByRole('dialog', { name: 'Leave without applying?' });
    expect(ask).toHaveTextContent('Your edits are not applied: stream cam4.');
    await user.click(within(ask).getByRole('button', { name: 'Stay' }));
    expect(history.at(-1)).toBe('/config');
    expect(v.state.doc.toString()).toBe(EDITED);

    await user.click(screen.getByRole('link', { name: 'Streams' }));
    await user.click(await screen.findByRole('button', { name: 'Leave and lose my edits' }));
    expect(history.at(-1)).toBe('/streams');
  });

  it('edits open when the session ends (a 401, idle) come back after signing in again as the same user', async () => {
    serve(server());
    const first = renderUi(<ConfigEditor />, { path: '/config' });
    setText(await editor(), EDITED);
    act(() => signOut('expired'));
    first.unmount();

    await signInAs('editor');
    const { calls } = serve(server({ etag: '"v2"' }));
    renderUi(<ConfigEditor />, { path: '/config', strict: true });
    const v = await editor();
    expect(v.state.doc.toString()).toBe(EDITED);
    expect(
      screen.getByText('Your edits from before you were signed out are back. They are not applied yet.'),
    ).toBeInTheDocument();
    // Kept on the text they were made on: no fresh GET, so an Apply meets the 412 and its merge.
    expect(calls.filter((c) => new URL(c.url).pathname === '/api/v1/config')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeEnabled();
  });

  it('a failed load shows the error with Retry', async () => {
    let fail = true;
    mockFetch((url) => {
      if (url.endsWith('/api/v1/config/status')) return json(200, STATUS);
      if (fail) return json(503, { error: { code: 'unavailable', message: 'the server is stopping' } });
      return yaml(EXAMPLE_CONFIG, '"v1"');
    });
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    expect(await screen.findByText('the server is stopping')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect((await editor()).state.doc.toString()).toBe(EXAMPLE_CONFIG);
  });

  it('a config without an ETag cannot be edited', async () => {
    mockFetch((url) =>
      url.endsWith('/api/v1/config/status')
        ? json(200, STATUS)
        : new Response(EXAMPLE_CONFIG, { status: 200, headers: { 'Content-Type': 'application/yaml' } }),
    );
    renderUi(<ConfigEditor />);
    expect(await screen.findByText(/without an ETag/)).toBeInTheDocument();
  });

  it('the Config page loads the editor lazily', async () => {
    serve(server());
    renderUi(<Config />);
    expect(screen.getByRole('heading', { level: 1, name: 'Config' })).toBeInTheDocument();
    expect((await editor()).state.doc.toString()).toBe(EXAMPLE_CONFIG);
  });
});
