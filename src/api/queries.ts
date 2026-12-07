import { QueryClient, type UseQueryResult, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { ApiError, api } from './client';
import type { paths } from './schema';
import { currentSession, onSession, type Session } from './session';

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
export function keyOf(s: Pick<Session, 'server' | 'user'>, tail: QueryKeyTail): readonly unknown[] {
  return [s.server.url, s.user, ...tail];
}

/** Marks every query under tail stale for the current session. */
export function invalidate(tail: QueryKeyTail): Promise<void> {
  const s = currentSession();
  if (s === null) return Promise.resolve();
  return queryClient.invalidateQueries({ queryKey: keyOf(s, tail) });
}

const seg = encodeURIComponent;

function query(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v));
  const s = q.toString();
  return s === '' ? '' : `?${s}`;
}

/** How often a live view (the rundown, Streams) reads again while its tab is visible. */
export const POLL_MS = 5_000;

/** A read's options: live reads again every POLL_MS while the tab is visible, never while hidden. */
export interface ReadOptions {
  live?: boolean;
}

function useApi<T>(tail: QueryKeyTail, path: string, o: ReadOptions = {}): UseQueryResult<T> {
  const s = useSession();
  return useQuery({
    queryKey: s === null ? ['signed-out', ...tail] : keyOf(s, tail),
    queryFn: async ({ signal }) => (await api<T>(path, { signal })).data,
    enabled: s !== null,
    refetchInterval: o.live === true ? POLL_MS : false,
    refetchIntervalInBackground: false,
  });
}

function useVersioned<T>(tail: QueryKeyTail, path: string): UseQueryResult<Versioned<T>> {
  const s = useSession();
  return useQuery({
    queryKey: s === null ? ['signed-out', ...tail] : keyOf(s, tail),
    queryFn: async ({ signal }) => {
      const r = await api<T>(path, { signal });
      return r.etag === undefined ? { data: r.data } : { data: r.data, etag: r.etag };
    },
    enabled: s !== null,
  });
}

export type Me = Got<'/api/v1/me'>;
export type StreamList = Got<'/api/v1/streams'>;
export type StatusList = Got<'/api/v1/status'>;
export type Stream = Got<'/api/v1/streams/{name}'>;
export type Status = Got<'/api/v1/streams/{name}/status'>;
export type SessionList = Got<'/api/v1/sessions'>;
export type DvrInfo = Got<'/api/v1/streams/{name}/dvr'>;
export type AssetList = Got<'/api/v1/assets'>;
export type VodMounts = Got<'/api/v1/vod'>;
export type VodListing = Got<'/api/v1/vod/{mount}/files'>;
export type ConfigStatus = Got<'/api/v1/config/status'>;
export type Webhooks = Got<'/api/v1/webhooks'>;

export const useMe = () => useApi<Me>(['me'], '/api/v1/me');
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
