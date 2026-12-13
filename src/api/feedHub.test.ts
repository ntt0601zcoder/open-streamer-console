import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Conn, FakeChannels, FakeLocks, frame, makeTab, RESET, settle, streamResponse } from '../test/feed';
import { json, mockFetch, signInForTest } from '../test/http';
import {
  feedName,
  HELLO_WAIT_MS,
  HIDDEN_LEADER_MS,
  type JoinOptions,
  joinFeed,
  joinFeedWith,
  PER_TAB_FEED_WARNING,
  SEEN_IDS,
  sharedFeed,
} from './feedHub';
import { signOut } from './session';
import type { FeedEvent, FeedState } from './sse';

const URL0 = 'http://10.0.0.5:8081';
const NAME = feedName(URL0, 'alice');
let conns: Conn[];
let answers: (() => Response)[];
let world: { locks: FakeLocks | null; channels: FakeChannels };
let closers: (() => void)[];

beforeEach(async () => {
  await signInForTest();
  conns = [];
  answers = [];
  closers = [];
  world = { locks: new FakeLocks(), channels: new FakeChannels() };
  mockFetch((url, init) => {
    const next = answers.shift();
    if (next !== undefined) {
      conns.push({ url, signal: init.signal ?? undefined, push() {}, end() {}, aborted: () => true });
      return next();
    }
    const { res, conn } = streamResponse(init);
    conns.push({ url, ...conn });
    return res;
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  for (const c of closers) c();
  vi.useRealTimers();
  signOut('user');
});

function join(tab: ReturnType<typeof makeTab>, over: Partial<JoinOptions> = {}) {
  const events: FeedEvent[] = [];
  const states: FeedState[] = [];
  let resets = 0;
  const close = joinFeedWith(tab.env, {
    server: URL0,
    user: 'alice',
    onEvent: (e) => events.push(e),
    onReset: () => {
      resets++;
    },
    onState: (s) => states.push(s),
    ...over,
  });
  closers.push(close);
  return { events, states, resets: () => resets, close, ids: () => events.map((e) => e.id) };
}

const open = () => conns.filter((c) => !c.aborted());
const only = () => {
  const o = open();
  expect(o).toHaveLength(1);
  return o[0] as Conn;
};

describe('joinFeed', () => {
  it('a second tab does not open a second feed', async () => {
    const a = join(makeTab(world));
    await settle();
    const b = join(makeTab(world));
    await settle();
    expect(conns).toHaveLength(1);
    expect(a.close.perTab()).toBe(false);
    expect(b.close.perTab()).toBe(false);
    expect(conns[0]?.url).toBe(`${URL0}/api/v1/events?types=*,session.*`);
    conns[0]?.push(frame('b-1', 'stream.started') + frame('b-2', 'stream.stopped'));
    await settle();
    expect(a.ids()).toEqual(['b-1', 'b-2']);
    expect(b.ids()).toEqual(['b-1', 'b-2']);
    expect(a.states).toEqual(['follower', 'open']);
    expect(b.states).toEqual(['follower', 'open']);
    expect(world.locks?.requests.every((r) => r.name === NAME)).toBe(true);
  });

  it('the follower takes over when the leader lock is released', async () => {
    const a = join(makeTab(world));
    await settle();
    const b = join(makeTab(world));
    await settle();
    conns[0]?.push(frame('b-1', 'x.a'));
    await settle();
    a.close();
    await settle();
    expect(conns[0]?.aborted()).toBe(true);
    expect(conns).toHaveLength(2);
    expect(conns[1]?.url).toBe(`${URL0}/api/v1/events?types=*,session.*&last_id=b-1`);
    conns[1]?.push(frame('b-2', 'x.a'));
    await settle();
    expect(b.ids()).toEqual(['b-1', 'b-2']);
    expect(a.ids()).toEqual(['b-1']);
  });

  it('a hidden leader releases the lock; a visible follower leads and resumes from the last broadcast id with no gap', async () => {
    const tabA = makeTab(world);
    const a = join(tabA);
    await settle();
    const b = join(makeTab(world));
    await settle();
    for (let i = 1; i <= 5; i++) conns[0]?.push(frame(`b-${i}`, 'x.a'));
    await settle();
    tabA.setHidden(true);
    await vi.advanceTimersByTimeAsync(HIDDEN_LEADER_MS - 1);
    expect(only()).toBe(conns[0]);
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(conns[0]?.aborted()).toBe(true);
    expect(only().url).toBe(`${URL0}/api/v1/events?types=*,session.*&last_id=b-5`);
    for (let i = 6; i <= 8; i++) conns[1]?.push(frame(`b-${i}`, 'x.a'));
    await settle();
    const want = ['b-1', 'b-2', 'b-3', 'b-4', 'b-5', 'b-6', 'b-7', 'b-8'];
    expect(b.ids()).toEqual(want);
    expect(a.ids()).toEqual(want);
    expect(a.states.at(-1)).toBe('open');
    // A hidden tab never asks for the lock.
    expect(world.locks?.waiting(NAME)).toBe(0);
  });

  it('when the resume id is too old, the new leader reset reaches every tab', async () => {
    const tabA = makeTab(world);
    const a = join(tabA);
    await settle();
    const b = join(makeTab(world));
    await settle();
    conns[0]?.push(frame('old-3', 'x.a'));
    await settle();
    tabA.setHidden(true);
    await vi.advanceTimersByTimeAsync(HIDDEN_LEADER_MS);
    await settle();
    expect(conns[1]?.url).toContain('last_id=old-3');
    conns[1]?.push(RESET + frame('new-1', 'x.a'));
    await settle();
    expect(a.resets()).toBe(1);
    expect(b.resets()).toBe(1);
    expect(a.ids()).toEqual(['old-3', 'new-1']);
  });

  it('after a reset with no event since, the next leader resumes with no last_id (server m13)', async () => {
    const tabA = makeTab(world);
    join(tabA);
    await settle();
    const b = join(makeTab(world));
    await settle();
    conns[0]?.push(frame('old-3', 'x.a'));
    await settle();
    conns[0]?.push(RESET);
    await settle();
    expect(b.resets()).toBe(1);
    tabA.setHidden(true);
    await vi.advanceTimersByTimeAsync(HIDDEN_LEADER_MS);
    await settle();
    expect(only().url).toBe(`${URL0}/api/v1/events?types=*,session.*`);
  });

  it('the leader paused-full and reset reach followers', async () => {
    answers.push(() => json(503, {}, { 'Retry-After': '5' }));
    const a = join(makeTab(world));
    await settle();
    const b = join(makeTab(world));
    await settle();
    expect(a.states).toEqual(['follower', 'paused-full']);
    expect(b.states).toEqual(['follower', 'paused-full']);
    await vi.advanceTimersByTimeAsync(5000);
    await settle();
    expect(a.states.at(-1)).toBe('open');
    expect(b.states.at(-1)).toBe('open');
    only().push(RESET);
    await settle();
    expect(a.resets()).toBe(1);
    expect(b.resets()).toBe(1);
  });

  it('a tab that joins while the leader is paused-full shows Live updates paused at once', async () => {
    const a = join(makeTab(world));
    await settle();
    conns[0]?.push(frame('b-4', 'x.a'));
    await settle();
    answers.push(() => json(503, { error: { code: 'unavailable', message: 'too many event feeds are open' } }));
    conns[0]?.end();
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(a.states.at(-1)).toBe('paused-full');
    const tabB = makeTab(world);
    const b = join(tabB);
    await settle();
    expect(b.states).toEqual(['follower', 'paused-full']);
    const welcome = world.channels.posted.find((p) => (p.data as { t: string }).t === 'welcome');
    expect(welcome?.data).toEqual({ t: 'welcome', s: 'paused-full', lastId: 'b-4' });
    // No 1 s fallback fires for a tab that heard its leader.
    const n = world.locks?.requests.length;
    await vi.advanceTimersByTimeAsync(HELLO_WAIT_MS);
    expect(world.locks?.requests.length).toBe(n);
  });

  it('a late tab that heard no event resumes from the ID its hello learned', async () => {
    const a = join(makeTab(world));
    await settle();
    conns[0]?.push(frame('b-4', 'x.a'));
    await settle();
    const b = join(makeTab(world));
    await settle();
    expect(b.ids()).toEqual([]);
    a.close();
    await settle();
    expect(only().url).toBe(`${URL0}/api/v1/events?types=*,session.*&last_id=b-4`);
  });

  it('a visible tab whose hello gets no reply in 1 s queues no second lock request, and leads once the lock frees', async () => {
    // An outside holder that never answers hello: the tab's request waits.
    const free = world.locks?.holdExternally(NAME) ?? (() => {});
    await settle();
    const a = join(makeTab(world));
    await settle();
    expect(world.locks?.requests.filter((r) => r.name === NAME)).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(HELLO_WAIT_MS);
    await settle();
    // The fallback found a request waiting and did not queue another (R6).
    expect(world.locks?.requests).toHaveLength(2);
    expect(world.locks?.waiting(NAME)).toBe(1);
    expect(conns).toHaveLength(0);
    expect(a.states).toEqual(['follower']);
    free();
    await settle();
    expect(only().url).toBe(`${URL0}/api/v1/events?types=*,session.*`);
    expect(a.states.at(-1)).toBe('open');
  });

  it('a hand-off that replays events still in flight shows none twice', async () => {
    const a = join(makeTab(world));
    await settle();
    const tabB = makeTab(world);
    const b = join(tabB);
    const c = join(makeTab(world));
    await settle();
    conns[0]?.push(frame('b-1', 'x.a') + frame('b-2', 'x.a') + frame('b-3', 'x.a'));
    await settle();
    // b-4 and b-5 reach C, but are still in flight to B when A goes.
    const letThrough = world.channels.hold(tabB.channels[0] as never);
    conns[0]?.push(frame('b-4', 'x.a') + frame('b-5', 'x.a'));
    await settle();
    expect(c.ids()).toEqual(['b-1', 'b-2', 'b-3', 'b-4', 'b-5']);
    a.close();
    await settle();
    // B leads from b-3, the last it heard, and the server replays b-4 and b-5.
    const lead = only();
    expect(lead.url).toContain('last_id=b-3');
    lead.push(frame('b-4', 'x.a') + frame('b-5', 'x.a') + frame('b-6', 'x.a'));
    await settle();
    letThrough();
    await settle();
    expect(b.ids()).toEqual(['b-1', 'b-2', 'b-3', 'b-4', 'b-5', 'b-6']);
    expect(c.ids()).toEqual(['b-1', 'b-2', 'b-3', 'b-4', 'b-5', 'b-6']);
  });

  it('remembers the last 256 IDs only', async () => {
    const a = join(makeTab(world));
    await settle();
    let text = '';
    for (let i = 1; i <= SEEN_IDS + 1; i++) text += frame(`b-${i}`, 'x.a');
    only().push(text);
    await settle();
    // b-1 has left the window and shows again; b-257 is still in it.
    only().push(frame('b-1', 'x.a') + frame(`b-${SEEN_IDS + 1}`, 'x.a'));
    await settle();
    expect(a.ids()).toHaveLength(SEEN_IDS + 2);
    expect(a.ids().at(-1)).toBe('b-1');
  });

  it('setFilter changes what this tab shows, with no new connection', async () => {
    const a = join(makeTab(world));
    await settle();
    only().push(frame('b-1', 'session.opened') + frame('b-2', 'stream.started'));
    await settle();
    expect(a.ids()).toEqual(['b-2']);
    a.close.setFilter(['session.*']);
    only().push(frame('b-3', 'session.closed') + frame('b-4', 'stream.stopped'));
    await settle();
    expect(a.ids()).toEqual(['b-2', 'b-3']);
    a.close.setFilter([]);
    only().push(frame('b-5', 'session.opened') + frame('b-6', 'stream.started'));
    await settle();
    expect(a.ids()).toEqual(['b-2', 'b-3', 'b-6']);
    expect(conns).toHaveLength(1);
  });

  it('a lock request that fails other than by an abort feeds the tab itself', async () => {
    const locks = world.locks as FakeLocks;
    const tab = makeTab(world);
    tab.env.locks = {
      request: (name, options, cb) => {
        locks.requests.push({ name, ...(options.signal === undefined ? {} : { signal: options.signal }) });
        void cb;
        return Promise.reject(new DOMException('no', 'SecurityError'));
      },
    };
    let told = 0;
    const a = join(tab, {
      onPerTab: () => {
        told++;
      },
    });
    await settle();
    expect(only().url).toBe(`${URL0}/api/v1/events?types=*,session.*`);
    expect(tab.channels[0]).toMatchObject({ closed: true });
    // The page learns it, to say this tab uses its own connection.
    expect(told).toBe(1);
    expect(a.close.perTab()).toBe(true);
    const posted = world.channels.posted.length;
    only().push(frame('b-1', 'x.a'));
    await settle();
    expect(a.ids()).toEqual(['b-1']);
    expect(world.channels.posted).toHaveLength(posted);
    expect(a.states.at(-1)).toBe('open');
    // The 1 s hello fallback was cancelled with the channel.
    await vi.advanceTimersByTimeAsync(HELLO_WAIT_MS);
    expect(conns).toHaveLength(1);
  });

  it('with no other tab, a visible tab leads within the hello wait', async () => {
    const a = join(makeTab(world));
    await vi.advanceTimersByTimeAsync(HELLO_WAIT_MS);
    await settle();
    expect(only().url).toBe(`${URL0}/api/v1/events?types=*,session.*`);
    expect(world.locks?.requests).toHaveLength(1);
    expect(a.states).toEqual(['follower', 'open']);
  });

  it('a tab on another server or user receives nothing', async () => {
    const a = join(makeTab(world));
    await settle();
    const other = join(makeTab(world), { user: 'bob' });
    const elsewhere = join(makeTab(world), { server: 'http://10.0.0.6:8081' });
    await settle();
    // Each (server, user) elects its own leader.
    expect(conns).toHaveLength(3);
    conns[0]?.push(frame('b-1', 'x.a'));
    await settle();
    expect(a.ids()).toEqual(['b-1']);
    expect(other.ids()).toEqual([]);
    expect(elsewhere.ids()).toEqual([]);
    expect(new Set(world.locks?.requests.map((r) => r.name))).toEqual(
      new Set([NAME, feedName(URL0, 'bob'), feedName('http://10.0.0.6:8081', 'alice')]),
    );
  });

  it('a follower hidden while waiting aborts its lock request', async () => {
    join(makeTab(world));
    await settle();
    const tabB = makeTab(world);
    join(tabB);
    await settle();
    const req = world.locks?.requests[1];
    expect(req?.signal?.aborted).toBe(false);
    tabB.setHidden(true);
    expect(req?.signal?.aborted).toBe(true);
    expect(world.locks?.waiting(NAME)).toBe(0);
    // The leader goes; the hidden tab is never granted the lock.
    closers[0]?.();
    await settle();
    expect(world.locks?.isHeld(NAME)).toBe(false);
    expect(open()).toHaveLength(0);
    tabB.setHidden(false);
    await settle();
    expect(open()).toHaveLength(1);
  });

  it('the client-side * leaves out session.*, as the server does', async () => {
    const a = join(makeTab(world));
    await settle();
    only().push(frame('b-1', 'session.opened') + frame('b-2', 'stream.started') + frame('b-3', 'session.closed'));
    await settle();
    expect(a.ids()).toEqual(['b-2']);
  });

  it('a follower asking for session.* receives session events while the leader page did not ask', async () => {
    const a = join(makeTab(world), { filter: ['*'] });
    await settle();
    const b = join(makeTab(world), { filter: ['session.*'] });
    await settle();
    expect(only().url).toBe(`${URL0}/api/v1/events?types=*,session.*`);
    only().push(frame('b-1', 'session.opened') + frame('b-2', 'stream.started'));
    await settle();
    expect(a.ids()).toEqual(['b-2']);
    expect(b.ids()).toEqual(['b-1']);
  });

  it('a hidden tab does not request the lock; visible again, it does', async () => {
    const tab = makeTab(world, true);
    const a = join(tab);
    await vi.advanceTimersByTimeAsync(HELLO_WAIT_MS * 5);
    await settle();
    expect(world.locks?.requests).toHaveLength(0);
    expect(conns).toHaveLength(0);
    expect(a.states).toEqual(['hidden']);
    tab.setHidden(false);
    await settle();
    expect(world.locks?.requests).toHaveLength(1);
    expect(only().url).toBe(`${URL0}/api/v1/events?types=*,session.*`);
    expect(a.states).toEqual(['hidden', 'follower', 'open']);
  });

  it('when the leader steps down and every tab is hidden, followers stop showing live', async () => {
    const tabA = makeTab(world);
    const a = join(tabA);
    await settle();
    const b = join(makeTab(world, true));
    await settle();
    expect(b.states).toEqual(['hidden', 'open']);
    tabA.setHidden(true);
    await vi.advanceTimersByTimeAsync(HIDDEN_LEADER_MS);
    await settle();
    expect(open()).toHaveLength(0);
    expect(a.states.at(-1)).toBe('hidden');
    expect(b.states.at(-1)).toBe('hidden');
  });

  it('a leader visible again within 60 s keeps the lead', async () => {
    const tab = makeTab(world);
    join(tab);
    await settle();
    tab.setHidden(true);
    await vi.advanceTimersByTimeAsync(HIDDEN_LEADER_MS - 1000);
    tab.setHidden(false);
    await vi.advanceTimersByTimeAsync(HIDDEN_LEADER_MS * 2);
    await settle();
    expect(only()).toBe(conns[0]);
  });
});

describe('joinFeed without Web Locks (P-9)', () => {
  it('each tab opens its own feed, hidden tabs close theirs after 60 s, and the warning is offered', async () => {
    world.locks = null;
    const tabA = makeTab(world);
    const a = join(tabA);
    const b = join(makeTab(world));
    await settle();
    expect(conns).toHaveLength(2);
    expect(world.channels.posted).toHaveLength(0);
    conns[0]?.push(frame('b-1', 'x.a'));
    conns[1]?.push(frame('b-1', 'x.a'));
    await settle();
    expect(a.ids()).toEqual(['b-1']);
    expect(b.ids()).toEqual(['b-1']);
    tabA.setHidden(true);
    await vi.advanceTimersByTimeAsync(HIDDEN_LEADER_MS);
    expect(conns[0]?.aborted()).toBe(true);
    expect(a.states.at(-1)).toBe('hidden');
    tabA.setHidden(false);
    await settle();
    expect(conns[2]?.url).toBe(`${URL0}/api/v1/events?types=*,session.*&last_id=b-1`);
    expect(PER_TAB_FEED_WARNING).toContain('each tab opens its own live feed');
  });

  it('past the user cap, a tab shows paused-full', async () => {
    world.locks = null;
    answers.push(() => json(503, {}, { 'Retry-After': '5' }));
    const a = join(makeTab(world));
    await settle();
    expect(a.states).toEqual(['paused-full']);
  });

  it('the browser env shares the feed only with Web Locks and BroadcastChannel', async () => {
    expect('locks' in navigator).toBe(false);
    expect(sharedFeed()).toBe(false);
    // jsdom has no Web Locks: joinFeed takes the per-tab path.
    const states: FeedState[] = [];
    const close = joinFeed({
      server: URL0,
      user: 'alice',
      onEvent: () => {},
      onReset: () => {},
      onState: (s) => states.push(s),
    });
    await settle();
    expect(conns).toHaveLength(1);
    expect(states).toEqual(['open']);
    close();
    expect(conns[0]?.aborted()).toBe(true);

    const locks = new FakeLocks();
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
    try {
      expect(sharedFeed()).toBe(true);
      const close2 = joinFeed({ server: URL0, user: 'alice', onEvent: () => {}, onReset: () => {}, onState: () => {} });
      await settle();
      expect(locks.requests).toHaveLength(1);
      expect(conns).toHaveLength(2);
      document.dispatchEvent(new Event('visibilitychange'));
      close2();
      await settle();
      expect(locks.isHeld(NAME)).toBe(false);
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });
});
