import { act, configure, getConfig, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../api/queries';
import { signOut } from '../api/session';
import type { Attention } from '../features/dashboard/attention';
import { json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { configStatus, status, webhooks } from '../test/streams';
import { bound, Dashboard, MAX_LOAD, MAX_SHOWN } from './Dashboard';

// The rundown needs four reads (status, config status, webhooks, publishers) before it says
// anything, and each findBy/waitFor waits on them. Under the parallel suite's load they can
// take longer than Testing Library's 1 s default, so this file waits up to 5 s for the same
// assertions, and its tests may take up to 15 s.
vi.setConfig({ testTimeout: 15_000 });
let asyncUtilTimeout = 1000;
beforeAll(() => {
  asyncUtilTimeout = getConfig().asyncUtilTimeout;
  configure({ asyncUtilTimeout: 5000 });
});
afterAll(() => {
  configure({ asyncUtilTimeout });
});

afterEach(() => {
  signOut('user');
  queryClient.clear();
});

type Answers = {
  statuses?: ReturnType<typeof status>[];
  config?: ReturnType<typeof configStatus>;
  hooks?: ReturnType<typeof webhooks>;
  publishers?: number;
};

const counts = () =>
  within(screen.getByRole('region', { name: 'On air' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

function serve(a: Answers | (() => Answers)) {
  return mockFetch((url) => {
    const x = typeof a === 'function' ? a() : a;
    const path = new URL(url).pathname + new URL(url).search;
    if (path === '/api/v1/status') return json(200, { streams: x.statuses ?? [] });
    if (path === '/api/v1/config/status') return json(200, x.config ?? configStatus());
    if (path === '/api/v1/webhooks') return json(200, x.hooks ?? webhooks());
    if (path === '/api/v1/sessions?direction=publish&limit=1')
      return json(200, { sessions: [], total: x.publishers ?? 0 });
    return json(404, { error: { code: 'not_found', message: 'no' } });
  });
}

describe('Dashboard', () => {
  it('Needs attention (n) then the On air line', async () => {
    await signInAs('editor');
    const { calls } = serve({
      statuses: [
        status('cam1', { sessions: { hls: 1000, dash: 204 } }),
        status('cam2', { state: 'starting' }),
        status('cam7', { state: 'no_input', last_error: 'input 1: timeout' }),
        status('off', { state: 'stopped' }),
      ],
      config: configStatus({ stale: true }),
      publishers: 3,
    });
    renderUi(<Dashboard />);
    const heading = await screen.findByRole('heading', { name: 'Needs attention (2)' });
    const list = screen.getByRole('list', { name: 'Needs attention' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('no input');
    expect(within(items[0] as HTMLElement).getByRole('link', { name: 'cam7: input 1: timeout' })).toHaveAttribute(
      'href',
      '/streams/cam7',
    );
    expect(within(items[1] as HTMLElement).getByRole('link', { name: /config file changed/ })).toHaveAttribute(
      'href',
      '/config',
    );
    const onAir = screen.getByRole('region', { name: 'On air' });
    await waitFor(() => expect(counts()).toEqual(['1 running', '1 starting', '1,204 viewers', '3 publishers']));
    expect(heading.compareDocumentPosition(onAir) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // One status read for every stream, never one per stream.
    expect(calls.filter((c) => c.url.includes('/streams/'))).toHaveLength(0);
    expect(calls.filter((c) => c.url.endsWith('/api/v1/status'))).toHaveLength(1);
  });

  it('nothing to attend: "All streams are on air."', async () => {
    await signInAs('viewer');
    serve({ statuses: [status('cam1')], publishers: 1 });
    renderUi(<Dashboard />);
    expect(await screen.findByText('All streams are on air.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Needs attention/ })).toBeNull();
    await waitFor(() => expect(counts()).toEqual(['1 running', '0 starting', '0 viewers', '1 publisher']));
  });

  it('no streams at all says so, with New stream for an editor', async () => {
    await signInAs('editor');
    serve({});
    renderUi(<Dashboard />);
    expect(await screen.findByText('No streams yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New stream' })).toHaveAttribute('href', '/new-stream');
  });

  it('a viewer sees config items without a link to the editor-only Config page', async () => {
    await signInAs('viewer');
    serve({ statuses: [status('cam1')], config: configStatus({ restart_required: ['server.tls'] }) });
    renderUi(<Dashboard />);
    const item = await screen.findByText('Restart the server to apply: server.tls');
    expect(item.closest('a')).toBeNull();
    expect(screen.queryByRole('link', { name: /Restart/ })).toBeNull();
  });

  it('the list is bounded: past MAX_SHOWN stream lines it counts the other streams; config lines always show', async () => {
    await signInAs('viewer');
    const many = Array.from({ length: MAX_SHOWN + 7 }, (_, i) =>
      status(`s${String(i).padStart(3, '0')}`, { state: 'no_input' }),
    );
    serve({ statuses: many, config: configStatus({ restart_required: ['server.tls'], stale: true }) });
    renderUi(<Dashboard />);
    expect(await screen.findByRole('heading', { name: `Needs attention (${MAX_SHOWN + 9})` })).toBeInTheDocument();
    const lines = within(screen.getByRole('list', { name: 'Needs attention' })).getAllByRole('listitem');
    expect(lines).toHaveLength(MAX_SHOWN + 2);
    expect(lines.at(-2)).toHaveTextContent('The config file changed on disk');
    expect(lines.at(-1)).toHaveTextContent('Restart the server to apply: server.tls');
    expect(screen.getByRole('link', { name: '7 more streams: see Streams' })).toHaveAttribute('href', '/streams');
  });

  it('bound counts streams, not lines, and never caps config, certificate or webhook lines', () => {
    const line = (kind: Attention['kind'], name: string): Attention => ({ kind, text: name, href: `/streams/${name}` });
    const items: Attention[] = [
      line('stream', 'a'),
      line('stream', 'b'),
      line('load', 'cfg'),
      line('push', 'b'),
      line('push', 'c'),
      line('push', 'c'),
      { kind: 'cert', text: 'The TLS certificate expires 2026-12-19' },
      { kind: 'webhook', text: 'Webhook w is failing', href: '/webhooks' },
    ];
    const { shown, moreStreams } = bound(items, 2);
    expect(shown.map((a) => `${a.kind}:${a.text}`)).toEqual([
      'stream:a',
      'stream:b',
      'load:cfg',
      'cert:The TLS certificate expires 2026-12-19',
      'webhook:Webhook w is failing',
    ]);
    // b's push is hidden but b is listed; c is the one stream left out.
    expect(moreStreams).toBe(1);
    expect(bound(items).moreStreams).toBe(0);
  });

  it('load lines are capped at MAX_LOAD, then "N more: see Config"; a viewer gets the count without the link', async () => {
    expect(MAX_LOAD).toBe(20);
    const config = configStatus({
      load_errors: Array.from({ length: MAX_LOAD + 5 }, (_, i) => `streams.s${i}: no input can be opened`),
      restart_required: ['server.tls'],
    });
    await signInAs('editor');
    serve({ statuses: [status('cam1')], config });
    const { unmount } = renderUi(<Dashboard />);
    expect(await screen.findByRole('heading', { name: `Needs attention (${MAX_LOAD + 6})` })).toBeInTheDocument();
    const lines = within(screen.getByRole('list', { name: 'Needs attention' })).getAllByRole('listitem');
    expect(lines).toHaveLength(MAX_LOAD + 1);
    expect(lines.at(-1)).toHaveTextContent('Restart the server to apply: server.tls');
    expect(screen.getByRole('link', { name: '5 more: see Config' })).toHaveAttribute('href', '/config');
    unmount();
    signOut('user');

    await signInAs('viewer');
    serve({ statuses: [status('cam1')], config });
    renderUi(<Dashboard />);
    expect(await screen.findByText('5 more entries did not load.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /see Config/ })).toBeNull();
  });

  it('one load line past the cap is singular for a viewer', async () => {
    const config = configStatus({
      load_errors: Array.from({ length: MAX_LOAD + 1 }, (_, i) => `streams.s${i}: no input can be opened`),
    });
    await signInAs('viewer');
    serve({ statuses: [status('cam1')], config });
    renderUi(<Dashboard />);
    expect(await screen.findByText('1 more entry did not load.')).toBeInTheDocument();
    expect(screen.queryByText(/more entries/)).toBeNull();
  });

  it('bound caps load lines on their own', () => {
    const load = (i: number): Attention => ({ kind: 'load', text: `e${i}`, href: '/config' });
    const items: Attention[] = [load(1), load(2), load(3), { kind: 'stale', text: 's', href: '/config' }];
    const { shown, moreLoad, moreStreams } = bound(items, 50, 2);
    expect(shown.map((a) => a.text)).toEqual(['e1', 'e2', 's']);
    expect(moreLoad).toBe(1);
    expect(moreStreams).toBe(0);
  });

  it('one more stream is singular', async () => {
    await signInAs('viewer');
    serve({
      statuses: Array.from({ length: MAX_SHOWN + 1 }, (_, i) =>
        status(`s${String(i).padStart(3, '0')}`, { state: 'backoff' }),
      ),
    });
    renderUi(<Dashboard />);
    expect(await screen.findByRole('link', { name: '1 more stream: see Streams' })).toBeInTheDocument();
  });

  it('a failed publishers read is shown, and the count says unknown', async () => {
    await signInAs('viewer');
    mockFetch((url) => {
      const path = new URL(url).pathname;
      if (path === '/api/v1/status') return json(200, { streams: [status('cam1')] });
      if (path === '/api/v1/config/status') return json(200, configStatus());
      if (path === '/api/v1/webhooks') return json(200, webhooks());
      return json(500, { error: { code: 'internal', message: 'sessions failed' } });
    });
    renderUi(<Dashboard />);
    await waitFor(() => expect(counts()).toEqual(['1 running', '0 starting', '0 viewers', 'publishers unknown']));
    expect(screen.getByRole('alert')).toHaveTextContent('sessions failed');
  });

  it('a failed read keeps the last rundown and says the server is unreachable', async () => {
    await signInAs('viewer');
    let up = true;
    const real = serve(() => ({ statuses: [status('cam1')] }));
    real.spy.mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!up) throw new TypeError('Failed to fetch');
      const path = new URL(url).pathname;
      if (path === '/api/v1/status') return json(200, { streams: [status('cam1')] });
      if (path === '/api/v1/config/status') return json(200, configStatus());
      if (path === '/api/v1/webhooks') return json(200, webhooks());
      return json(200, { sessions: [], total: 0 });
    });
    const { client } = renderUi(<Dashboard />);
    expect(await screen.findByText('All streams are on air.')).toBeInTheDocument();
    up = false;
    await client.refetchQueries();
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server.");
    expect(screen.getByText('All streams are on air.')).toBeInTheDocument();
  });

  it('a first read that fails shows the error with Retry', async () => {
    await signInAs('viewer');
    const { calls } = mockFetch(() => json(500, { error: { code: 'internal', message: 'the server failed' } }));
    renderUi(<Dashboard />);
    expect(await screen.findByRole('alert')).toHaveTextContent('the server failed');
    const before = calls.length;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
  });

  it('under StrictMode, the first rundown is not announced', async () => {
    await signInAs('viewer');
    serve({ statuses: [status('cam1', { state: 'no_input' })] });
    renderUi(<Dashboard />, { strict: true });
    await screen.findByRole('heading', { name: 'Needs attention (1)' });
    await act(async () => {});
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('a change in the count is announced, politely', async () => {
    await signInAs('viewer');
    let broken = false;
    serve(() => ({ statuses: [status('cam1', broken ? { state: 'no_input' } : {})] }));
    const { client } = renderUi(<Dashboard />);
    expect(await screen.findByText('All streams are on air.')).toBeInTheDocument();
    broken = true;
    await client.refetchQueries();
    await screen.findByRole('heading', { name: 'Needs attention (1)' });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Needs attention: 1'));
  });
});
