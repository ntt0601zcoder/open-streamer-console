import { matchAny } from './events';
import { type FeedEvent, type FeedState, openFeed } from './sse';

export type { FeedEvent, FeedState } from './sse';

/**
 * One live feed per browser per (server, user) (R-CN12, I-4). The tab that
 * holds the Web Lock osc-feed:<url>:<user> leads: it opens the one
 * connection, with types=*,session.*, and fans its events, its state and
 * its resets out over the BroadcastChannel of the same name. Each tab
 * filters on its own side.
 *
 * - A joining tab posts hello; the leader answers with its state and last
 *   event ID, so a late tab learns "paused" at once (R4-3).
 * - A visible tab requests the lock; a hidden one never does. A tab that
 *   becomes hidden while its request waits aborts it, and asks again when
 *   visible (R3-2c).
 * - A visible tab whose hello gets no answer in 1 s requests the lock,
 *   unless its request is already waiting: never a second one (R5-2, R6).
 * - A leader hidden for 60 s closes its feed and releases the lock; the
 *   next leader resumes from the last event ID it heard (R3-5).
 * - Without Web Locks or BroadcastChannel (a page that is not a secure
 *   context, P-9) each tab opens its own feed with the same visibility
 *   rule, and the UI shows PER_TAB_FEED_WARNING.
 */

/** What the leader subscribes to, whatever its own page shows (N-1). */
export const LEADER_TYPES: readonly string[] = ['*', 'session.*'];
export const HELLO_WAIT_MS = 1_000;
export const HIDDEN_LEADER_MS = 60_000;

export const PER_TAB_FEED_WARNING =
  "This page isn't on HTTPS or localhost, so each tab opens its own live feed. " +
  'The server allows 4 per user: past that, live updates pause.';

/** The channel and lock name of a (server, user). */
export function feedName(server: string, user: string): string {
  return `osc-feed:${server}:${user}`;
}

export interface LocksLike {
  request(name: string, options: { signal?: AbortSignal }, cb: (lock: unknown) => Promise<void>): Promise<unknown>;
}

export interface ChannelLike {
  postMessage(m: unknown): void;
  onmessage: ((e: MessageEvent) => void) | null;
  close(): void;
}

/** What joinFeed needs of the page; tests give each simulated tab its own. */
export interface HubEnv {
  /** null where the page has no Web Locks (not a secure context). */
  locks: LocksLike | null;
  channel(name: string): ChannelLike;
  hidden(): boolean;
  onVisibility(cb: () => void): () => void;
  openFeed: typeof openFeed;
}

type Msg =
  | { t: 'event'; e: FeedEvent }
  | { t: 'state'; s: FeedState }
  | { t: 'reset' }
  | { t: 'hello' }
  | { t: 'welcome'; s: FeedState | null; lastId?: string }
  | { t: 'bye' };

function browserLocks(): LocksLike | null {
  if (typeof BroadcastChannel === 'undefined' || typeof navigator === 'undefined') return null;
  const locks = (navigator as { locks?: LocksLike }).locks;
  return locks ?? null;
}

/** Whether this page shares one feed between its tabs; false shows PER_TAB_FEED_WARNING. */
export function sharedFeed(): boolean {
  return browserLocks() !== null;
}

export function browserEnv(): HubEnv {
  return {
    locks: browserLocks(),
    channel: (name) => new BroadcastChannel(name),
    hidden: () => document.visibilityState === 'hidden',
    onVisibility: (cb) => {
      document.addEventListener('visibilitychange', cb);
      return () => document.removeEventListener('visibilitychange', cb);
    },
    openFeed,
  };
}

export interface JoinOptions {
  server: string;
  user: string;
  /** M6.3 patterns, ['*'] by default; applied in this tab only. */
  filter?: string[];
  onEvent(e: FeedEvent): void;
  onReset(): void;
  onState(s: FeedState): void;
}

export function joinFeed(o: JoinOptions): () => void {
  return joinFeedWith(browserEnv(), o);
}

