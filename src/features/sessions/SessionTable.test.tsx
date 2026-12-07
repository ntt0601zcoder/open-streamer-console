import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../../api/session';
import { type FetchCall, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { filterOf, outputText, type SessionRecord, SessionTable, TEXT } from './SessionTable';

const ID1 = '5f0c0e1d9a7b4c3e8f2a6b1d0c9e8f7a';
const ID2 = '0a1b2c3d4e5f60718293a4b5c6d7e8f9';

function rec(over: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: ID1,
    direction: 'play',
    stream: 'cam1',
    served: 'cam1_720',
    output: 'rtsp',
    remote: '192.0.2.10:51234',
    secure: false,
    transport: 'tcp',
    authorized: true,
    token_id: 'viewer-7',
    token_expires_at: '2026-11-30T14:00:00Z',
    started_at: '2026-11-30T10:00:00Z',
    last_seen_at: '2026-11-30T10:05:12Z',
    bytes: 48211904,
    ...over,
  };
}

const lists = (calls: FetchCall[]) => calls.filter((c) => (c.init.method ?? 'GET') === 'GET');
const pathOf = (c: FetchCall) => new URL(c.url).pathname + new URL(c.url).search;

afterEach(() => {
  signOut('user');
});

describe('filterOf', () => {
  it('keeps what the server accepts and drops the rest', () => {
    expect(filterOf(new URLSearchParams('stream=cam1&output=hls&direction=publish'))).toEqual({
      limit: 1000,
      stream: 'cam1',
      output: 'hls',
      direction: 'publish',
    });
    expect(filterOf(new URLSearchParams('stream=Cam&output=ftp&direction=up&limit=9'))).toEqual({ limit: 1000 });
    expect(filterOf(new URLSearchParams('stream=con'))).toEqual({ limit: 1000 });
  });
});

describe('outputText', () => {
  it('names the output and how it is carried', () => {
    expect(outputText(rec())).toBe('RTSP over TCP');
    expect(outputText(rec({ output: 'rtsp', secure: true, transport: 'udp', srtp: true }))).toBe(
      'RTSPS over UDP, SRTP',
    );
    expect(outputText(rec({ output: 'rtmp', secure: true, transport: undefined }))).toBe('RTMPS');
    expect(outputText(rec({ output: 'srt', secure: true, transport: undefined }))).toBe('SRT, encrypted');
    expect(outputText(rec({ output: 'hls', secure: true, transport: undefined }))).toBe('HLS over HTTPS');
    expect(outputText(rec({ output: 'dash', secure: false, transport: undefined }))).toBe('DASH');
  });
});

