import { QueryClient, type UseQueryResult, useQueries, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { ApiError, api } from './client';
import {
  type Policy,
  type PolicyList,
  type PolicyStatus,
  routeMissing,
  type SessionList,
  type Status,
  type StatusList,
  type Stream,
} from './contract';
import { useFeedState } from './freshness';
import type { paths } from './schema';
import { currentSession, onSession, type Session } from './session';
import type { FeedState } from './sse';

/**
 * Server reads as TanStack queries (R-CN14). Every key begins with the
 * server URL and the user, [serverUrl, user, …tail], so two sessions never
 * share an entry, and sign-out clears the cache (R-CN7).
 */

/** The JSON body of a path's 200 answer to GET. */
type Got<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { 'application/json': infer T } } } };
}
  ? T
  : never;

export type QueryKeyTail = readonly unknown[];

export interface Versioned<T> {
  data: T;
  etag?: string;
}

export interface SessionsFilter {
  stream?: string;
  output?: 'hls' | 'dash' | 'httpts' | 'rtmp' | 'rtsp' | 'srt';
  direction?: 'play' | 'publish';
  limit?: number;
}

export interface DvrRange {
  /** Unix seconds. */
  from?: number;
  to?: number;
  limit?: number;
}

/** No retry for a refusal (4xx) or when signed out; a lost or failing server twice. */
export function shouldRetry(failures: number, err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  if (err.code === 'signed-out') return false;
  return failures < 2 && (err.status === 0 || err.status >= 500);
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: shouldRetry } },
});

onSession((s) => {
  if (s === null) queryClient.clear();
});

/** The current session, re-rendering on sign-in and sign-out. */
export function useSession(): Session | null {
  return useSyncExternalStore(onSession, currentSession, currentSession);
}

/** The full key of tail for session s. */
export function keyOf(
  s: { server: Pick<Session['server'], 'url'>; user: string },
  tail: QueryKeyTail,
): readonly unknown[] {
  return [s.server.url, s.user, ...tail];
}

/** Marks every query under tail stale for the current session, in client (the app's by default). */
export function invalidate(tail: QueryKeyTail, client: QueryClient = queryClient): Promise<void> {
  const s = currentSession();
  if (s === null) return Promise.resolve();
  return client.invalidateQueries({ queryKey: keyOf(s, tail) });
}

const seg = encodeURIComponent;

function query(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v));
  const s = q.toString();
  return s === '' ? '' : `?${s}`;
}

/** How often a live view (the dashboard, Streams) reads again while its tab is visible and the feed is not open. */
export const POLL_MS = 5_000;
/**
 * How often it reads again while the live feed is open: the feed's events
 * invalidate what changed (features/events/invalidate.ts), so this is only
 * a safety net.
 */
export const SAFETY_POLL_MS = 30_000;

/** A read's options: live reads again while the tab is visible (liveInterval), never while hidden. */
export interface ReadOptions {
  live?: boolean;
}

/**
 * A live read's interval for a feed state: SAFETY_POLL_MS while the feed
 * is open, else POLL_MS, so a feed that is retrying, paused, unavailable,
 * closed or not yet known falls back to polling as before.
 */
export function liveInterval(state: FeedState): number {
  return state === 'open' ? SAFETY_POLL_MS : POLL_MS;
}

/** The refetchInterval of a read: liveInterval of this tab's feed for a live read, else none. */
export function useLiveInterval(live: boolean): number | false {
  const state = useFeedState();
  return live ? liveInterval(state) : false;
}

/**
 * useApi's options: a live read, or a fixed refetchInterval (which wins
 * over live); enabled false holds the read; failed is told what a request
 * failed with and the session it was made in, before the read shows it.
 */
interface ApiOptions extends ReadOptions {
  refetchInterval?: number | false;
  enabled?: boolean;
  failed?(err: unknown, s: Session): void;
}

function useApi<T>(tail: QueryKeyTail, path: string, o: ApiOptions = {}): UseQueryResult<T> {
  const s = useSession();
  const live = useLiveInterval(o.live === true);
  return useQuery({
    queryKey: s === null ? ['signed-out', ...tail] : keyOf(s, tail),
    queryFn: async ({ signal }) => {
      try {
        return (await api<T>(path, { signal })).data;
      } catch (err) {
        if (s !== null) o.failed?.(err, s);
        throw err;
      }
    },
    enabled: s !== null && o.enabled !== false,
    refetchInterval: o.refetchInterval ?? live,
    refetchIntervalInBackground: false,
  });
}

