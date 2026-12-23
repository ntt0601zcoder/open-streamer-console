import type { QueryClient } from '@tanstack/react-query';
import { familyOf } from '../../api/events';
import type { FeedEvent } from '../../api/feedHub';
import { keyOf, POLL_MS, type QueryKeyTail } from '../../api/queries';

/**
 * Which reads an event makes stale (Task 19). A tail is matched as a
 * prefix of [server, user, …tail], so ['status'] covers the one /status
 * read and every stream's own, and EVERYTHING covers every read of the
 * session.
 */
export const EVERYTHING: QueryKeyTail = [];

/** The longest an event waits before its reads are invalidated; a burst within it invalidates each key once. */
export const COALESCE_MS = 1_000;

/**
 * The families whose events come at the rate viewers come and go (I4).
 * session.* is opt-in, but the leader always takes it (N-1).
 */
const HIGH_RATE: ReadonlySet<string> = new Set(['session']);

const STATUS: QueryKeyTail = ['status'];
const STREAMS: QueryKeyTail = ['streams'];
const WEBHOOKS: QueryKeyTail = ['webhooks'];

/** The reads of one stream's record: the raw document, /resolved and its DVR. */
function streamReads(name: string | undefined): QueryKeyTail[] {
  if (name === undefined) return [['stream'], ['resolved'], ['dvr']];
  return [
    ['stream', name],
    ['resolved', name],
    ['dvr', name],
  ];
}

/**
 * The reads e makes stale, by family. Every family the server declares
 * (internal/events/types.go) is listed:
 *
 * - stream.created, .updated, .deleted: the list (/streams holds the
 *   runtime array too, so a runtime stream arriving or ending is here),
 *   the states and the stream's own reads. Its start, stop, failure
 *   and restart change only states.
 * - input.*, transcoder.*, push.*: the states (active input, transcoder,
 *   pushes are status fields).
 * - session.*: the sessions lists, and the states, which count viewers;
 *   at most once per POLL_MS (floorFor). session.refused starts no
 *   session: it moves only the counts of the policy that refused.
 * - recording.* (DVR): the stream's DVR read.
 * - webhook.*, and every other event too: the webhook state. Each event the
 *   bus takes moves its published count and the targets' queues and
 *   deliveries, and a failed delivery has no event of its own. Coalesced
 *   over POLL_MS (floorFor), and only read again while the Webhooks page
 *   or the dashboard shows it.
 * - config.applied: everything; a config can change any read: streams,
 *   templates (and so every /resolved), VOD mounts, webhooks. The user's
 *   own role and mint list are no query: LiveFeed reads them again with
 *   refreshSession on this event.
 * - config.reload_failed and tls.*: the config's status, which holds the
 *   last reload error and the certificate.
 * - server.started: everything (a restart, which may move the listeners;
 *   LiveFeed reads the session's endpoints again too).
 * - server.stopping: only the webhook state. The feed drops right after
 *   it, and the reconnect brings a reset or a return to open, which
 *   invalidates everything.
 * - Assets and VOD files have no events: their pages read them on open
 *   and after their own writes.
 *
 * A type of a family this console does not know yet invalidates only the
 * webhook state; the safety poll (SAFETY_POLL_MS) still refreshes live reads.
 */
export function invalidationsFor(e: FeedEvent): QueryKeyTail[] {
  const tails = ownReads(e);
  return tails.some((t) => t.length === 0) ? tails : [...tails, WEBHOOKS];
}

/** The reads e's family changes, before the webhook state every event changes. */
function ownReads(e: FeedEvent): QueryKeyTail[] {
  const family = familyOf(e.type);
  switch (family) {
    case 'stream':
      if (e.type === 'stream.created' || e.type === 'stream.updated' || e.type === 'stream.deleted')
        return [STREAMS, STATUS, ...streamReads(e.stream)];
      return [STATUS];
    case 'input':
    case 'transcoder':
    case 'push':
      return [STATUS];
    case 'session': {
      if (e.type !== 'session.refused') return [['sessions'], STATUS];
      const policy = (e.data as { policy?: unknown } | null | undefined)?.policy;
      return typeof policy === 'string' && policy !== '' ? [['policy-status', policy]] : [];
    }
    case 'recording':
      return [e.stream === undefined ? ['dvr'] : ['dvr', e.stream]];
    case 'webhook':
      return [];
    case 'config':
      return e.type === 'config.applied' ? [EVERYTHING] : [['config-status']];
    case 'tls':
      return [['config-status']];
    case 'server':
      return e.type === 'server.started' ? [EVERYTHING] : [];
    default:
      return [];
  }
}