export function joinFeedWith(env: HubEnv, o: JoinOptions): () => void {
  const name = feedName(o.server, o.user);
  const filter = o.filter !== undefined && o.filter.length > 0 ? [...o.filter] : ['*'];
  const locks = env.locks;
  const ch = locks === null ? null : env.channel(name);

  let closed = false;
  let lastId: string | undefined;
  let leading = false;
  let ownState: FeedState | null = null;
  let leaderState: FeedState | null = null;
  let reported: FeedState | null = null;
  let pending: AbortController | null = null;
  let release: (() => void) | null = null;
  let stopFeed: (() => void) | null = null;
  let helloTimer: ReturnType<typeof setTimeout> | undefined;
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined;

  const post = (m: Msg) => {
    if (!closed) ch?.postMessage(m);
  };

  const report = () => {
    if (closed) return;
    const s = leading ? ownState : (leaderState ?? (env.hidden() ? 'hidden' : 'follower'));
    if (s === null || s === reported) return;
    reported = s;
    o.onState(s);
  };

  const deliver = (e: FeedEvent) => {
    if (closed || e.id === lastId) return;
    lastId = e.id;
    if (matchAny(filter, e.type)) o.onEvent(e);
  };

  const stopHiddenTimer = () => {
    if (hiddenTimer !== undefined) clearTimeout(hiddenTimer);
    hiddenTimer = undefined;
  };

  const stopHelloTimer = () => {
    if (helloTimer !== undefined) clearTimeout(helloTimer);
    helloTimer = undefined;
  };

  const stepDown = () => {
    if (!leading) return;
    leading = false;
    stopHiddenTimer();
    stopFeed?.();
    stopFeed = null;
    ownState = null;
    leaderState = null;
    post({ t: 'bye' });
    release?.();
    release = null;
    report();
  };

  const lead = () => {
    leading = true;
    ownState = null;
    leaderState = null;
    stopHelloTimer();
    stopFeed = env.openFeed({
      types: [...LEADER_TYPES],
      ...(lastId === undefined ? {} : { lastId }),
      onEvent: (e) => {
        post({ t: 'event', e });
        deliver(e);
      },
      onReset: () => {
        post({ t: 'reset' });
        if (!closed) o.onReset();
      },
      onState: (s) => {
        ownState = s;
        post({ t: 'state', s });
        report();
      },
    });
    if (env.hidden()) armHidden();
  };

  const armHidden = () => {
    if (hiddenTimer !== undefined) return;
    hiddenTimer = setTimeout(() => {
      hiddenTimer = undefined;
      stepDown();
    }, HIDDEN_LEADER_MS);
  };

  /** Asks for the lead: never while hidden, leading or already waiting (R6). */
  const request = () => {
    if (closed || leading || pending !== null || env.hidden()) return;
    if (locks === null) {
      lead();
      return;
    }
    const ac = new AbortController();
    pending = ac;
    locks
      .request(name, { signal: ac.signal }, () => {
        if (pending === ac) pending = null;
        // Granted as it closed or hid: hand the lock straight back.
        if (closed || ac.signal.aborted || env.hidden()) return Promise.resolve();
        return new Promise<void>((resolve) => {
          release = resolve;
          lead();
        });
      })
      .catch(() => {
        // Aborted (hidden or closed): asked again when visible.
        if (pending === ac) pending = null;
      });
  };

  const hello = () => {
    if (ch === null) return;
    post({ t: 'hello' });
    stopHelloTimer();
    helloTimer = setTimeout(() => {
      helloTimer = undefined;
      // No leader answered: lead if no request waits already (R5-2, R6).
      request();
    }, HELLO_WAIT_MS);
  };

  if (ch !== null) {
    ch.onmessage = (ev: MessageEvent) => {
      if (closed) return;
      const m = ev.data as Msg;
      switch (m.t) {
        case 'event':
          if (!leading) deliver(m.e);
          break;
        case 'state':
          if (!leading) {
            leaderState = m.s;
            report();
          }
          break;
        case 'reset':
          if (!leading) o.onReset();
          break;
        case 'hello':
          if (leading) post({ t: 'welcome', s: ownState, ...(lastId === undefined ? {} : { lastId }) });
          break;
        case 'welcome':
          if (!leading) {
            stopHelloTimer();
            if (m.s !== null) leaderState = m.s;
            if (m.lastId !== undefined) lastId = m.lastId;
            report();
          }
          break;
        case 'bye':
          if (!leading) {
            leaderState = null;
            report();
          }
          break;
      }
    };
  }

  const offVisibility = env.onVisibility(() => {
    if (closed) return;
    if (env.hidden()) {
      stopHelloTimer();
      if (leading) armHidden();
      if (pending !== null) {
        pending.abort();
        pending = null;
      }
    } else {
      stopHiddenTimer();
      if (!leading) {
        request();
        if (leaderState === null) hello();
      }
    }
    report();
  });

  request();
  report();
  if (!leading) hello();

  return () => {
    if (closed) return;
    stepDown();
    closed = true;
    offVisibility();
    stopHelloTimer();
    stopHiddenTimer();
    pending?.abort();
    pending = null;
    ch?.close();
  };
}
