import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { POLL_MS, type Status } from '../api/queries';
import { signOut } from '../api/session';
import { forgetInputMemos, useInputMemos } from '../features/streams/health';
import { json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { status, streamList } from '../test/streams';
import { Streams } from './Streams';

afterEach(() => {
  signOut('user');
  forgetInputMemos();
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
    // Both reads repeat every 5 s, and only while the tab is visible.
    for (const q of client.getQueryCache().getAll()) {
      expect(q.options).toMatchObject({ refetchInterval: POLL_MS, refetchIntervalInBackground: false });
    }
    expect(POLL_MS).toBe(5_000);
    expect(await screen.findByRole('link', { name: 'live-a' })).toBeInTheDocument();
    expect(screen.getByText('Runtime', { selector: '.badge' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'cam2' }).closest('tr')).toHaveTextContent('disabled');
    expect(screen.getByRole('link', { name: 'cam1' }).closest('tr')).toHaveTextContent('4');
    expect(calls.map((c) => new URL(c.url).pathname).sort()).toEqual(['/api/v1/status', '/api/v1/streams']);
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
