import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../../api/session';
import { Sessions } from '../../pages/Sessions';
import { type FetchCall, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { countsOf, filterOf, outputText, type SessionRecord, SessionTable, TEXT } from './SessionTable';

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

  describe('the Token column', () => {
    /** The Token cell of r, as the table shows it. */
    const tokenCell = async (r: SessionRecord) => {
      await signInAs('viewer');
      mockFetch(() => json(200, { sessions: [r], total: 1 }));
      renderUi(<SessionTable />, { path: '/sessions' });
      const table = await screen.findByRole('table', { name: 'Sessions' });
      return table.querySelector('td.sess-token') as HTMLElement;
    };

    it("token_kind names the token's kind", async () => {
      const cell = await tokenCell(rec({ token_kind: 'server' }));
      expect(within(cell).getByText('viewer-7')).toHaveClass('mono');
      const kind = within(cell).getByText('Server token');
      expect(kind).toHaveClass('sess-sub');
      expect(cell).toHaveTextContent(/^viewer-7Server tokenExpires /);
    });

    it('a server token with no ID is named by its kind', async () => {
      const cell = await tokenCell(rec({ token_kind: 'server', token_id: undefined, token_expires_at: undefined }));
      expect(cell).toHaveTextContent(/^Server token$/);
    });

    it('a policy token has no ID', async () => {
      const cell = await tokenCell(rec({ token_kind: 'policy', token_id: undefined }));
      expect(cell).toHaveTextContent(/^Policy tokenExpires /);
      expect(cell).not.toHaveTextContent('Verified');
    });

    it("an older server's row keeps today's cell", async () => {
      expect(await tokenCell(rec())).toHaveTextContent(/^viewer-7Expires /);
    });

    it("an older server's token with no ID stays Verified", async () => {
      const cell = await tokenCell(rec({ token_id: undefined, token_expires_at: undefined }));
      expect(cell).toHaveTextContent(/^Verified$/);
    });

    it('a kind that comes with a later read shows', async () => {
      await signInAs('viewer');
      let r = rec();
      mockFetch(() => json(200, { sessions: [r], total: 1 }));
      const { client } = renderUi(<SessionTable />, { path: '/sessions' });
      await screen.findByText('viewer-7');
      r = rec({ token_kind: 'server' });
      await act(() => client.invalidateQueries());
      expect(await screen.findByText('Server token')).toBeInTheDocument();
    });
  });

  describe('countries (server v2.0.1)', () => {
    const LIST = {
      sessions: [
        rec({ country: 'VN' }),
        rec({ id: ID2, stream: 'cam2', served: 'cam2', country: 'DE', remote: '198.51.100.4:4000' }),
        rec({ id: ID2.replace('0', 'f'), stream: 'cam3', served: 'cam3', remote: '10.0.0.7:1' }),
      ],
      total: 3,
    };
    const shown = () =>
      within(screen.getByRole('table'))
        .getAllByRole('row')
        .slice(1)
        .map((tr) => tr.querySelector('.sess-country')?.textContent);

    it('a column by name, and a filter kept in the address, over what is listed', async () => {
      await signInAs('viewer');
      const { calls } = mockFetch(() => json(200, LIST));
      const { history } = renderUi(<SessionTable />, { path: '/sessions?output=rtsp' });
      await screen.findByRole('table', { name: 'Sessions' });
      expect(screen.getByRole('columnheader', { name: 'Country' })).toBeInTheDocument();
      expect(shown()).toEqual(['Vietnam', 'Germany', 'Unknown']);
      const filter = screen.getByRole('combobox', { name: 'Country' });
      expect([...filter.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
        'All countries',
        'Germany',
        'Vietnam',
      ]);
      await userEvent.selectOptions(filter, 'Vietnam');
      expect(shown()).toEqual(['Vietnam']);
      expect(history.at(-1)).toBe('/sessions?output=rtsp&country=VN');
      expect(screen.getByText('Showing 1 of 3', { selector: '.toolbar-count' })).toBeInTheDocument();
      // The cards count what is shown, and the server is asked nothing it does not know.
      const playing = screen.getByText('Playing').closest('dl') as HTMLElement;
      expect(playing).toHaveTextContent('Playing1');
      expect(screen.queryByText(/Only the/)).toBeNull();
      expect(calls.every((c) => !c.url.includes('country'))).toBe(true);
    });

    it('an address filters it; none found can be cleared, and a list cut short says so', async () => {
      await signInAs('viewer');
      mockFetch(() => json(200, { ...LIST, total: 4210 }));
      const { history } = renderUi(<SessionTable />, { path: '/sessions?country=fr' });
      expect(await screen.findByText('No session matches this filter.')).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Country' })).toHaveValue('FR');
      expect(
        screen.getByText('Only the 3 sessions listed are searched for a country, of 4,210 in all.'),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Clear the filter' }));
      expect(shown()).toHaveLength(3);
      expect(history.at(-1)).toBe('/sessions');
    });

    it("the stream page's table has it too, without touching the address; the kick names it", async () => {
      await signInAs('editor');
      mockFetch(() => json(200, LIST));
      const { history } = renderUi(<SessionTable stream="cam1" />, { path: '/streams/cam1' });
      await screen.findByRole('table', { name: 'Sessions of cam1' });
      await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Country' }), 'Germany');
      expect(shown()).toEqual(['Germany']);
      expect(history).toEqual(['/streams/cam1']);
      await userEvent.click(screen.getByRole('button', { name: /^Kick / }));
      expect(screen.getByRole('dialog')).toHaveTextContent('CountryGermany');
    });

    it('a country that comes with a later read shows', async () => {
      await signInAs('viewer');
      let first = rec({ bytes: 1 });
      const other = LIST.sessions[1];
      mockFetch(() => json(200, { sessions: [first, other], total: 2 }));
      const { client } = renderUi(<SessionTable />, { path: '/sessions' });
      await screen.findByRole('table', { name: 'Sessions' });
      expect(shown()).toEqual(['Unknown', 'Germany']);
      first = { ...first, country: 'VN' };
      await act(() => client.invalidateQueries());
      await waitFor(() => expect(shown()).toEqual(['Vietnam', 'Germany']));
    });

    it('without a country in the list there is no column and no filter', async () => {
      await signInAs('viewer');
      mockFetch(() => json(200, { sessions: [rec()], total: 1 }));
      renderUi(<SessionTable />, { path: '/sessions' });
      await screen.findByRole('table', { name: 'Sessions' });
      expect(screen.queryByRole('columnheader', { name: 'Country' })).toBeNull();
      expect(screen.queryByRole('combobox', { name: 'Country' })).toBeNull();
    });
  });

  it('the table sits in a card with the filters in its header', async () => {
    await signInAs('viewer');
    mockFetch(() => json(200, { sessions: [rec()], total: 1 }));
    renderUi(<SessionTable />, { path: '/sessions' });
    const table = await screen.findByRole('table', { name: 'Sessions' });
    expect(table).toHaveClass('table-sm', 'card-table');
    const card = table.closest('.card') as HTMLElement;
    expect(card).not.toBeNull();
    // Flush: the table runs to the card's edges, with no card-body around it.
    expect(table.closest('.card-body')).toBeNull();
    const header = card.querySelector(':scope > .card-header') as HTMLElement;
    expect(header).toHaveClass('toolbar');
    expect(within(header).getByRole('textbox', { name: 'Stream' })).toBeInTheDocument();
    expect(within(header).getByRole('combobox', { name: 'Output' })).toHaveClass('input');
    expect(within(header).getByRole('combobox', { name: 'Direction' })).toHaveClass('input');
    expect(within(header).getByText('1 session')).toBeInTheDocument();
  });

  it('while the first read runs, five placeholder rows stand in, busy, hidden from screen readers', async () => {
    await signInAs('viewer');
    let answer: (r: Response) => void = () => {};
    mockFetch(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    renderUi(<SessionTable />, { path: '/sessions' });
    const busy = await screen.findByText('Reading the sessions…');
    expect(busy.closest('[aria-busy="true"]')).not.toBeNull();
    const ghosts = document.querySelectorAll('tr.sess-ghost');
    expect(ghosts).toHaveLength(5);
    for (const g of ghosts) expect(g.closest('[aria-hidden="true"]')).not.toBeNull();
    await act(async () => answer(json(200, { sessions: [rec()], total: 1 })));
    expect(await screen.findByRole('table', { name: 'Sessions' })).toBeInTheDocument();
    expect(document.querySelectorAll('tr.sess-ghost')).toHaveLength(0);
    expect(screen.queryByText('Reading the sessions…')).toBeNull();
  });

  it('counts: play, publish and each output, from the list read', async () => {
    await signInAs('viewer');
    mockFetch(() =>
      json(200, {
        sessions: [
          rec(),
          rec({ id: ID2, output: 'hls', transport: undefined }),
          rec({ id: 'c'.repeat(32), output: 'hls', transport: undefined }),
          rec({ id: 'd'.repeat(32), direction: 'publish', output: 'srt', transport: undefined }),
        ],
        total: 4,
      }),
    );
    renderUi(<SessionTable />, { path: '/sessions' });
    const counts = await screen.findByRole('region', { name: 'Session counts' });
    const value = (label: string) =>
      within(counts).getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;
    await waitFor(() => expect(value('Playing')).toBe('3'));
    expect(value('Publishing')).toBe('1');
    expect(value('HLS')).toBe('2');
    expect(value('RTSP')).toBe('1');
    expect(value('SRT')).toBe('1');
    expect(value('DASH')).toBe('0');
    expect(value('HTTP-TS')).toBe('0');
    expect(value('RTMP')).toBe('0');
    expect(counts).not.toHaveTextContent('Counted from');
  });

  it('counts past the first 1000 say they are partial', () => {
    const c = countsOf({ sessions: [rec(), rec({ direction: 'publish', output: 'rtmp' })], total: 4210 });
    expect(c).toEqual({
      play: 1,
      publish: 1,
      outputs: { hls: 0, dash: 0, httpts: 0, rtmp: 1, rtsp: 1, srt: 0 },
      partial: true,
    });
    expect(countsOf({ sessions: [rec()], total: 1 }).partial).toBe(false);
  });

  it('with stream, the stream filter is fixed and hidden, and the URL is not written', async () => {
    await signInAs('viewer');
    const { calls } = mockFetch((url) =>
      json(200, url.includes('output=') ? { sessions: [], total: 0 } : { sessions: [rec()], total: 1 }),
    );
    const { history } = renderUi(<SessionTable stream="cam1" />, { path: '/streams/cam1?x=1' });
    await screen.findByRole('table', { name: 'Sessions of cam1' });
    expect(pathOf(lists(calls)[0] as FetchCall)).toBe('/api/v1/sessions?stream=cam1&limit=1000');
    expect(screen.queryByRole('textbox', { name: 'Stream' })).toBeNull();
    // A stream's own table has no count cards: its Now card says the viewers.
    expect(screen.queryByRole('region', { name: 'Session counts' })).toBeNull();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Output' }), 'hls');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Direction' }), 'play');
    await waitFor(() =>
      expect(pathOf(lists(calls).at(-1) as FetchCall)).toBe(
        '/api/v1/sessions?stream=cam1&output=hls&direction=play&limit=1000',
      ),
    );
    expect(history).toEqual(['/streams/cam1?x=1']);
    expect(await screen.findByRole('table', { name: 'Sessions of cam1' })).toBeInTheDocument();
    // Clear the filter resets the two, and still writes no URL.
    await user.click(await screen.findByRole('button', { name: 'Clear the filter' }));
    expect(screen.getByRole('combobox', { name: 'Output' })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Direction' })).toHaveValue('');
    await waitFor(() => expect(document.querySelector('.toolbar-count')).toHaveTextContent('1 session'));
    expect(history).toEqual(['/streams/cam1?x=1']);
  });

  it('with stream, no Stream column: the name it is served under (when not the stream) and DVR go in the Output cell', async () => {
    await signInAs('viewer');
    mockFetch(() =>
      json(200, {
        sessions: [rec(), rec({ id: ID2, served: 'cam1', output: 'hls', transport: undefined, timeshift: true })],
        total: 2,
      }),
    );
    renderUi(<SessionTable stream="cam1" />, { path: '/streams/cam1' });
    const table = await screen.findByRole('table', { name: 'Sessions of cam1' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers).toEqual(['Direction', 'Output', 'Address', 'Token', 'Started', 'Length', 'Bytes']);
    expect(within(table).queryByRole('link')).toBeNull();
    const [, first, second] = within(table).getAllByRole('row');
    const outputCell = (row: HTMLElement) => row.querySelector('td.sess-output') as HTMLElement;
    expect(outputCell(first as HTMLElement)).toHaveTextContent('RTSP over TCP');
    expect(outputCell(first as HTMLElement)).toHaveTextContent('as cam1_720');
    expect(outputCell(second as HTMLElement)).toHaveTextContent('HLS');
    expect(outputCell(second as HTMLElement)).not.toHaveTextContent('as cam1');
    expect(outputCell(second as HTMLElement)).toHaveTextContent('DVR');
  });

  it('with stream, the placeholder rows have no Stream cell either', async () => {
    await signInAs('viewer');
    mockFetch(() => new Promise<Response>(() => {}));
    renderUi(<SessionTable stream="cam1" />, { path: '/streams/cam1' });
    await screen.findByText('Reading the sessions…');
    const heads = [...document.querySelectorAll('.sess-table thead th')].map((h) => h.textContent);
    expect(heads).toEqual(['Direction', 'Output', 'Address', 'Token', 'Started', 'Length', 'Bytes']);
    for (const row of document.querySelectorAll('tr.sess-ghost')) expect(row.children).toHaveLength(7);
  });

  it("the stream page's fixed-stream table keeps its card header filters", async () => {
    await signInAs('editor');
    mockFetch(() => json(200, { sessions: [rec()], total: 1 }));
    renderUi(<SessionTable stream="cam1" />, { path: '/streams/cam1' });
    const table = await screen.findByRole('table', { name: 'Sessions of cam1' });
    expect(table).toHaveClass('table-sm');
    const header = (table.closest('.card') as HTMLElement).querySelector(':scope > .card-header') as HTMLElement;
    expect(within(header).getByRole('combobox', { name: 'Output' })).toBeInTheDocument();
    expect(within(header).getByRole('combobox', { name: 'Direction' })).toBeInTheDocument();
    expect(within(header).getByText('1 session')).toBeInTheDocument();
    // Kick is there for an editor, as on the Sessions page.
    expect(screen.getByRole('button', { name: 'Kick 192.0.2.10:51234 from cam1_720' })).toBeInTheDocument();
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

describe('Sessions page', () => {
  it('a Live pretitle over the h1, and the counts above the card', async () => {
    await signInAs('viewer');
    mockFetch(() => json(200, { sessions: [rec()], total: 1 }));
    renderUi(<Sessions />, { path: '/sessions' });
    const h1 = screen.getByRole('heading', { level: 1, name: 'Sessions' });
    expect(h1.closest('.page-header')?.querySelector('.page-pretitle')).toHaveTextContent('Live');
    const counts = await screen.findByRole('region', { name: 'Session counts' });
    const table = await screen.findByRole('table', { name: 'Sessions' });
    expect(counts.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
