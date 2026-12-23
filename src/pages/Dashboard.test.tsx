import type { QueryClient } from '@tanstack/react-query';
import { act, configure, getConfig, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../api/queries';
import { signOut } from '../api/session';
import type { Attention } from '../features/dashboard/attention';
import { METRICS_POLL_MS } from '../features/dashboard/metricsCards';
import { json, mockFetch } from '../test/http';
import { EXPOSITION, ingestExposition, LADDERS } from '../test/metrics';
import { renderUi, signInAs } from '../test/render';
import { configStatus, status, webhooks } from '../test/streams';
import { inputStat, statsStatus } from '../test/v201';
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

let visibility: DocumentVisibilityState = 'visible';

afterEach(() => {
  vi.useRealTimers();
  if (visibility !== 'visible') {
    visibility = 'visible';
    window.dispatchEvent(new Event('visibilitychange'));
  }
  delete (document as { visibilityState?: unknown }).visibilityState;
  signOut('user');
  queryClient.clear();
});

type Answers = {
  statuses?: (ReturnType<typeof status> | ReturnType<typeof statsStatus>)[];
  config?: ReturnType<typeof configStatus>;
  hooks?: ReturnType<typeof webhooks>;
  publishers?: number;
  /** The /metrics text; a 500 when null. */
  metrics?: string | null;
};

const card = (name: string) => screen.getByRole('region', { name });
/** A stat card's value then its sub line. */
const cardText = (name: string) => {
  const c = card(name);
  return [c.querySelector('.h1')?.textContent, c.querySelector('.text-secondary')?.textContent];
};

const metricsText = (body: string) =>
  new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' } });

/** Refetches one read, by its key's tail (keys start with the server and the user: keyOf). */
const refetchOne = (client: QueryClient, tail: string) =>
  client.refetchQueries({ predicate: (q) => q.queryKey[2] === tail && q.queryKey.length === 3 });

/** Lets fetches, timers at zero and React settle while fake timers run. */
async function flush() {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await new Promise<void>((r) => setImmediate(r));
    });
  }
}

const FAKE: Parameters<typeof vi.useFakeTimers>[0] = {
  toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
};

function serve(a: Answers | (() => Answers)) {
  return mockFetch((url) => {
    const x = typeof a === 'function' ? a() : a;
    const path = new URL(url).pathname + new URL(url).search;
    if (path === '/api/v1/status') return json(200, { streams: x.statuses ?? [] });
    if (path === '/api/v1/config/status') return json(200, x.config ?? configStatus());
    if (path === '/api/v1/webhooks') return json(200, x.hooks ?? webhooks());
    if (path === '/api/v1/sessions?direction=publish&limit=1')
      return json(200, { sessions: [], total: x.publishers ?? 0 });
    if (path === '/metrics')
      return x.metrics === null
        ? json(500, { error: { code: 'internal', message: 'metrics failed' } })
        : metricsText(x.metrics ?? EXPOSITION);
    return json(404, { error: { code: 'not_found', message: 'no' } });
  });
}

