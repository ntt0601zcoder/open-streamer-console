import type { QueryClient } from '@tanstack/react-query';
import { familyOf } from '../../api/events';
import type { FeedEvent } from '../../api/feedHub';
import { keyOf, type QueryKeyTail } from '../../api/queries';

/**
 * Which reads an event makes stale (Task 19). A tail is matched as a
 * prefix of [server, user, …tail], so ['status'] covers the one /status
 * read and every stream's own, and EVERYTHING covers every read of the
 * session.
 */
export const EVERYTHING: QueryKeyTail = [];

/** The longest an event waits before its reads are invalidated; a burst within it invalidates each key once. */
export const COALESCE_MS = 1_000;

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
 *   the states and the stream's own reads. Its start, stop and failure
 *   change only states.
 * - input.*, transcoder.*, push.*: the states (active input, transcoder,
 *   pushes are status fields).
 * - session.*: the sessions lists, and the states, which count viewers.
 * - recording.* (DVR): the stream's DVR read.
 * - webhook.*, and every other event too: the webhook state. Each event the
 *   bus takes moves its published count and the targets' queues and
 *   deliveries, and a failed delivery has no event of its own. Coalesced,
 *   and only read again while the Webhooks page or the rundown shows it.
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
    case 'session':
      return [['sessions'], STATUS];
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

export interface Invalidator {
  /** Marks tails stale within COALESCE_MS, each once however many events name it. */
  add(tails: readonly QueryKeyTail[]): void;
  /** Marks every read stale (a reset, or a gap). */
  all(): void;
  /** Drops what waits. */
  cancel(): void;
}

/**
 * Coalesces invalidations for one session: the first tail starts a
 * COALESCE_MS timer, and at its end every tail named meanwhile is
 * invalidated once. A burst of 50 session events refetches each key once.
 */
export function makeInvalidator(
  client: QueryClient,
  session: { server: { url: string }; user: string },
  ms = COALESCE_MS,
): Invalidator {
  const pending = new Map<string, QueryKeyTail>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    timer = undefined;
    const tails = pending.has('[]') ? [EVERYTHING] : [...pending.values()];
    pending.clear();
    for (const t of tails) void client.invalidateQueries({ queryKey: keyOf(session, t) });
  };

  const add = (tails: readonly QueryKeyTail[]) => {
    if (tails.length === 0) return;
    for (const t of tails) pending.set(JSON.stringify(t), t);
    if (timer === undefined) timer = setTimeout(flush, ms);
  };

  return {
    add,
    all: () => add([EVERYTHING]),
    cancel: () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      pending.clear();
    },
  };
}