function useVersioned<T>(
  tail: QueryKeyTail,
  path: string,
  o: { enabled?: boolean } = {},
): UseQueryResult<Versioned<T>> {
  const s = useSession();
  return useQuery({
    queryKey: s === null ? ['signed-out', ...tail] : keyOf(s, tail),
    queryFn: async ({ signal }) => {
      const r = await api<T>(path, { signal });
      return r.etag === undefined ? { data: r.data } : { data: r.data, etag: r.etag };
    },
    enabled: s !== null && o.enabled !== false,
  });
}

export type StreamList = Got<'/api/v1/streams'>;
/** Stream, Status, StatusList and SessionList carry server v2.0.1's fields (contract.ts); a v2.0.0 answer fits them too. */
export type { SessionList, Status, StatusList, Stream };
export type DvrInfo = Got<'/api/v1/streams/{name}/dvr'>;
export type AssetList = Got<'/api/v1/assets'>;
export type VodMounts = Got<'/api/v1/vod'>;
export type VodListing = Got<'/api/v1/vod/{mount}/files'>;
export type ConfigStatus = Got<'/api/v1/config/status'>;
export type Webhooks = Got<'/api/v1/webhooks'>;

export const useStreams = (o?: ReadOptions) => useApi<StreamList>(['streams'], '/api/v1/streams', o);
export const useStatuses = (o?: ReadOptions) => useApi<StatusList>(['status'], '/api/v1/status', o);
export const useStream = (name: string) => useVersioned<Stream>(['stream', name], `/api/v1/streams/${seg(name)}`);
export const useResolved = (name: string, o?: ReadOptions) =>
  useApi<Stream>(['resolved', name], `/api/v1/streams/${seg(name)}/resolved`, o);
export const useStatus = (name: string, o?: ReadOptions) =>
  useApi<Status>(['status', name], `/api/v1/streams/${seg(name)}/status`, o);
export const useSessions = (filter: SessionsFilter = {}, o?: ReadOptions) =>
  useApi<SessionList>(
    ['sessions', filter],
    `/api/v1/sessions${query({ stream: filter.stream, output: filter.output, direction: filter.direction, limit: filter.limit })}`,
    o,
  );
export const useDvr = (name: string, range: DvrRange = {}, o?: ReadOptions) =>
  useApi<DvrInfo>(
    ['dvr', name, range],
    `/api/v1/streams/${seg(name)}/dvr${query({ from: range.from, to: range.to, limit: range.limit })}`,
    o,
  );
export const useAssets = () => useApi<AssetList>(['assets'], '/api/v1/assets');
export const useVodMounts = () => useApi<VodMounts>(['vod'], '/api/v1/vod');
export const useVodDir = (mount: string, dir = '') =>
  useApi<VodListing>(
    ['vod', mount, dir],
    `/api/v1/vod/${seg(mount)}/files${query({ dir: dir === '' ? undefined : dir })}`,
  );
export const useConfig = () => useVersioned<string>(['config'], '/api/v1/config');
export const useConfigStatus = (o?: ReadOptions) => useApi<ConfigStatus>(['config-status'], '/api/v1/config/status', o);
export const useWebhooks = (o?: ReadOptions) => useApi<Webhooks>(['webhooks'], '/api/v1/webhooks', o);
/**
 * The Prometheus exposition, as text (Metrics, and the dashboard's cards
 * every METRICS_POLL_MS). Like every read it never refetches while the tab
 * is hidden.
 */
export const useMetricsText = (o?: { refetchInterval?: number | false }) => useApi<string>(['metrics'], '/metrics', o);
/**
 * Every playback policy, secrets masked; enabled false only watches what
 * another read brings. A route the server lacks is noted in lacksPolicies,
 * whoever reads it first, so useV201 knows it from its first mount.
 */
export const usePolicies = (o?: ReadOptions & { enabled?: boolean }) =>
  useApi<PolicyList>(['policies'], '/api/v1/policies', { ...o, failed: noteLacking });