/**
 * How long tail, made stale by e, may wait (I4): POLL_MS for the reads of
 * a high-rate family (session.*) and for the webhook state, which every
 * event moves; COALESCE_MS for the rest. So a server with steady viewer
 * churn refetches those no more often than the no-feed poll would.
 */
export function floorFor(e: FeedEvent, tail: QueryKeyTail): number {
  if (tail.length === 0) return COALESCE_MS;
  if (HIGH_RATE.has(familyOf(e.type))) return POLL_MS;
  return JSON.stringify(tail) === JSON.stringify(WEBHOOKS) ? POLL_MS : COALESCE_MS;
}

export interface Invalidator {
  /** Marks tails stale within ms (COALESCE_MS by default), each once however many events name it. */
  add(tails: readonly QueryKeyTail[], ms?: number): void;
  /** Marks e's reads stale (invalidationsFor), each within its floor (floorFor). */
  event(e: FeedEvent): void;
  /** Marks every read stale (a reset, or a gap). */
  all(): void;
  /** Drops what waits. */
  cancel(): void;
}

interface Lane {
  pending: Map<string, QueryKeyTail>;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/**
 * Coalesces invalidations for one session, in one lane per wait: the first
 * tail of a lane starts its timer, and at its end every tail named
 * meanwhile is invalidated once. A burst of 50 session events refetches
 * each key once, and a steady stream of them once per POLL_MS.
 *
 * While the tab is hidden (hidden()), a flush only marks the reads stale
 * (refetchType 'none'): nothing is read in the background, as the poll
 * never reads while hidden, and the focus refetch catches up when the tab
 * is shown again.
 */
export function makeInvalidator(
  client: QueryClient,
  session: { server: { url: string }; user: string },
  o: { hidden?(): boolean } = {},
): Invalidator {
  const hidden = o.hidden ?? (() => typeof document !== 'undefined' && document.hidden);
  const lanes = new Map<number, Lane>();

  const stopLane = (lane: Lane) => {
    if (lane.timer !== undefined) clearTimeout(lane.timer);
    lane.timer = undefined;
    lane.pending.clear();
  };

  const flush = (lane: Lane) => {
    lane.timer = undefined;
    const everything = lane.pending.has('[]');
    const keys = [...lane.pending.keys()];
    const tails = everything ? [EVERYTHING] : [...lane.pending.values()];
    lane.pending.clear();
    // What this flush reads again no other lane needs to.
    for (const other of lanes.values()) {
      if (other === lane) continue;
      if (everything) stopLane(other);
      else {
        for (const k of keys) other.pending.delete(k);
        if (other.pending.size === 0) stopLane(other);
      }
    }
    const opts = hidden() ? { refetchType: 'none' as const } : {};
    for (const t of tails) void client.invalidateQueries({ queryKey: keyOf(session, t), ...opts });
  };

  const add = (tails: readonly QueryKeyTail[], ms = COALESCE_MS) => {
    if (tails.length === 0) return;
    let lane = lanes.get(ms);
    if (lane === undefined) {
      lane = { pending: new Map(), timer: undefined };
      lanes.set(ms, lane);
    }
    for (const t of tails) lane.pending.set(JSON.stringify(t), t);
    const l = lane;
    if (l.timer === undefined) l.timer = setTimeout(() => flush(l), ms);
  };

  return {
    add,
    event: (e) => {
      const byFloor = new Map<number, QueryKeyTail[]>();
      for (const t of invalidationsFor(e)) {
        const ms = floorFor(e, t);
        byFloor.set(ms, [...(byFloor.get(ms) ?? []), t]);
      }
      for (const [ms, tails] of byFloor) add(tails, ms);
    },
    all: () => add([EVERYTHING]),
    cancel: () => {
      for (const lane of lanes.values()) stopLane(lane);
    },
  };
}
