import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { matchAny } from '../../api/events';
import {
  browserEnv,
  type FeedEvent,
  type FeedHandle,
  type FeedState,
  type HubEnv,
  joinFeedWith,
  LEADER_TYPES,
} from '../../api/feedHub';
import { setFeedState } from '../../api/freshness';
import { useSession } from '../../api/queries';
import { refreshSession } from '../../api/session';
import { type Invalidator, makeInvalidator } from './invalidate';

/** The most events a tab keeps to show, newest first. */
export const RECENT_MAX = 500;
/** What a tab shows until it chooses: every family but the opt-in ones (session.*). */
export const DEFAULT_FILTER: readonly string[] = ['*'];

export interface LiveFeedSnapshot {
  state: FeedState;
  /** The events this tab's filter took, newest first, at most RECENT_MAX. */
  recent: FeedEvent[];
  /** How many events the filter has taken since the feed began (counts past RECENT_MAX). */
  total: number;
  filter: readonly string[];
  /** This tab opens its own feed (no Web Locks, or a lock request that failed). */
  perTab: boolean;
}

const IDLE: LiveFeedSnapshot = { state: 'closed', recent: [], total: 0, filter: DEFAULT_FILTER, perTab: false };

/**
 * One tab's live feed for one (server, user): it joins the shared feed
 * (joinFeed) taking every family, LEADER_TYPES, so that each event
 * invalidates the reads it changes (invalidationsFor, coalesced, and only
 * marked stale while the tab is hidden) whatever
 * this tab shows. The filter applies only to what it keeps to show
 * (recent), so changing it opens no connection and changes no other tab.
 *
 * A reset, and every return to 'open' (the feed may have missed events
 * while it was not open), invalidate everything. The first 'open' after
 * the feed starts does not (m10): the pages read everything as they
 * mounted, at sign-in. Unless it follows a drop (retrying, paused-full,
 * unavailable), which may hide a gap.
 *
 * The session itself (role, mint list, endpoints) is read again
 * (refreshSession, I3) on the same occasions, and on config.applied and
 * server.started: a config apply can change the user's role, and a
 * restart the listeners' ports.
 */
export class LiveFeed {
  private snap: LiveFeedSnapshot;
  private handle: FeedHandle | null = null;
  private inv: Invalidator;
  private queue: FeedEvent[] = [];
  private flushing = false;
  private stopped = false;
  // Whether the feed has been open, or dropped, since it started: until then an open is the first.
  private settled = false;
  private refresh: () => void;

  constructor(
    private o: {
      server: string;
      user: string;
      client: QueryClient;
      env?: HubEnv;
      onChange?(): void;
      onState?(s: FeedState): void;
      /** Reads the session again; refreshSession by default. */
      refresh?(): void;
    },
  ) {
    this.refresh = o.refresh ?? (() => void refreshSession());
    const env = o.env ?? browserEnv();
    this.o.env = env;
    this.snap = { ...IDLE, perTab: env.locks === null };
    this.inv = makeInvalidator(o.client, { server: { url: o.server }, user: o.user });
  }

  start(): void {
    if (this.handle !== null || this.stopped) return;
    this.handle = joinFeedWith(this.o.env as HubEnv, {
      server: this.o.server,
      user: this.o.user,
      filter: [...LEADER_TYPES],
      onEvent: (e) => this.onEvent(e),
      onReset: () => this.catchUp(),
      onState: (s) => this.onState(s),
      onPerTab: () => this.set({ perTab: true }),
    });
  }

  stop(): void {
    this.stopped = true;
    this.handle?.();
    this.handle = null;
    this.inv.cancel();
    this.queue = [];
  }

  getSnapshot = (): LiveFeedSnapshot => this.snap;

  setFilter(types: readonly string[]): void {
    const filter = [...types];
    // What no longer matches leaves the list; the total keeps counting.
    this.set({ filter, recent: this.snap.recent.filter((e) => matches(filter, e.type)) });
  }