export const usePolicy = (code: string) =>
  useVersioned<Policy>(['policy', code], `/api/v1/policies/${seg(code)}`, { enabled: code !== '' });
export const usePolicyStatus = (code: string, o?: ReadOptions) =>
  useApi<PolicyStatus>(['policy-status', code], `/api/v1/policies/${seg(code)}/status`, {
    ...o,
    enabled: code !== '',
  });

/** Who names a policy: its status without the refusal counts. */
export type PolicyUsers = Pick<PolicyStatus, 'code' | 'streams' | 'templates'>;

/** Who names each policy, or null until every read has answered; the same value while nothing changed. */
function usersOf(reads: UseQueryResult<PolicyStatus>[]): PolicyUsers[] | null {
  const out: PolicyUsers[] = [];
  for (const { data } of reads) {
    if (data === undefined) return null;
    out.push({ code: data.code, streams: data.streams, templates: data.templates });
  }
  return out;
}

/**
 * Who names each of codes, from their status routes, read live under
 * usePolicyStatus's keys; null until every one has answered. A count that
 * moves gives the same value, so it renders nothing again.
 */
export function usePolicyUsers(codes: readonly string[]): PolicyUsers[] | null {
  const s = useSession();
  const refetchInterval = useLiveInterval(true);
  return useQueries({
    queries: codes.map((code) => ({
      queryKey: s === null ? ['signed-out', 'policy-status', code] : keyOf(s, ['policy-status', code]),
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await api<PolicyStatus>(`/api/v1/policies/${seg(code)}/status`, { signal })).data,
      enabled: s !== null,
      refetchInterval,
      refetchIntervalInBackground: false,
    })),
    combine: usersOf,
  });
}

/**
 * The sessions (memoKey: server URL, user and server version) whose server
 * answered the policies read as a route it lacks. A failed read holds an
 * error and no data, so TanStack reads it again on every mount and window
 * focus and clears the error meanwhile; this memo keeps the answer
 * instead. It is noted when the request fails, with the session that made
 * it, so a server upgraded in place (refreshSession brings its new version)
 * is asked again, and the old version's error, still in the cache then,
 * says nothing of the new one. The end of the session and a new version
 * forget it: a 404 that answered before /me told of a server put back to an
 * older version is noted under the newer one, and must not outlive the next
 * upgrade. A new version also makes the policies read stale, so a page that
 * shows it asks again whatever the feed says. Any other change of the
 * session (its role, its streams) keeps the answer, so no control of a newer
 * server shows for a moment.
 */
const lacksPolicies = new Set<string>();
const lackListeners = new Set<() => void>();

const memoKey = (s: Session) => JSON.stringify([...keyOf(s, []), s.version]);

let last: Session | null = currentSession();
onSession((s) => {
  const was = last;
  last = s;
  if (s !== null && was !== null && memoKey(s) === memoKey(was)) return;
  lacksPolicies.clear();
  if (s === null || was === null || was.version === s.version) return;
  // A first read still on its way is not started again by an invalidation: it is dropped before.
  const queryKey = keyOf(s, ['policies']);
  void queryClient.cancelQueries({ queryKey }).then(() => queryClient.invalidateQueries({ queryKey }));
});

function noteLacking(err: unknown, s: Session): void {
  if (!routeMissing(err)) return;
  lacksPolicies.add(memoKey(s));
  for (const l of lackListeners) l();
}

function onLacking(cb: () => void): () => void {
  lackListeners.add(cb);
  return () => {
    lackListeners.delete(cb);
  };
}

/**
 * Whether the server has v2.0.1's fields (the older-server rule): true when
 * st carries pinned_input, or when the policies read did not answer as a
 * route the server lacks; true while that read is pending. It shares the
 * Policies page's cached read, so callers add no request, and once the
 * server has answered routeMissing the answer holds until the session ends
 * or its version changes (no read again on a remount or a window focus). The
 * pinned_input test is canSwitch's (features/streams/stats.ts), written
 * here so src/api imports nothing from src/features.
 */
export function useV201(st?: Status): boolean {
  const s = useSession();
  const lacks = useSyncExternalStore(onLacking, () => s !== null && lacksPolicies.has(memoKey(s)));
  usePolicies({ enabled: !lacks });
  return typeof st?.pinned_input === 'number' || !lacks;
}
