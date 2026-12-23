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
import { ConfigEditor, MAX_CONFIG_BYTES } from './Editor';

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
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('dialog', { name: /^(Review the save|Merge with the stored config)$/ });
  await waitFor(() => expect(document.querySelector('.cm-mergeView')).not.toBeNull(), CM_TIMEOUT);
}

/** The review dialog's Apply. */
const applyButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Apply' });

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
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull();
    const outline = screen.getByRole('navigation', { name: 'Outline' });
    expect(within(outline).getByRole('button', { name: 'cam4' })).toBeInTheDocument();
    expect(within(outline).getByRole('button', { name: /minter/ })).toHaveTextContent('token');
    const get = calls.find((c) => c.url.endsWith('/api/v1/config'));
    expect(get?.init.credentials).toBe('omit');
  });

  it('the side column keeps a third of the row up to 1920 px (its tables fit), then a quarter (config.css)', async () => {
    serve(server());
    renderUi(<ConfigEditor />);
    await editor();
    const outline = screen.getByRole('navigation', { name: 'Outline' });
    const side = outline.closest('.row > *') as HTMLElement;
    expect(side).toHaveClass('col-lg-4', 'cfg-aside');
    expect(side).not.toHaveClass('col-xxl-3');
    expect(side.parentElement).toHaveClass('cfg-row');
    expect(side.previousElementSibling).toHaveClass('col-lg-8', 'cfg-main');
  });

  it('outline items move the cursor', async () => {
    serve(server());
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    const v = await editor();
    await user.click(within(screen.getByRole('navigation', { name: 'Outline' })).getByRole('button', { name: 'cam4' }));
    expect(v.state.selection.main.head).toBe(EXAMPLE_CONFIG.indexOf('name: cam4'));
  });

  it('Save opens the review, which sends nothing; Apply sends PUT application/yaml with If-Match', async () => {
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
    expect(screen.getByText('Unsaved changes in stream cam4')).toBeInTheDocument();
    const review = screen.getByRole('dialog', { name: 'Review the save' });
    expect(review).toHaveTextContent('Nothing is sent until you press Apply.');
    expect(within(review).getByRole('heading', { name: 'What changes' }).nextElementSibling).toHaveTextContent(
      'stream cam4',
    );
    expect(within(review).getByText('Loaded')).toBeInTheDocument();
    expect(within(review).getByText('Yours')).toBeInTheDocument();
    // The review shows what is sent: both sides read-only.
    await waitFor(() => expect(review.querySelector('[aria-label="Yours"]')).not.toBeNull(), CM_TIMEOUT);
    expect(review.querySelector('[aria-label="Yours"]')).toHaveAttribute('contenteditable', 'false');
    expect(puts(calls)).toHaveLength(0);

    await user.click(applyButton());
    await screen.findByRole('region', { name: 'Applied' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(puts(calls)).toHaveLength(1);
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
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    expect(await screen.findByText('Applied: 1 stream changed.')).toBeInTheDocument();
  });

  it('Save with no change says Nothing to save. and opens nothing', async () => {
    const { calls } = serve(server());
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editor();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Nothing to save.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(puts(calls)).toHaveLength(0);
    // An edit clears the notice.
    setText(await editor(), EDITED);
    expect(screen.queryByText('Nothing to save.')).toBeNull();
  });

  it('Back to edit closes the review and leaves the draft as it was', async () => {
    const { calls } = serve(server());
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editAndReview(user);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Back to edit' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await editor()).state.doc.toString()).toBe(EDITED);
    expect(screen.getByText('Unsaved changes in stream cam4')).toBeInTheDocument();
    expect(puts(calls)).toHaveLength(0);
    // Focus is back on Save, which opened the review.
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
  });

  it('Discard changes takes the loaded text back', async () => {
    serve(server());
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    const v = await editor();
    setText(v, EDITED);
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(v.state.doc.toString()).toBe(EXAMPLE_CONFIG);
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
  });

  it("a draft over the server's limit is not saved: the check says why, and an edit clears it", async () => {
    const { calls } = serve(server());
    const user = userEvent.setup();
    // A draft of 4 MiB takes CodeMirror many seconds; the server's own limit is pinned by the file test below.
    const max = new TextEncoder().encode(EXAMPLE_CONFIG).length + 100;
    renderUi(<ConfigEditor maxBytes={max} />);
    const v = await editor();
    const text = (over: number) => `${EXAMPLE_CONFIG}#${'é'.repeat(49)}${'x'.repeat(over)}\n`;
    // At the limit, counted in bytes and not in characters, it goes on to the review.
    setText(v, text(0));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Back to edit' }));
    setText(v, text(1));
    const n = max + 1;
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const alert = screen.getByRole('alert');
    // Both round to the same size, so the check gives the exact bytes.
    expect(alert).toHaveTextContent(
      `Not saved: The config is ${n.toLocaleString('en-US')} bytes, and the server takes at most ${max.toLocaleString('en-US')} bytes.`,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(puts(calls)).toHaveLength(0);
    setText(v, EDITED);
    expect(screen.queryByRole('alert')).toBeNull();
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
    await user.click(applyButton());

    const dialog = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    expect(dialog).toHaveTextContent('your edits are kept');
    expect(within(dialog).getByRole('button', { name: 'Discard my edits and reload' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Merge with the stored config' }));

    // The stored text on the left, mine on the right and editable to merge; nothing applied on its own.
    const merge = await screen.findByRole('dialog', { name: 'Merge with the stored config' });
    expect(await within(merge).findByText('Stored now')).toBeInTheDocument();
    expect(within(merge).getByRole('note')).toHaveTextContent(
      'Anything on the left that is not on the right is undone',
    );
    await waitFor(() => expect(merge.querySelector('[aria-label="Yours"]')).not.toBeNull(), CM_TIMEOUT);
    expect(merge.querySelector('[aria-label="Yours"]')).toHaveAttribute('contenteditable', 'true');
    expect(puts(calls)).toHaveLength(1);
    await user.click(applyButton());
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
    await user.click(applyButton());
    await user.click(await screen.findByRole('button', { name: 'Discard my edits and reload' }));
    await waitFor(async () => expect((await editor()).state.doc.toString()).toBe(s.text), CM_TIMEOUT);
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
  });

  it('409 config_changed offers Reload from disk with a confirm', async () => {
    const s = server();
    s.put = () =>
      json(409, { error: { code: 'config_changed', message: 'the config file changed on disk; reload first' } });
    const { calls } = serve(s);
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editAndReview(user);
    await user.click(applyButton());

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
    // Save is off while the server takes no edit, with the reason beside it.
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' }).previousElementSibling).toHaveTextContent(
      'Reload from disk first: the file on the server changed.',
    );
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
    await user.click(applyButton());

    // Back in the editor: the review is closed, the errors listed, their lines marked.
    const alert = await screen.findByRole('alert');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() =>
      expect([...document.querySelectorAll('.cm-refusedLine')].map((l) => l.textContent)).toContain('  - name: cam4'),
    );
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
    await user.click(applyButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('mapping values are not allowed');
    expect(screen.queryByRole('dialog')).toBeNull();
    // Any other failure stays in the review, to try again.
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(applyButton());
    expect(await within(screen.getByRole('dialog')).findByText('internal error')).toBeInTheDocument();
  });

  it('Esc and the cross are ignored while Apply is in flight, so its failure is not hidden', async () => {
    const s = server();
    let answer: (r: Response) => void = () => {};
    // The PUT answers only when the test says so.
    const { calls } = mockFetch((url, init) => {
      const path = new URL(url).pathname;
      const method = init.method ?? 'GET';
      if (path === '/api/v1/config' && method === 'GET') return yaml(s.text, s.etag);
      if (path === '/api/v1/config' && method === 'PUT')
        return new Promise<Response>((resolve) => {
          answer = resolve;
        });
      if (path === '/api/v1/config/status') return json(200, s.status);
      return json(404, { error: { code: 'not_found', message: 'not found' } });
    });
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    await editAndReview(user);
    await user.click(applyButton());
    const review = screen.getByRole('dialog', { name: 'Review the save' });
    expect(within(review).getByRole('button', { name: 'Applying…' })).toBeInTheDocument();
    await user.click(within(review).getByRole('button', { name: 'Close' }));
    review.dispatchEvent(new Event('cancel', { cancelable: true }));
    await user.click(within(review).getByRole('button', { name: 'Back to edit' }));
    expect(screen.getByRole('dialog', { name: 'Review the save' })).toBeInTheDocument();
    await act(async () => {
      answer(json(500, { error: { code: 'internal', message: 'internal error' } }));
    });
    expect(await within(screen.getByRole('dialog')).findByText('internal error')).toBeInTheDocument();
    expect(puts(calls)).toHaveLength(1);
    // Once Apply has failed, the review closes again.
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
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
    await user.click(applyButton());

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

  it('the subtitle says what is masked, and no more', async () => {
    serve(server());
    renderUi(<ConfigEditor />);
    await editor();
    const card = screen.getByRole('textbox', { name: 'Config YAML' }).closest('.card') as HTMLElement;
    expect(card.querySelector('.card-subtitle')).toHaveTextContent(
      /^The server's whole config in one document, as the server sends it: what it masks shows as xxxxx\.$/,
    );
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
    // Both servers' ways: v2.0.1 masks the password hashes, an older one sends them as they are.
    expect(panel).toHaveTextContent(
      "sessions.token_secret, a user's password hash, any value under a key named secret",
    );
    expect(panel).toHaveTextContent(
      "The server keeps a password hash shown as xxxxx by the user's name, and refuses one under a new or changed name: set that user's password again.",
    );
    expect(panel).toHaveTextContent(
      'A server older than v2.0.1 shows the password hashes as they are: they are hashes, not passwords.',
    );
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
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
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

  it('the side tabs are card-header tabs (nav-tabs card-header-tabs) and ?tab still picks the panel', async () => {
    serve(server());
    renderUi(<ConfigEditor />, { path: '/config?tab=secrets' });
    await editor();
    const list = screen.getByRole('tablist', { name: 'Config tools' });
    expect(list).toHaveClass('nav', 'nav-tabs', 'card-header-tabs');
    expect(list.parentElement).toHaveClass('card-header');
    expect(list.closest('.card')).not.toBeNull();
    expect(screen.getByRole('tab', { name: 'Secrets' })).toHaveAttribute('aria-selected', 'true');
    // The editor is a card too: its toolbar in the header, the status in the footer.
    const card = screen.getByRole('region', { name: 'Config YAML' });
    expect(within(card).getByRole('button', { name: 'Save' }).closest('.card-header')).not.toBeNull();
    expect(within(card).getByText('No unsaved changes').closest('.card-footer')).not.toBeNull();
  });

  it('?tab=templates&t=cams opens Templates with the cursor on cams, leaving the focus alone', async () => {
    serve(server());
    renderUi(<ConfigEditor />, { path: '/config?tab=templates&t=cams', strict: true });
    const v = await editor();
    expect(screen.getByRole('tab', { name: 'Templates' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(v.state.selection.main.head).toBe(EXAMPLE_CONFIG.indexOf('name: cams')));
    expect(v.hasFocus).toBe(false);
    expect(screen.queryByText(/has no template named/)).toBeNull();
    // A later edit does not jump again.
    act(() => v.dispatch({ selection: { anchor: 0 } }));
    setText(v, EDITED);
    expect(v.state.selection.main.head).not.toBe(EDITED.indexOf('name: cams'));
  });

  it('?section=sessions puts the cursor on the sessions section, leaving the focus alone', async () => {
    serve(server());
    renderUi(<ConfigEditor />, { path: '/config?section=sessions', strict: true });
    const v = await editor();
    expect(screen.getByRole('tab', { name: 'Outline' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(v.state.selection.main.head).toBe(EXAMPLE_CONFIG.indexOf('sessions:')));
    expect(v.hasFocus).toBe(false);
    expect(screen.queryByText(/has no .* section/)).toBeNull();
  });

  it('?section= naming no section in the text says so in the outline', async () => {
    serve(server());
    renderUi(<ConfigEditor />, { path: '/config?section=webhooks' });
    await editor();
    const note = await screen.findByText(/This config has no/);
    expect(note.closest('[role="status"]')).toHaveTextContent(
      'This config has no webhooks section yet. Add a top-level webhooks: section here, then Apply.',
    );
  });

  it('?t= naming no template in the text says so', async () => {
    serve(server());
    renderUi(<ConfigEditor />, { path: '/config?tab=templates&t=gone' });
    await editor();
    expect(await screen.findByText(/This config has no template named/)).toHaveTextContent('gone');
  });

  it('Templates says how many streams use each, from GET /streams', async () => {
    const s = server();
    mockFetch((url, init) => {
      const path = new URL(url).pathname;
      if (path === '/api/v1/streams')
        return json(200, {
          streams: [{ name: 'cam1', template: 'cams' }, { name: 'cam2', template: 'cams' }, { name: 'lobby' }],
          runtime: [{ name: 'live-a', template: 'cams', since: '2026-12-07T00:00:00Z' }],
        });
      if (path === '/api/v1/config' && (init.method ?? 'GET') === 'GET') return yaml(s.text, s.etag);
      if (path === '/api/v1/config/status') return json(200, s.status);
      return json(404, { error: { code: 'not_found', message: 'not found' } });
    });
    renderUi(<ConfigEditor />, { path: '/config?tab=templates' });
    await editor();
    const list = screen.getByRole('list', { name: 'Templates in this config' });
    expect(await within(list).findByText('used by 3 streams, 1 of them runtime')).toBeInTheDocument();
  });

  it('Open a file… puts the file in the draft, sending nothing; with edits open it asks first', async () => {
    const { calls } = serve(server());
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    const v = await editor();
    const input = screen.getByLabelText('Config file to open') as HTMLInputElement;
    expect(input).toHaveAttribute('accept', '.yaml,.yml,application/yaml,text/yaml');
    const fromFile = EXAMPLE_CONFIG.replace('level: info', 'level: debug');
    await user.upload(input, new File([fromFile.replace(/\n/g, '\r\n')], 'config.yaml', { type: 'application/yaml' }));
    // Line ends are the editor's own, and the draft is unsaved until Save and Apply.
    await waitFor(() => expect(v.state.doc.toString()).toBe(fromFile));
    expect(screen.getByText(/^Unsaved changes in/)).toBeInTheDocument();
    expect(
      screen.getByText('The file is in the editor. Nothing is sent until you save and apply.'),
    ).toBeInTheDocument();
    expect(puts(calls)).toHaveLength(0);

    // With edits open, another file asks before it replaces them; Cancel keeps them.
    setText(v, EDITED);
    await user.upload(input, new File([EXAMPLE_CONFIG], 'other.yaml'));
    const ask = await screen.findByRole('dialog', { name: 'Replace your edits with the file?' });
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(v.state.doc.toString()).toBe(EDITED);
    await user.upload(input, new File([fromFile], 'other.yaml'));
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Replace your edits with the file?' })).getByRole('button', {
        name: 'Replace with the file',
      }),
    );
    expect(v.state.doc.toString()).toBe(fromFile);
    expect(calls.filter((c) => c.init.method === 'PUT')).toHaveLength(0);
  });

  it("a file over the server's 4 MiB is not opened", async () => {
    serve(server());
    const user = userEvent.setup();
    renderUi(<ConfigEditor />);
    const v = await editor();
    const big = new File(['x'], 'big.yaml');
    Object.defineProperty(big, 'size', { value: MAX_CONFIG_BYTES + 1 });
    await user.upload(screen.getByLabelText('Config file to open'), big);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Not saved: The file is 4,194,305 bytes, and the server takes at most 4,194,304 bytes.',
    );
    expect(v.state.doc.toString()).toBe(EXAMPLE_CONFIG);
  });

  it('the Config page loads the editor lazily', async () => {
    serve(server());
    renderUi(<Config />);
    expect(screen.getByRole('heading', { level: 1, name: 'Config' })).toBeInTheDocument();
    // Tabler's page header: the Admin pretitle over the title.
    expect(screen.getByText('Admin')).toHaveClass('page-pretitle');
    expect((await editor()).state.doc.toString()).toBe(EXAMPLE_CONFIG);
  });
});