describe('Dashboard', () => {
  it('Needs attention (n) comes after the stat cards', async () => {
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
    const running = card('Streams running');
    expect(cardText('Streams running')).toEqual(['1 / 4', '1 starting']);
    await waitFor(() => expect(cardText('Viewers')).toEqual(['1,204', '3 publishers']));
    expect(heading.compareDocumentPosition(running) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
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
    expect(cardText('Streams running')).toEqual(['1 / 1', '0 starting']);
    await waitFor(() => expect(cardText('Viewers')).toEqual(['0', '1 publisher']));
  });

  it('no streams at all says so, with New stream for an editor', async () => {
    await signInAs('editor');
    serve({});
    renderUi(<Dashboard />);
    expect(await screen.findByText('No streams yet.')).toBeInTheDocument();
    // The page header's action and the empty state's.
    const links = screen.getAllByRole('link', { name: 'New stream' });
    expect(links).toHaveLength(2);
    for (const l of links) expect(l).toHaveAttribute('href', '/new-stream');
    expect(cardText('Streams running')).toEqual(['0 / 0', '0 starting']);
  });

  it('a viewer gets no New stream', async () => {
    await signInAs('viewer');
    serve({});
    renderUi(<Dashboard />);
    expect(await screen.findByText('No streams yet.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New stream' })).toBeNull();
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
    await waitFor(() => expect(cardText('Viewers')).toEqual(['0', 'publishers unknown']));
    expect(cardText('Streams running')).toEqual(['1 / 1', '0 starting']);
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

  it('the header: Overview, Dashboard, and New stream for an editor', async () => {
    await signInAs('editor');
    serve({ statuses: [status('cam1')] });
    renderUi(<Dashboard />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByText('Overview')).toHaveClass('page-pretitle');
    expect(await screen.findByText('All streams are on air.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New stream' })).toHaveAttribute('href', '/new-stream');
  });

  it('four stat cards: Streams running, Viewers, Ingest bitrate, Transcoders', async () => {
    await signInAs('viewer');
    serve({ statuses: [status('cam1')] });
    renderUi(<Dashboard />);
    await screen.findByText('All streams are on air.');
    const row = document.querySelector('.row.row-deck.row-cards') as HTMLElement;
    const names = within(row)
      .getAllByRole('region')
      .map((r) => r.querySelector('h2')?.textContent);
    expect(names).toEqual(['Streams running', 'Viewers', 'Ingest bitrate', 'Transcoders']);
    for (const col of Array.from(row.children)) expect(col).toHaveClass('col-sm-6', 'col-lg-3');
    for (const n of names) expect(card(n as string).querySelector('h2')).toHaveClass('subheader');
  });

  it('Streams running reads "running / total"', async () => {
    await signInAs('viewer');
    serve({
      statuses: [
        status('a'),
        status('b'),
        status('c', { state: 'starting' }),
        status('d', { state: 'stopped' }),
        status('e', { state: 'starting' }),
      ],
    });
    renderUi(<Dashboard />);
    await screen.findByRole('region', { name: 'Streams running' });
    expect(cardText('Streams running')).toEqual(['2 / 5', '2 starting']);
  });

  it('Ingest bitrate says Not reported when /metrics has no family', async () => {
    await signInAs('viewer');
    serve({ statuses: [status('cam1')], metrics: EXPOSITION });
    renderUi(<Dashboard />);
    await screen.findByRole('region', { name: 'Ingest bitrate' });
    await waitFor(() =>
      expect(cardText('Ingest bitrate')).toEqual(['Not reported', "This server doesn't report ingest bytes yet."]),
    );
    expect(within(card('Ingest bitrate')).queryByRole('img')).toBeNull();
  });

  it('Ingest bitrate is a rate from two reads 30 s apart', async () => {
    await signInAs('viewer');
    let bytes = 0;
    serve(() => ({ statuses: [status('cam1')], metrics: ingestExposition(bytes) }));
    vi.useFakeTimers(FAKE);
    renderUi(<Dashboard />);
    await flush();
    expect(cardText('Ingest bitrate')[0]).toBe('—');
    bytes = 3_750_000;
    await act(() => vi.advanceTimersByTimeAsync(METRICS_POLL_MS));
    await flush();
    expect(cardText('Ingest bitrate')[0]).toBe('1.0 Mbit/s');
  });

  it('/metrics is read every 30 s, and not while the tab is hidden', async () => {
    await signInAs('viewer');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    const { calls } = serve({ statuses: [status('cam1')], metrics: LADDERS });
    const reads = () => calls.filter((c) => new URL(c.url).pathname === '/metrics').length;
    vi.useFakeTimers(FAKE);
    renderUi(<Dashboard />);
    await flush();
    expect(reads()).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(METRICS_POLL_MS - 1));
    await flush();
    expect(reads()).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    await flush();
    expect(reads()).toBe(2);
    visibility = 'hidden';
    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await act(() => vi.advanceTimersByTimeAsync(2 * METRICS_POLL_MS));
    await flush();
    expect(reads()).toBe(2);
  });

  it('Transcoders counts ladder streams, not thumbnailers', async () => {
    await signInAs('viewer');
    const child = { encoder_fallbacks: 0, encoder_refusals: 0, exits: 0, spawns: 1, thumbnails: 0 };
    serve({
      statuses: [
        status('thumb', { transcoder: { ...child, pid: 0, thumbnails: 12 } }),
        status('a', { transcoder: { ...child, pid: 4242 } }),
        status('b', { transcoder: { ...child, pid: 0, exits: 3 } }),
      ],
      metrics: LADDERS,
    });
    renderUi(<Dashboard />);
    await screen.findByRole('region', { name: 'Transcoders' });
    await waitFor(() => expect(cardText('Transcoders')).toEqual(['1', 'running of 2 with a ladder']));
  });

  it('Transcoders says when no stream has a ladder', async () => {
    await signInAs('viewer');
    serve({ statuses: [status('cam1')], metrics: EXPOSITION });
    renderUi(<Dashboard />);
    await screen.findByRole('region', { name: 'Transcoders' });
    await waitFor(() => expect(cardText('Transcoders')).toEqual(['0', '0 streams have a ladder']));
  });

  it('Transcoders says Metrics unavailable when /metrics fails', async () => {
    await signInAs('viewer');
    serve({ statuses: [status('cam1')], metrics: null });
    renderUi(<Dashboard />);
    await screen.findByRole('region', { name: 'Transcoders' });
    await waitFor(() => expect(cardText('Transcoders')).toEqual(['—', 'Metrics unavailable']));
    // A card's own trouble, not the page's: no alert.
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a sparkline appears after two status reads', async () => {
    await signInAs('viewer');
    serve({ statuses: [status('cam1', { sessions: { hls: 3 } })] });
    const { client } = renderUi(<Dashboard />);
    await screen.findByText('All streams are on air.');
    expect(within(card('Streams running')).queryByRole('img')).toBeNull();
    await new Promise((r) => setTimeout(r, 5));
    await client.refetchQueries();
    expect(
      await within(card('Streams running')).findByRole('img', { name: 'Running streams, last 2 reads' }),
    ).toBeInTheDocument();
    expect(within(card('Viewers')).getByRole('img', { name: 'Viewers, last 2 reads' })).toBeInTheDocument();
  });

  it('with input_stats the ingest card sums the active inputs', async () => {
    await signInAs('viewer');
    let bytes = 0;
    const { calls } = serve(() => ({
      statuses: [
        statsStatus('a'),
        statsStatus('b', { input_stats: [inputStat(0, { state: 'active', bitrate_kbps: 2000 })] }),
        statsStatus('c', { state: 'stopped', input_stats: [inputStat(0, { state: 'active', bitrate_kbps: 3000 })] }),
      ],
      // The /metrics counter moves too; the card must not take its rate.
      metrics: ingestExposition(bytes),
    }));
    const { client } = renderUi(<Dashboard />);
    await screen.findByRole('region', { name: 'Ingest bitrate' });
    await waitFor(() => expect(cardText('Ingest bitrate')).toEqual(['6.5 Mbit/s', 'From 2 running streams']));
    expect(within(card('Ingest bitrate')).queryByRole('img')).toBeNull();
    // A /metrics read adds no point.
    bytes = 3_750_000;
    await new Promise((r) => setTimeout(r, 5));
    await refetchOne(client, 'metrics');
    await act(async () => {});
    expect(calls.filter((c) => new URL(c.url).pathname === '/metrics')).toHaveLength(2);
    expect(within(card('Ingest bitrate')).queryByRole('img')).toBeNull();
    expect(cardText('Ingest bitrate')).toEqual(['6.5 Mbit/s', 'From 2 running streams']);
    // A status read adds one.
    await new Promise((r) => setTimeout(r, 5));
    await refetchOne(client, 'status');
    expect(
      await within(card('Ingest bitrate')).findByRole('img', { name: 'Ingest bitrate, last 2 reads' }),
    ).toBeInTheDocument();
  });

  it('one running stream with input_stats is singular', async () => {
    await signInAs('viewer');
    serve({ statuses: [statsStatus('a')] });
    renderUi(<Dashboard />);
    await screen.findByRole('region', { name: 'Ingest bitrate' });
    await waitFor(() => expect(cardText('Ingest bitrate')).toEqual(['4.5 Mbit/s', 'From 1 running stream']));
  });

  it('a policy refusing for want of GeoIP between two /metrics reads needs attention', async () => {
    await signInAs('viewer');
    let refused = 3;
    const geo = () =>
      [
        EXPOSITION.replace(/\n$/, ''),
        '# HELP openstreamer_policy_refused_total Play requests a policy refused, by reason.',
        '# TYPE openstreamer_policy_refused_total counter',
        `openstreamer_policy_refused_total{policy="geo-vn",reason="geoip_unavailable"} ${refused}`,
        '',
      ].join('\n');
    let down = false;
    serve(() => ({ statuses: [statsStatus('cam1')], metrics: down ? null : geo() }));
    const { client } = renderUi(<Dashboard />);
    expect(await screen.findByText('All streams are on air.')).toBeInTheDocument();
    // The first /metrics read is in: alone, it raises nothing.
    await waitFor(() => expect(cardText('Transcoders')).toEqual(['0', '0 streams have a ladder']));
    expect(screen.getByText('All streams are on air.')).toBeInTheDocument();
    refused = 5;
    await new Promise((r) => setTimeout(r, 5));
    await refetchOne(client, 'metrics');
    expect(await screen.findByRole('heading', { name: 'Needs attention (1)' })).toBeInTheDocument();
    const [line] = within(screen.getByRole('list', { name: 'Needs attention' })).getAllByRole('listitem');
    expect(line).toHaveTextContent(
      'Playback policy geo-vn refused 2 plays since the last read: no GeoIP database is in force (sessions.geoip_db).',
    );
    expect(line).toHaveAttribute('data-kind', 'policy');
    // The next read with no growth clears it.
    await new Promise((r) => setTimeout(r, 5));
    await refetchOne(client, 'metrics');
    expect(await screen.findByText('All streams are on air.')).toBeInTheDocument();
    // It grows again, then the reads fail: the line would go on saying "since the last read".
    refused = 6;
    await new Promise((r) => setTimeout(r, 5));
    await refetchOne(client, 'metrics');
    expect(await screen.findByRole('heading', { name: 'Needs attention (1)' })).toBeInTheDocument();
    down = true;
    await refetchOne(client, 'metrics');
    expect(await screen.findByText('All streams are on air.')).toBeInTheDocument();
    expect(cardText('Transcoders')).toEqual(['—', 'Metrics unavailable']);
  });
});