describe('SessionTable', () => {
  it('the columns', async () => {
    await signInAs('viewer');
    mockFetch(() =>
      json(200, {
        sessions: [
          rec(),
          rec({
            id: ID2,
            direction: 'publish',
            served: 'live-a',
            stream: 'live-a',
            output: 'srt',
            transport: undefined,
            authorized: false,
            token_id: undefined,
            token_expires_at: undefined,
            remote: '198.51.100.4:4000',
            timeshift: true,
          }),
        ],
        total: 2,
      }),
    );
    renderUi(<SessionTable />, { path: '/sessions' });
    const table = await screen.findByRole('table', { name: 'Sessions' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers).toEqual(['Stream', 'Direction', 'Output', 'Address', 'Token', 'Started', 'Length', 'Bytes']);
    const [, first, second] = within(table).getAllByRole('row');
    expect(first).toHaveTextContent('cam1_720');
    expect(within(first as HTMLElement).getByRole('link', { name: 'cam1_720' })).toHaveAttribute(
      'href',
      '/streams/cam1',
    );
    expect(first).toHaveTextContent('Play');
    expect(first).toHaveTextContent('RTSP over TCP');
    expect(first).toHaveTextContent('192.0.2.10:51234');
    expect(first).toHaveTextContent('viewer-7');
    expect(first).toHaveTextContent('5 min');
    expect(first).toHaveTextContent('46.0 MiB');
    expect(second).toHaveTextContent('Publish');
    expect(second).toHaveTextContent('None');
    expect(second).toHaveTextContent('DVR');
    expect(screen.getByText('2 sessions')).toBeInTheDocument();
  });

  it('filters from the hash query', async () => {
    await signInAs('viewer');
    const { calls } = mockFetch(() => json(200, { sessions: [], total: 0 }));
    const { history } = renderUi(<SessionTable />, { path: '/sessions?stream=cam1&output=hls&direction=publish' });
    await screen.findByText('No session matches this filter.');
    expect(pathOf(lists(calls)[0] as FetchCall)).toBe(
      '/api/v1/sessions?stream=cam1&output=hls&direction=publish&limit=1000',
    );
    expect(screen.getByRole('textbox', { name: 'Stream' })).toHaveValue('cam1');
    expect(screen.getByRole('combobox', { name: 'Output' })).toHaveValue('hls');
    expect(screen.getByRole('combobox', { name: 'Direction' })).toHaveValue('publish');

    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Output' }), '');
    expect(history?.at(-1)).toBe('/sessions?stream=cam1&direction=publish');
    await waitFor(() =>
      expect(pathOf(lists(calls).at(-1) as FetchCall)).toBe(
        '/api/v1/sessions?stream=cam1&direction=publish&limit=1000',
      ),
    );

    // A stream name is applied on Enter, and a bad one is refused in place.
    const box = screen.getByRole('textbox', { name: 'Stream' });
    await user.clear(box);
    await user.type(box, 'Bad Name{Enter}');
    expect(box).toHaveAccessibleDescription(TEXT.badStream);
    expect(history?.at(-1)).toBe('/sessions?stream=cam1&direction=publish');
    await user.clear(box);
    await user.type(box, 'cam2{Enter}');
    expect(history?.at(-1)).toBe('/sessions?stream=cam2&direction=publish');
    expect(box).not.toHaveAttribute('aria-invalid');

    await user.click(await screen.findByRole('button', { name: 'Clear the filter' }));
    expect(history?.at(-1)).toBe('/sessions');
    expect(box).toHaveValue('');
  });

  // A thousand rows take jsdom a few seconds under a loaded full run.
  it('"Showing 1000 of 4210"', { timeout: 30_000 }, async () => {
    await signInAs('viewer');
    const many = Array.from({ length: 1000 }, (_, i) => rec({ id: i.toString(16).padStart(32, '0') }));
    mockFetch(() => json(200, { sessions: many, total: 4210 }));
    renderUi(<SessionTable />, { path: '/sessions' });
    expect(await screen.findByText('Showing 1000 of 4210', undefined, { timeout: 25_000 })).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(1001);
  });

  it('editor Kick confirms "End this session? The viewer is refused for 60 s from that address; the token stays valid." then DELETE and refetch', async () => {
    await signInAs('editor');
    let gone = false;
    const { calls } = mockFetch((_url, init) => {
      if (init.method === 'DELETE') {
        gone = true;
        return new Response(null, { status: 204 });
      }
      return json(200, gone ? { sessions: [], total: 0 } : { sessions: [rec()], total: 1 });
    });
    const user = userEvent.setup();
    renderUi(<SessionTable />, { path: '/sessions' });
    await user.click(await screen.findByRole('button', { name: 'Kick 192.0.2.10:51234 from cam1_720' }));
    const dialog = screen.getByRole('dialog', { name: 'Kick session' });
    expect(dialog).toHaveTextContent(
      'End this session? The viewer is refused for 60 s from that address; the token stays valid.',
    );
    expect(calls.filter((c) => c.init.method === 'DELETE')).toHaveLength(0);
    const gets = lists(calls).length;
    await user.click(within(dialog).getByRole('button', { name: 'End session' }));
    await screen.findByText('No one is playing or publishing right now.');
    const del = calls.find((c) => c.init.method === 'DELETE') as FetchCall;
    expect(pathOf(del)).toBe(`/api/v1/sessions/${ID1}`);
    expect(new Headers(del.init.headers).get('X-Requested-By')).toBe('open-streamer-console');
    // One read after the kick, not two.
    expect(lists(calls).length).toBe(gets + 1);
    expect(screen.getByText(TEXT.kicked)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a publisher kick says the hold covers every protocol; Cancel sends nothing', async () => {
    await signInAs('editor');
    const { calls } = mockFetch(() => json(200, { sessions: [rec({ direction: 'publish' })], total: 1 }));
    const user = userEvent.setup();
    renderUi(<SessionTable />, { path: '/sessions' });
    await user.click(await screen.findByRole('button', { name: /^Kick / }));
    const dialog = screen.getByRole('dialog', { name: 'Kick session' });
    expect(dialog).toHaveTextContent(TEXT.confirmPublish);
    expect(dialog).toHaveTextContent('Published over');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.filter((c) => c.init.method === 'DELETE')).toHaveLength(0);
  });

  it('no Kick for viewers', async () => {
    await signInAs('viewer');
    mockFetch(() => json(200, { sessions: [rec()], total: 1 }));
    renderUi(<SessionTable />, { path: '/sessions' });
    await screen.findByText('192.0.2.10:51234');
    expect(screen.queryByRole('button', { name: /Kick/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
  });

  it('a 404 on kick: "This session already ended."', async () => {
    await signInAs('editor');
    mockFetch((_url, init) =>
      init.method === 'DELETE'
        ? json(404, { error: { code: 'not_found', message: 'no such session' } })
        : json(200, { sessions: [rec()], total: 1 }),
    );
    const user = userEvent.setup();
    renderUi(<SessionTable />, { path: '/sessions' });
    await user.click(await screen.findByRole('button', { name: /^Kick / }));
    await user.click(screen.getByRole('button', { name: 'End session' }));
    expect(await screen.findByText('This session already ended.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('another refusal on kick stays in the dialog', async () => {
    await signInAs('editor');
    mockFetch((_url, init) =>
      init.method === 'DELETE'
        ? json(500, { error: { code: 'internal', message: 'kick failed' } })
        : json(200, { sessions: [rec()], total: 1 }),
    );
    const user = userEvent.setup();
    renderUi(<SessionTable />, { path: '/sessions' });
    await user.click(await screen.findByRole('button', { name: /^Kick / }));
    await user.click(screen.getByRole('button', { name: 'End session' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('kick failed');
  });

  it('a failed read shows the error with Retry, and a filter change says the new count', async () => {
    await signInAs('viewer');
    let fail = true;
    mockFetch((url) => {
      if (fail) return json(500, { error: { code: 'internal', message: 'list failed' } });
      return json(200, url.includes('output=srt') ? { sessions: [rec()], total: 1 } : { sessions: [], total: 0 });
    });
    renderUi(<SessionTable />, { path: '/sessions' });
    expect(await screen.findByRole('alert')).toHaveTextContent('list failed');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('0 sessions');
    fireEvent.change(screen.getByRole('combobox', { name: 'Output' }), { target: { value: 'srt' } });
    await screen.findByText('1 session');
    await waitFor(() => expect(document.querySelector('.toasts [role="status"]')).toHaveTextContent('1 session'));
  });
});
