import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { POLL_MS, type Status } from '../api/queries';
import { signOut } from '../api/session';
import { forgetInputMemos, useInputMemos } from '../features/streams/health';
import { readPrefs, writePrefs } from '../lib/prefs';
import { hangUntilAborted, json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { status, streamList } from '../test/streams';
import { inputStat, statsStatus } from '../test/v201';
import { Streams } from './Streams';

afterEach(() => {
  signOut('user');
  forgetInputMemos();
  localStorage.clear();
});

/** The stream page, as far as the input memory goes: it notes its own reads, with their time. */
function PageReads({ reads, at }: { reads: Status[]; at: number }) {
  const memos = useInputMemos();
  for (const r of reads) memos.note(r, at);
  return <p>the stream page</p>;
}

describe('Streams', () => {
  it('joins /streams and the one /status read, runtime streams included', async () => {
    await signInAs('viewer');
    const { calls } = mockFetch((url) => {
      if (url.endsWith('/api/v1/streams'))
        return json(
          200,
          streamList([{ name: 'cam1' }, { name: 'cam2', disabled: true }], [{ name: 'live-a', template: 'pub' }]),
        );
      if (url.endsWith('/api/v1/status'))
        return json(200, { streams: [status('cam1', { sessions: { hls: 4 } }), status('live-a', { runtime: true })] });
      return json(404, { error: { code: 'not_found', message: 'no' } });
    });
    const { client } = renderUi(<Streams />);
    expect(screen.getByText('Reading the streams…')).toBeInTheDocument();
    // Both reads repeat every 5 s, and only while the tab is visible; /metrics (REC) every minute.
    for (const q of client.getQueryCache().getAll()) {
      const every = q.queryKey.at(-1) === 'metrics' ? 60_000 : POLL_MS;
      expect(q.options).toMatchObject({ refetchInterval: every, refetchIntervalInBackground: false });
    }
    expect(POLL_MS).toBe(5_000);
    expect(await screen.findByRole('link', { name: 'live-a' })).toBeInTheDocument();
    expect(screen.getByText('Runtime', { selector: '.badge' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'cam2' }).closest('tr')).toHaveTextContent('disabled');
    expect(screen.getByRole('link', { name: 'cam1' }).closest('tr')).toHaveTextContent('4');
    expect(calls.map((c) => new URL(c.url).pathname).sort()).toEqual(['/api/v1/status', '/api/v1/streams', '/metrics']);
  });

  it('a stream that just started says Measuring… in both views, not an amber dash', async () => {
    await signInAs('viewer');
    mockFetch((url) => {
      if (url.endsWith('/api/v1/streams')) return json(200, streamList([{ name: 'cam1' }]));
      if (url.endsWith('/api/v1/status'))
        return json(200, {
          streams: [
            statsStatus('cam1', {
              since: new Date(Date.now() - 3_000).toISOString(),
              input_stats: [inputStat(0, { state: 'active', bitrate_kbps: 0 })],
            }),
          ],
        });
      return json(404, { error: { code: 'not_found', message: 'no' } });
    });
    for (const path of ['/streams', '/streams?view=grid']) {
      const { unmount } = renderUi(<Streams />, { path });
      expect(await screen.findByText('Measuring…', { selector: '.input-rate' })).toBeInTheDocument();
      expect(document.querySelector('.input-rate--none')).toBeNull();
      unmount();
    }
  });

  it('a page header, and New stream for editors only', async () => {
    const reply = (url: string) => {
      if (url.endsWith('/api/v1/streams')) return json(200, streamList([{ name: 'cam1' }]));
      if (url.endsWith('/api/v1/status')) return json(200, { streams: [status('cam1')] });
      return json(404, { error: { code: 'not_found', message: 'no' } });
    };
    await signInAs('editor');
    mockFetch(reply);
    const { unmount } = renderUi(<Streams />);
    expect(screen.getByRole('heading', { level: 1, name: 'Streams' })).toBeInTheDocument();
    expect(screen.getByText('Overview', { selector: '.page-pretitle' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New stream' })).toHaveAttribute('href', '/new-stream');
    // The table sits in a flush card, in Tabler's compact rows.
    const table = await screen.findByRole('table', { name: 'Streams' });
    expect(table).toHaveClass('table-sm', 'card-table');
    expect(table.closest('.card')).not.toBeNull();
    unmount();
    signOut('user');

    await signInAs('viewer');
    mockFetch(reply);
    renderUi(<Streams />);
    await screen.findByRole('table', { name: 'Streams' });
    expect(screen.queryByRole('link', { name: 'New stream' })).toBeNull();
  });

  it('placeholder rows while the first reads run, and placeholder cards in the grid', async () => {
    await signInAs('viewer');
    mockFetch((_url, init) => hangUntilAborted(init));
    const list = renderUi(<Streams />, { path: '/streams' });
    const busy = screen.getByText('Reading the streams…').closest('[aria-busy="true"]') as HTMLElement;
    expect(busy).not.toBeNull();
    expect(busy.querySelectorAll('tr.table-ghost .placeholder').length).toBeGreaterThan(0);
    // The placeholders are hidden from screen readers, which hear the label.
    expect(screen.queryByRole('table')).toBeNull();
    list.unmount();

    renderUi(<Streams />, { path: '/streams?view=grid' });
    const cards = screen.getByText('Reading the streams…').closest('[aria-busy="true"]') as HTMLElement;
    expect(cards.querySelectorAll('.stream-card-ghost .placeholder').length).toBeGreaterThan(0);
    expect(screen.queryByRole('list', { name: 'Streams' })).toBeNull();
  });

  it('the header counts the running streams, those that need attention, and all', async () => {
    await signInAs('viewer');
    const two = ['rtmp://a.example/x', 'rtmp://b.example/y'];
    mockFetch((url) => {
      if (url.endsWith('/api/v1/streams'))
        return json(
          200,
          streamList([
            { name: 'ok' },
            { name: 'backup' },
            { name: 'dark' },
            { name: 'waiting' },
            { name: 'idle' },
            { name: 'off', disabled: true },
          ]),
        );
      if (url.endsWith('/api/v1/status'))
        return json(200, {
          streams: [
            status('ok'),
            // Running on its backup: Degraded.
            status('backup', { inputs: two, active_input: 1 }),
            status('dark', { state: 'no_input', active_input: -1 }),
            status('waiting', { state: 'backoff', active_input: -1 }),
            status('idle', { state: 'stopped', active_input: -1, since: null }),
            status('off', { state: 'stopped', active_input: -1, since: null }),
          ],
        });
      return json(404, { error: { code: 'not_found', message: 'no' } });
    });
    renderUi(<Streams />);
    const counts = await screen.findByRole('list', { name: 'Stream counts' });
    expect(
      within(counts)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['2 running', '3 need attention', '6 total']);
  });

  it('List or Grid: the choice goes in the URL and is kept in this browser', async () => {
    await signInAs('editor');
    mockFetch((url) => {
      if (url.endsWith('/api/v1/streams')) return json(200, streamList([{ name: 'cam1' }, { name: 'cam2' }]));
      if (url.endsWith('/api/v1/status')) return json(200, { streams: [status('cam1'), status('cam2')] });
      return json(404, { error: { code: 'not_found', message: 'no' } });
    });
    const first = renderUi(<Streams />, { path: '/streams' });
    await screen.findByRole('table', { name: 'Streams' });
    const view = screen.getByRole('radiogroup', { name: 'View' });
    expect(within(view).getByRole('radio', { name: 'List' })).toBeChecked();
    await userEvent.setup().click(within(view).getByRole('radio', { name: 'Grid' }));
    expect(first.history?.at(-1)).toBe('/streams?view=grid');
    const grid = await screen.findByRole('list', { name: 'Streams' });
    expect(within(grid).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('table')).toBeNull();
    expect(readPrefs().streamsView).toBe('grid');
    first.unmount();

    // With no view in the URL, the one kept here; the URL's wins.
    const again = renderUi(<Streams />, { path: '/streams' });
    expect(await screen.findByRole('list', { name: 'Streams' })).toBeInTheDocument();
    again.unmount();
    renderUi(<Streams />, { path: '/streams?view=list' });
    expect(await screen.findByRole('table', { name: 'Streams' })).toBeInTheDocument();
  });

  it('the list is the default', async () => {
    writePrefs({ ...readPrefs() });
    await signInAs('viewer');
    mockFetch((url) => {
      if (url.endsWith('/api/v1/streams')) return json(200, streamList([{ name: 'cam1' }]));
      if (url.endsWith('/api/v1/status')) return json(200, { streams: [status('cam1')] });
      return json(404, {});
    });
    renderUi(<Streams />, { path: '/streams' });
    expect(await screen.findByRole('table', { name: 'Streams' })).toBeInTheDocument();
  });

  it('REC on a stream whose recording gets media, from the DVR metrics', async () => {
    await signInAs('viewer');
    mockFetch((url) => {
      if (url.endsWith('/api/v1/streams'))
        return json(200, streamList([{ name: 'cam1' }, { name: 'cam2' }, { name: 'cam3' }]));
      if (url.endsWith('/api/v1/status'))
        return json(200, { streams: [status('cam1'), status('cam2'), status('cam3')] });
      if (url.endsWith('/metrics'))
        return new Response(
          [
            '# HELP openstreamer_dvr_recording 1 while an open recording gets media.',
            '# TYPE openstreamer_dvr_recording gauge',
            'openstreamer_dvr_recording{stream="cam1"} 1',
            'openstreamer_dvr_recording{stream="cam2"} 0',
            '',
          ].join('\n'),
          { headers: { 'Content-Type': 'text/plain; version=0.0.4' } },
        );
      return json(404, {});
    });
    renderUi(<Streams />);
    const row = (n: string) => screen.getByRole('link', { name: n }).closest('tr') as HTMLElement;
    await waitFor(() => expect(within(row('cam1')).getByText('REC', { selector: '.badge' })).toBeInTheDocument());
    expect(within(row('cam2')).queryByText('REC')).toBeNull();
    expect(within(row('cam3')).queryByText('REC')).toBeNull();
  });

  it('a failed read shows the error with Retry', async () => {
    await signInAs('viewer');
    const { calls } = mockFetch(() => json(500, { error: { code: 'internal', message: 'the server failed' } }));
    renderUi(<Streams />);
    expect(await screen.findByRole('alert')).toHaveTextContent('the server failed');
    const before = calls.length;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
  });

  it('the list remembers input failures across its reads: Exhausted once every input was seen failing', async () => {
    await signInAs('viewer');
    const two = ['rtmp://a.example/x', 'rtmp://b.example/y'];
    const reads = [
      status('cam1', { state: 'no_input', active_input: -1, inputs: two, last_error: 'input 1: eof' }),
      status('cam1', { state: 'no_input', active_input: -1, inputs: two, last_error: 'input 0: refused' }),
    ];
    let n = 0;
    mockFetch((url) => {
      if (url.endsWith('/api/v1/streams')) return json(200, streamList([{ name: 'cam1' }]));
      if (url.endsWith('/api/v1/status')) return json(200, { streams: [reads[Math.min(n++, 1)]] });
      return json(404, { error: { code: 'not_found', message: 'no' } });
    });
    const { client } = renderUi(<Streams />);
    const row = () => screen.getByRole('link', { name: 'cam1' }).closest('tr') as HTMLElement;
    await waitFor(() => expect(row()).toHaveTextContent('No input in use · 1 of 2 failed'));
    expect(row()).not.toHaveTextContent('Exhausted');
    await client.refetchQueries();
    await waitFor(() => expect(row()).toHaveTextContent('Exhausted'));
    expect(row()).toHaveTextContent('No input in use · 2 of 2 failed');
  });

  it("a cached read the list shows again is older than the stream page's reads: it does not wipe the memory", async () => {
    await signInAs('viewer');
    const two = ['rtmp://a.example/x', 'rtmp://b.example/y'];
    const fail = (n: number) =>
      status('cam1', { state: 'no_input', active_input: -1, inputs: two, last_error: `input ${n}: refused` });
    const running = status('cam1', { state: 'running', active_input: 0, inputs: two });
    let n = 0;
    mockFetch((url) => {
      if (url.endsWith('/api/v1/streams')) return json(200, streamList([{ name: 'cam1' }]));
      if (url.endsWith('/api/v1/status')) return json(200, { streams: [n++ === 0 ? running : fail(1)] });
      return json(404, { error: { code: 'not_found', message: 'no' } });
    });
    const view = renderUi(<Streams />);
    const row = () => screen.getByRole('link', { name: 'cam1' }).closest('tr') as HTMLElement;
    await waitFor(() => expect(row()).toHaveTextContent('Input 1 of 2'));
    const listAt = view.client
      .getQueryCache()
      .getAll()
      .find((q) => q.queryKey.at(-1) === 'status')?.state.dataUpdatedAt as number;
    expect(listAt).toBeGreaterThan(0);
    // On the page, after the list's read, both inputs are seen failing.
    view.rerender(<PageReads reads={[fail(0), fail(1)]} at={listAt + 1} />);
    await screen.findByText('the stream page');
    await new Promise((r) => setTimeout(r, 5));
    // Back on the list: its cached read (running on input 1, from before) shows first, then a new read.
    view.rerender(<Streams />);
    await waitFor(() => expect(row()).toHaveTextContent('Exhausted'));
    expect(row()).toHaveTextContent('No input in use · 2 of 2 failed');
  });
});
