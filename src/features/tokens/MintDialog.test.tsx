import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { formatDateTime } from '../../ui/format';
import { MintDialog } from './MintDialog';

const TOKEN = '1796123600.viewer-7.SECRETSIGNATUREvalue';
const EXPIRES = '2026-12-07T11:00:00Z';
const ENDPOINTS = { http: 8080, rtmp: 19350, rtmp_app: 'live', srt: 9999, srt_app: 'live' };

afterEach(() => signOut('user'));

/** The dialog behind an Open button, as a page uses it. */
function Harness({ stream }: { stream?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <MintDialog open={open} onClose={() => setOpen(false)} {...(stream === undefined ? {} : { stream })} />
    </>
  );
}

function okMint() {
  return mockFetch(() => json(200, { token: TOKEN, expires_at: EXPIRES }));
}

const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));

describe('MintDialog', () => {
  it('editor: play or publish, ttl 3600 default, id optional', async () => {
    await signInAs('editor', undefined, { streams: null, endpoints: ENDPOINTS });
    const { calls } = okMint();
    const user = userEvent.setup();
    renderUi(<MintDialog open onClose={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'Mint a token' });
    expect(within(dialog).getByRole('radio', { name: 'Play' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: /Publish/ })).not.toBeChecked();
    expect(within(dialog).getByLabelText('Lifetime (seconds)')).toHaveValue(3600);
    expect(within(dialog).getByLabelText('ID (optional)')).not.toBeRequired();
    await user.type(within(dialog).getByRole('textbox', { name: 'Stream' }), 'cam1');
    await user.click(within(dialog).getByRole('button', { name: 'Mint' }));
    await screen.findByText(TOKEN);
    expect(calls[0]?.url).toBe('http://10.0.0.5:8081/api/v1/streams/cam1/token');
    expect(bodyOf(calls[0]?.init)).toEqual({ action: 'play', ttl_sec: 3600 });
  });

  it('editor: a publish token with an id', async () => {
    await signInAs('editor', undefined, { streams: null, endpoints: ENDPOINTS });
    const { calls } = okMint();
    const user = userEvent.setup();
    renderUi(<MintDialog open onClose={() => {}} stream="studio" />);
    expect(screen.getByRole('textbox', { name: 'Stream' })).toHaveValue('studio');
    await user.click(screen.getByRole('radio', { name: /Publish/ }));
    const ttl = screen.getByLabelText('Lifetime (seconds)');
    await user.clear(ttl);
    await user.type(ttl, '86400');
    await user.type(screen.getByLabelText('ID (optional)'), 'cam-1');
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    await screen.findByText(TOKEN);
    expect(bodyOf(calls[0]?.init)).toEqual({ action: 'publish', ttl_sec: 86400, id: 'cam-1' });
    expect(
      screen.getByText(
        `Copy it now: it won't be shown again. Anyone with it can publish studio until ${formatDateTime(EXPIRES)}.`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(`rtmp://10.0.0.5:19350/live/studio?token=${TOKEN}`)).toBeInTheDocument();
    expect(screen.getByText(`srt://10.0.0.5:9999?streamid=publish:live/studio?token=${TOKEN}`)).toBeInTheDocument();
    expect(screen.queryByText(/\/hls\/index\.m3u8/)).toBeNull();
  });

  it('refuses a bad lifetime, id or name before any request', async () => {
    await signInAs('editor', undefined, { streams: null, endpoints: ENDPOINTS });
    const { calls } = okMint();
    const user = userEvent.setup();
    renderUi(<MintDialog open onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    expect(screen.getByText('Name the stream.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Stream' })).toHaveFocus();
    await user.type(screen.getByRole('textbox', { name: 'Stream' }), 'Cam 1');
    const ttl = screen.getByLabelText('Lifetime (seconds)');
    await user.clear(ttl);
    await user.type(ttl, '90000');
    await user.type(screen.getByLabelText('ID (optional)'), 'a b');
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    expect(screen.getByText(/A stream name is/)).toBeInTheDocument();
    expect(screen.getByText('The lifetime is 1 to 86400 seconds.')).toBeInTheDocument();
    expect(screen.getByText('An ID is 1 to 64 of A-Z, a-z, 0-9, _ and -.')).toBeInTheDocument();
    expect(screen.getByLabelText('ID (optional)')).toHaveAttribute('aria-invalid', 'true');
    expect(calls).toHaveLength(0);
  });

  it('an editor with me.streams gets a select of them', async () => {
    await signInAs('editor', undefined, { streams: ['cam1', 'cam2'], endpoints: ENDPOINTS });
    const { calls } = okMint();
    const user = userEvent.setup();
    renderUi(<MintDialog open onClose={() => {}} stream="cam2" />);
    const select = screen.getByRole('combobox', { name: 'Stream' });
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['cam1', 'cam2']);
    expect(select).toHaveValue('cam2');
    expect(screen.getByRole('radio', { name: /Publish/ })).toBeInTheDocument();
    await user.selectOptions(select, 'cam1');
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    await screen.findByText(TOKEN);
    expect(calls[0]?.url).toBe('http://10.0.0.5:8081/api/v1/streams/cam1/token');
  });

  it("a stream outside the editor's me.streams is named, never swapped for another", async () => {
    await signInAs('editor', undefined, { streams: ['cam1', 'cam2'], endpoints: ENDPOINTS });
    const { calls } = okMint();
    const user = userEvent.setup();
    renderUi(<MintDialog open onClose={() => {}} stream="cam9" />);
    const select = screen.getByRole('combobox', { name: 'Stream' });
    expect(select).toHaveValue('');
    expect(select).toHaveAccessibleDescription(
      "You can't mint for cam9: it isn't one of your streams. Choose one of yours.",
    );
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    expect(screen.getByText('Choose a stream.')).toBeInTheDocument();
    expect(select).toHaveFocus();
    expect(calls).toHaveLength(0);
    await user.selectOptions(select, 'cam2');
    expect(within(select).queryByRole('option', { name: 'Choose a stream' })).toBeNull();
    // Once a stream of the list is chosen, the hint about cam9 is gone.
    expect(screen.queryByText(/You can't mint for cam9/)).toBeNull();
    expect(select).not.toHaveAccessibleDescription(/cam9/);
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    await screen.findByText(TOKEN);
    expect(calls[0]?.url).toBe('http://10.0.0.5:8081/api/v1/streams/cam2/token');
  });

  it("given the stream's outputs, the play URLs are only those; for another stream, every output", async () => {
    await signInAs('editor', undefined, { streams: null, endpoints: ENDPOINTS });
    okMint();
    const user = userEvent.setup();
    const { unmount } = renderUi(<MintDialog open onClose={() => {}} stream="cam1" outputs={['hls']} />);
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    await screen.findByText(TOKEN);
    expect(screen.getByText(`http://10.0.0.5:8080/live/cam1/cmaf/master.m3u8?token=${TOKEN}`)).toBeInTheDocument();
    expect(screen.queryByText(/^srt:|^rtmp:|\/cmaf\/index\.mpd|stream\.ts/)).toBeNull();
    unmount();

    renderUi(<MintDialog open onClose={() => {}} stream="cam1" outputs={['hls']} />);
    const name = screen.getByRole('textbox', { name: 'Stream' });
    await user.clear(name);
    await user.type(name, 'cam2');
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    await screen.findByText(TOKEN);
    expect(screen.getByText(`srt://10.0.0.5:9999?streamid=live/cam2?token=${TOKEN}`)).toBeInTheDocument();
  });

  it('a stream whose outputs are all off says so', async () => {
    await signInAs('editor', undefined, { streams: null, endpoints: ENDPOINTS });
    okMint();
    const user = userEvent.setup();
    renderUi(<MintDialog open onClose={() => {}} stream="cam1" outputs={[]} />);
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    expect(await screen.findByText('Every output of cam1 is off, so it plays nowhere yet.')).toBeInTheDocument();
  });

  it('token role: no publish, select of me.streams when set, free text otherwise', async () => {
    await signInAs('token', undefined, { streams: ['cam1', 'cam2'], endpoints: ENDPOINTS });
    const first = renderUi(<MintDialog open onClose={() => {}} />);
    expect(screen.queryByRole('radio', { name: /Publish/ })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Stream' })).toHaveValue('cam1');
    first.unmount();
    signOut('user');

    await signInAs('token', undefined, { streams: null, endpoints: ENDPOINTS });
    renderUi(<MintDialog open onClose={() => {}} />);
    expect(screen.queryByRole('radio', { name: /Publish/ })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Stream' })).toHaveValue('');
  });

  it("the result shows the token once with R-CN9's warning, URLs and Copy", async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    okMint();
    const user = userEvent.setup();
    renderUi(<MintDialog open onClose={() => {}} stream="cam1" />);
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    expect(await screen.findByText(TOKEN)).toBeInTheDocument();
    expect(screen.getAllByText(TOKEN)).toHaveLength(1);
    expect(
      screen.getByText(
        `Copy it now: it won't be shown again. Anyone with it can play cam1 until ${formatDateTime(EXPIRES)}.`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(`http://10.0.0.5:8080/live/cam1/hls/index.m3u8?token=${TOKEN}`)).toBeInTheDocument();
    expect(screen.getByText(`srt://10.0.0.5:9999?streamid=live/cam1?token=${TOKEN}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy token' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy the HLS (TS) URL' })).toBeInTheDocument();
    // The form is gone: one token per mint.
    expect(screen.queryByRole('button', { name: 'Mint' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Mint another' }));
    expect(screen.queryByText(TOKEN)).toBeNull();
    expect(screen.getByRole('button', { name: 'Mint' })).toBeInTheDocument();
  });

  it('Copy writes the token to the clipboard in a secure context', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    okMint();
    const write = vi.fn(async () => {});
    // userEvent.setup() would install its own clipboard, so clicks are plain here.
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } });
    try {
      renderUi(<MintDialog open onClose={() => {}} stream="cam1" />);
      screen.getByRole('button', { name: 'Mint' }).click();
      (await screen.findByRole('button', { name: 'Copy token' })).click();
      await waitFor(() => expect(write).toHaveBeenCalledWith(TOKEN));
      screen.getByRole('button', { name: 'Copy the RTMP URL' }).click();
      await waitFor(() => expect(write).toHaveBeenCalledWith(`rtmp://10.0.0.5:19350/live/cam1?token=${TOKEN}`));
    } finally {
      Reflect.deleteProperty(window, 'isSecureContext');
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('MintDialog clears the token on close', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    okMint();
    const user = userEvent.setup();
    const { client } = renderUi(<Harness stream="cam1" />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    await screen.findByText(TOKEN);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.innerHTML).not.toContain('SECRETSIGNATURE');
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('button', { name: 'Mint' })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('SECRETSIGNATURE');
    const cached = JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state.data]),
    );
    expect(cached).not.toContain('SECRETSIGNATURE');
    expect(
      JSON.stringify(
        client
          .getMutationCache()
          .getAll()
          .map((m) => m.state.data),
      ),
    ).not.toContain('SECRET');
    // Esc closes it too, and clears it the same way.
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    await screen.findByText(TOKEN);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.body.innerHTML).not.toContain('SECRETSIGNATURE');
  });

  it.each([
    [
      400,
      { code: 'bad_request', message: 'ttl_sec is over sessions.max_token_ttl_sec' },
      'The server refused the request: ttl_sec is over sessions.max_token_ttl_sec.',
    ],
    [
      403,
      { code: 'forbidden', message: 'the user may not mint a token for this stream' },
      "You can't mint for this stream.",
    ],
    [
      404,
      { code: 'not_found', message: 'no such stream' },
      'There is no stream named cam9, and no template prefix makes that name.',
    ],
    [
      409,
      { code: 'no_token_secret', message: 'sessions.token_secret is not set' },
      "This server has no token secret, so it can't mint. Set sessions.token_secret in its config.",
    ],
  ])('a %i answer explains', async (status, error, text) => {
    await signInAs('editor', undefined, { streams: null, endpoints: ENDPOINTS });
    mockFetch(() => json(status, { error }));
    const user = userEvent.setup();
    renderUi(<MintDialog open onClose={() => {}} stream="cam9" />);
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    // The form stays, to fix and mint again.
    expect(screen.getByRole('button', { name: 'Mint' })).toBeInTheDocument();
  });

  it('a 404 for a publish token names what takes one', async () => {
    await signInAs('editor', undefined, { streams: null, endpoints: ENDPOINTS });
    mockFetch(() => json(404, { error: { code: 'not_found', message: 'no such stream' } }));
    const user = userEvent.setup();
    renderUi(<MintDialog open onClose={() => {}} stream="cam9" />);
    await user.click(screen.getByRole('radio', { name: /Publish/ }));
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'cam9 takes no publish token: that needs a stream with a publish:// input, or a template prefix with publish_auth that makes the name.',
    );
  });

  it('renders nothing while closed', async () => {
    await signInAs('editor');
    const { container } = render(<MintDialog open={false} onClose={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
