import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../api/session';
import { NAME_RULE } from '../features/streams/actions';
import { json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { status } from '../test/streams';
import { cleanNew, StreamNew } from './StreamNew';

afterEach(() => signOut('user'));

const notFound = () => json(404, { error: { code: 'not_found', message: 'no such stream' } });

/** A server where name GET and status answer as given, and PUT creates. */
function server(o: { stream?: boolean; status?: boolean } = {}) {
  return mockFetch((url, init) => {
    const path = new URL(url).pathname;
    if (init.method === 'PUT')
      return json(201, { stream: JSON.parse(String(init.body)), applied: 'created' }, { ETag: '"n1"' });
    if (path.endsWith('/status')) return o.status ? json(200, status('cam1', { runtime: true })) : notFound();
    return o.stream ? json(200, { name: 'cam1' }, { ETag: '"e1"' }) : notFound();
  });
}

async function nameIt(n: string) {
  const u = userEvent.setup();
  await u.type(screen.getByRole('textbox', { name: 'Name' }), n);
  await u.click(screen.getByRole('button', { name: 'Create stream' }));
  return u;
}

describe('StreamNew', () => {
  it('a configured name (GET 200) → "A stream named cam1 exists" without PUT', async () => {
    await signInAs('editor');
    const { calls } = server({ stream: true });
    renderUi(<StreamNew />, { path: '/new-stream' });
    await nameIt('cam1');
    expect(await screen.findByRole('alert')).toHaveTextContent('A stream named cam1 exists.');
    expect(screen.getByRole('link', { name: 'Open cam1' })).toHaveAttribute('href', '/streams/cam1');
    expect(calls.some((c) => c.init.method === 'PUT')).toBe(false);
  });

  it('a runtime name (GET 404, status 200) → "A runtime stream named cams-cam1 is running: use Make permanent on it."', async () => {
    await signInAs('editor');
    const { calls } = server({ status: true });
    renderUi(<StreamNew />, { path: '/new-stream' });
    await nameIt('cams-cam1');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A runtime stream named cams-cam1 is running: use Make permanent on it.',
    );
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual([
      '/api/v1/streams/cams-cam1',
      '/api/v1/streams/cams-cam1/status',
    ]);
  });

  it('"con", "lpt3" and "Cam" refused before any request', async () => {
    await signInAs('editor');
    const { calls } = server();
    renderUi(<StreamNew />, { path: '/new-stream' });
    const u = userEvent.setup();
    const name = screen.getByRole('textbox', { name: 'Name' });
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
    expect(calls).toHaveLength(0);
  });

  it('?input=<url> prefills the first input', async () => {
    await signInAs('editor');
    const { calls } = server();
    const { history } = renderUi(<StreamNew />, { path: '/new-stream?input=movies%3A%2F%2Fclips%2Fa.mp4' });
    expect(screen.getByRole('textbox', { name: 'Input 1 URL' })).toHaveValue('movies://clips/a.mp4');
    // The query leaves the address once read, with no '?' left behind.
    expect(history.at(-1)).toBe('/new-stream');
    await nameIt('cam1');
    await waitFor(() => expect(history.at(-1)).toBe('/streams/cam1'));
    const put = calls.find((c) => c.init.method === 'PUT');
    expect(put?.init.headers && new Headers(put.init.headers).get('If-Match')).toBeNull();
    expect(JSON.parse(String(put?.init.body))).toEqual({ name: 'cam1', inputs: [{ url: 'movies://clips/a.mp4' }] });
    expect(await screen.findByText('Saved: applied as created')).toBeInTheDocument();
  });

  it('a 422 lists its errors and marks the Inputs group', async () => {
    await signInAs('editor');
    mockFetch((_url, init) =>
      init.method === 'PUT'
        ? json(422, {
            error: {
              code: 'invalid_config',
              message: 'the config is invalid',
              errors: ['streams[3] (cam1): line 9: inputs: 0 inputs, want 1 to 8'],
            },
          })
        : notFound(),
    );
    renderUi(<StreamNew />, { path: '/new-stream' });
    await nameIt('cam1');
    expect(await screen.findByRole('alert')).toHaveTextContent('inputs: 0 inputs, want 1 to 8');
    expect(screen.getByRole('group', { name: /Inputs/ })).toHaveAttribute('data-invalid', 'true');
  });

  it("with a template, ticking an output warns that the template's protection is replaced", async () => {
    await signInAs('editor');
    server();
    renderUi(<StreamNew />, { path: '/new-stream' });
    const u = userEvent.setup();
    const hint = /Writing outputs replaces template cams's outputs, its play token and SRT passphrase included/;
    await u.click(screen.getByRole('checkbox', { name: 'HLS' }));
    // No template: nothing to replace.
    expect(screen.queryByText(hint)).toBeNull();
    await u.type(screen.getByRole('textbox', { name: 'Template' }), 'cams');
    expect(screen.getByText(hint)).toBeInTheDocument();
    await u.click(screen.getByRole('checkbox', { name: 'HLS' }));
    // Unticked, outputs is still written, as {}: the off value, which also replaces the template's.
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it('cleanNew drops input rows with no URL', () => {
    expect(cleanNew({ name: 'a', inputs: [{ url: ' ' }] })).toEqual({ name: 'a' });
    expect(cleanNew({ name: 'a', inputs: [{ url: '' }, { url: 'srt://x' }] })).toEqual({
      name: 'a',
      inputs: [{ url: 'srt://x' }],
    });
  });
});