  private set(p: Partial<LiveFeedSnapshot>) {
    this.snap = { ...this.snap, ...p };
    this.o.onChange?.();
  }

  /** Everything may have changed: every read, and the session. */
  private catchUp() {
    this.inv.all();
    this.refresh();
  }

  private onState(s: FeedState) {
    const was = this.snap.state;
    this.set({ state: s });
    this.o.onState?.(s);
    if (s === 'retrying' || s === 'paused-full' || s === 'unavailable') this.settled = true;
    if (s !== 'open' || was === 'open') return;
    // The first open after the start: what the pages read at sign-in is current (m10).
    if (this.settled) this.catchUp();
    this.settled = true;
  }

  private onEvent(e: FeedEvent) {
    if (e.type === 'config.applied' || e.type === 'server.started') this.refresh();
    this.inv.event(e);
    if (!matches(this.snap.filter, e.type)) return;
    // Events of one chunk land in one update.
    this.queue.push(e);
    if (this.flushing) return;
    this.flushing = true;
    queueMicrotask(() => {
      this.flushing = false;
      if (this.stopped || this.queue.length === 0) return;
      const fresh = this.queue.reverse();
      this.queue = [];
      this.set({
        recent: [...fresh, ...this.snap.recent].slice(0, RECENT_MAX),
        total: this.snap.total + fresh.length,
      });
    });
  }
}

/** An empty filter takes nothing (every family unchecked); joinFeed's own default would take '*'. */
const matches = (filter: readonly string[], type: string) => filter.length > 0 && matchAny(filter, type);

/** The tab's one feed, shared by every useLiveFeed while one is mounted. */
let current: { key: string; feed: LiveFeed; refs: number } | null = null;
let testEnv: HubEnv | null = null;
const subs = new Set<() => void>();
const notify = () => {
  for (const cb of [...subs]) cb();
};

/** Tests: the HubEnv the next feed uses (simulated tabs); null for the browser's. */
export function setLiveFeedEnv(env: HubEnv | null): void {
  testEnv = env;
}

function acquire(server: string, user: string, client: QueryClient): () => void {
  const key = `${server}\n${user}`;
  if (current !== null && current.key !== key) {
    current.feed.stop();
    current = null;
  }
  if (current === null) {
    const feed = new LiveFeed({
      server,
      user,
      client,
      ...(testEnv === null ? {} : { env: testEnv }),
      onChange: notify,
      onState: setFeedState,
    });
    current = { key, feed, refs: 0 };
    feed.start();
    notify();
  }
  const mine = current;
  mine.refs++;
  return () => {
    mine.refs--;
    if (mine.refs > 0 || current !== mine) return;
    mine.feed.stop();
    current = null;
    setFeedState('closed');
    notify();
  };
}

const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
};
const snapshot = () => current?.feed.getSnapshot() ?? IDLE;

export interface LiveFeedView extends LiveFeedSnapshot {
  /** This tab's filter of what it shows: M6.3 patterns; changes nothing else. */
  setFilter(types: string[]): void;
}

/**
 * The live feed of the signed-in (server, user), for a viewer or an
 * editor (the token role has no feed). The app mounts it for the whole
 * session, so the tab has one feed whatever page it shows; the Events
 * page reads the same one.
 */
export function useLiveFeed(): LiveFeedView {
  const s = useSession();
  const client = useQueryClient();
  const server = s?.server.url;
  const user = s?.user;
  // Whether this session reads the feed: a refreshed role between viewer and editor keeps the same feed.
  const reader = s !== null && s.role !== 'token';
  useEffect(() => {
    if (server === undefined || user === undefined || !reader) return;
    return acquire(server, user, client);
  }, [server, user, reader, client]);
  const snap = useSyncExternalStore(subscribe, snapshot, snapshot);
  const setFilter = useCallback((types: string[]) => current?.feed.setFilter(types), []);
  return { ...snap, setFilter };
}
