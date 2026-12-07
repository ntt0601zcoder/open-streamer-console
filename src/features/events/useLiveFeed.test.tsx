import { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedState } from '../../api/feedHub';
import { feedState } from '../../api/freshness';
import { POLL_MS, SAFETY_POLL_MS, useSessions, useStreams, useWebhooks } from '../../api/queries';
import { type Session, signOut } from '../../api/session';
import { Slate } from '../../app/Slate';
import { type Conn, FakeChannels, FakeLocks, frame, makeTab, RESET, settle, streamResponse } from '../../test/feed';
import { json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { COALESCE_MS } from './invalidate';
import { LiveFeed, RECENT_MAX, setLiveFeedEnv, useLiveFeed } from './useLiveFeed';

const URL0 = 'http://10.0.0.5:8081';
let conns: Conn[];
let answers: (() => Response)[];
let fetched: string[];
let world: { locks: FakeLocks | null; channels: FakeChannels };
let feeds: LiveFeed[];
let session: Session;

beforeEach(async () => {
  session = await signInAs('editor');
  conns = [];
  answers = [];
  fetched = [];
  feeds = [];
  world = { locks: new FakeLocks(), channels: new FakeChannels() };
  mockFetch((url, init) => {
    const path = new URL(url).pathname;
    if (path === '/api/v1/events') {
      const next = answers.shift();
      if (next !== undefined) return next();
      const { res, conn } = streamResponse(init);
      conns.push({ url, ...conn });
      return res;
    }
    fetched.push(path);
    if (path === '/api/v1/streams') return json(200, { streams: [], runtime: [] });
    if (path === '/api/v1/sessions') return json(200, { sessions: [], total: 0 });
    if (path === '/api/v1/status') return json(200, { streams: [] });
    if (path === '/api/v1/webhooks') return json(200, { events: { published: 0, dropped: 0 }, targets: [] });
    return json(404, { error: { code: 'not_found', message: 'no' } });
  });
});

afterEach(() => {
  for (const f of feeds) f.stop();
  setLiveFeedEnv(null);
  vi.useRealTimers();
  signOut('user');
});

/** A tab's LiveFeed on the shared fake locks and channels. */
function tab(client = new QueryClient()) {
  const t = makeTab(world);
  const f = new LiveFeed({ server: URL0, user: 'alice', client, env: t.env });
  feeds.push(f);
  f.start();
  return f;
}

const types = (f: LiveFeed) => f.getSnapshot().recent.map((e) => e.type);

describe('LiveFeed', () => {
  it('keeps 500', async () => {
    const a = tab();
    await settle();
    const conn = conns[0] as Conn;
    let text = '';
    for (let i = 1; i <= RECENT_MAX + 20; i++) text += frame(`b-${i}`, 'stream.started', 'cam1');
    conn.push(text);
    await settle();
    const s = a.getSnapshot();
    expect(RECENT_MAX).toBe(500);
    expect(s.recent).toHaveLength(500);
    // Newest first; the oldest 20 went.
    expect(s.recent[0]?.id).toBe('b-520');
    expect(s.recent.at(-1)?.id).toBe('b-21');
    expect(s.total).toBe(520);
  });

  it('session.* shown only when chosen, filtered in this tab, with no new connection', async () => {
    const a = tab();
    await settle();
    const b = tab();
    await settle();
    expect(conns).toHaveLength(1);
    // The one connection takes every family, session.* included, for every tab.
    expect(conns[0]?.url).toBe(`${URL0}/api/v1/events?types=*,session.*`);
    conns[0]?.push(frame('b-1', 'session.started', 'cam1') + frame('b-2', 'stream.started', 'cam1'));
    await settle();
    expect(types(a)).toEqual(['stream.started']);
    a.setFilter(['*', 'session.*']);
    conns[0]?.push(frame('b-3', 'session.ended', 'cam1') + frame('b-4', 'stream.stopped', 'cam1'));
    await settle();
    expect(types(a)).toEqual(['stream.stopped', 'session.ended', 'stream.started']);
    // The other tab's filter is its own.
    expect(types(b)).toEqual(['stream.stopped', 'stream.started']);
    // Only sessions: what no longer matches leaves the list.
    a.setFilter(['session.*']);
    expect(types(a)).toEqual(['session.ended']);
    // No family: nothing.
    a.setFilter([]);
    conns[0]?.push(frame('b-5', 'stream.started', 'cam1'));
    await settle();
    expect(types(a)).toEqual([]);
    expect(conns).toHaveLength(1);
    expect(conns.filter((c) => !c.aborted())).toHaveLength(1);
  });

  it('follower tabs receive events from the leader, and invalidate on their own side', async () => {
    const leaderClient = new QueryClient();
    const followerClient = new QueryClient();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const spy = vi.spyOn(followerClient, 'invalidateQueries').mockResolvedValue();
    const a = tab(leaderClient);
    await settle();
    const b = tab(followerClient);
    await settle();
    expect(conns).toHaveLength(1);
    expect(b.getSnapshot().state).toBe('open');
    // Joining open invalidates everything once (a gap may lie behind it): let that pass.
    await vi.advanceTimersByTimeAsync(COALESCE_MS);
    spy.mockClear();
    conns[0]?.push(frame('b-1', 'webhook.test') + frame('b-2', 'stream.failed', 'cam7'));
    await settle();
    expect(types(b)).toEqual(['stream.failed', 'webhook.test']);
    expect(types(a)).toEqual(['stream.failed', 'webhook.test']);
    await vi.advanceTimersByTimeAsync(COALESCE_MS);
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([
      [URL0, 'alice', 'webhooks'],
      [URL0, 'alice', 'status'],
    ]);
    // A reset the leader hears reaches the follower: everything.
    spy.mockClear();
    conns[0]?.push(RESET);
    await settle();
    await vi.advanceTimersByTimeAsync(COALESCE_MS);
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([[URL0, 'alice']]);
  });

  it('a lock request that fails other than by an abort marks the tab as feeding itself', async () => {
    const t = makeTab(world);
    t.env.locks = { request: () => Promise.reject(new DOMException('no', 'SecurityError')) };
    const f = new LiveFeed({ server: URL0, user: 'alice', client: new QueryClient(), env: t.env });
    feeds.push(f);
    expect(f.getSnapshot().perTab).toBe(false);
    f.start();
    await settle();
    expect(f.getSnapshot().perTab).toBe(true);
    expect(conns).toHaveLength(1);
  });
});

/** The app's use: the slate's notice, and two live reads. */
function Harness({ s }: { s: Session }) {
  const feed = useLiveFeed();
  useStreams({ live: true });
  useSessions({}, { live: true });
  return <Slate session={s} page="Streams" feed={feed.state} />;
}

function HooksHarness() {
  useLiveFeed();
  useWebhooks({ live: true });
  return null;
}

const intervalOf = (client: QueryClient, tail: string) =>
  client
    .getQueryCache()
    .getAll()
    .find((q) => q.queryKey[2] === tail)?.options;

describe('useLiveFeed', () => {
  it('paused-full shows "Live updates paused: too many open feeds" and polling continues', async () => {
    setLiveFeedEnv(makeTab(world).env);
    answers.push(() =>
      json(503, { error: { code: 'unavailable', message: 'too many event feeds are open' } }, { 'Retry-After': '5' }),
    );
    const { client, unmount } = renderUi(<Harness s={session} />);
    expect(await screen.findByText('Live updates paused: too many open feeds')).toBeInTheDocument();
    expect(feedState()).toBe<FeedState>('paused-full');
    expect(intervalOf(client, 'streams')).toMatchObject({
      refetchInterval: POLL_MS,
      refetchIntervalInBackground: false,
    });
    expect(intervalOf(client, 'sessions')).toMatchObject({ refetchInterval: POLL_MS });
    unmount();
    expect(feedState()).toBe('closed');
  });

  it('the poll stops while the feed is open and resumes on retrying', async () => {
    setLiveFeedEnv(makeTab(world).env);
    const { client, unmount } = renderUi(<Harness s={session} />);
    await waitFor(() => expect(feedState()).toBe('open'));
    // Open: invalidation, plus the 30 s safety poll.
    await waitFor(() => expect(intervalOf(client, 'streams')).toMatchObject({ refetchInterval: SAFETY_POLL_MS }));
    expect(SAFETY_POLL_MS).toBe(30_000);
    expect(screen.queryByText(/Live updates/)).toBeNull();
    // The connection drops: retrying, and the 5 s poll is back.
    act(() => conns[0]?.end());
    await waitFor(() => expect(feedState()).toBe('retrying'));
    await waitFor(() => expect(intervalOf(client, 'streams')).toMatchObject({ refetchInterval: POLL_MS }));
    expect(screen.getByText('Live updates lost. Reconnecting.')).toBeInTheDocument();
    unmount();
  });

  it('a burst of 50 session events refetches each key once', async () => {
    setLiveFeedEnv(makeTab(world).env);
    const { unmount } = renderUi(<Harness s={session} />);
    await waitFor(() => expect(feedState()).toBe('open'));
    const count = (path: string) => fetched.filter((p) => p === path).length;
    // The return to open invalidates everything once (a gap may lie behind it): let that pass.
    await waitFor(() => expect(count('/api/v1/sessions')).toBe(2), { timeout: 3000 });
    // From here the coalescer's clock is the test's: no real waiting.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const before = { sessions: count('/api/v1/sessions'), streams: count('/api/v1/streams') };
    let text = '';
    for (let i = 1; i <= 50; i++) text += frame(`b-${i}`, i % 2 === 0 ? 'session.started' : 'session.ended', 'cam1');
    act(() => conns[0]?.push(text));
    await settle();
    // Nothing before the window ends.
    await act(() => vi.advanceTimersByTimeAsync(COALESCE_MS - 1));
    expect(count('/api/v1/sessions')).toBe(before.sessions);
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(() => settle(60));
    expect(count('/api/v1/sessions')).toBe(before.sessions + 1);
    // A second window passes with nothing pending: still one refetch.
    await act(() => vi.advanceTimersByTimeAsync(COALESCE_MS * 3));
    await act(() => settle(60));
    expect(count('/api/v1/sessions')).toBe(before.sessions + 1);
    // /streams is not a session read.
    expect(count('/api/v1/streams')).toBe(before.streams);
    unmount();
  });

  it('while the feed is open, any event reads the webhook state again (its counts move)', async () => {
    setLiveFeedEnv(makeTab(world).env);
    const { unmount } = renderUi(<HooksHarness />);
    await waitFor(() => expect(feedState()).toBe('open'));
    const count = () => fetched.filter((p) => p === '/api/v1/webhooks').length;
    // The return to open reads everything again once: let that pass.
    await waitFor(() => expect(count()).toBe(2), { timeout: 3000 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // Not a webhook event: a stream's input failed, and the bus queued it to every target.
    act(() => conns[0]?.push(frame('b-1', 'input.failed', 'cam1') + frame('b-2', 'stream.failed', 'cam1')));
    await settle();
    await act(() => vi.advanceTimersByTimeAsync(COALESCE_MS));
    await act(() => settle(60));
    expect(count()).toBe(3);
    unmount();
  });

  it('the token role opens no feed', async () => {
    const s = await signInAs('token');
    setLiveFeedEnv(makeTab(world).env);
    const { unmount } = renderUi(<Harness s={s} />);
    await settle();
    expect(conns).toHaveLength(0);
    expect(feedState()).toBe('closed');
    unmount();
  });
});
