import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { json, mockFetch, SERVER, signInForTest } from '../test/http';
import { ApiError } from './client';
import {
  invalidate,
  keyOf,
  queryClient,
  shouldRetry,
  useAssets,
  useConfig,
  useConfigStatus,
  useDvr,
  useMe,
  useResolved,
  useSession,
  useSessions,
  useStatus,
  useStatuses,
  useStream,
  useStreams,
  useVodDir,
  useVodMounts,
  useWebhooks,
} from './queries';
import { signOut } from './session';

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: queryClient }, children);

afterEach(() => {
  signOut('user');
  queryClient.clear();
});

describe('queries', () => {
  it('keys begin with server URL and user; signOut clears the cache', async () => {
    await signInForTest();
    const { calls } = mockFetch((url) =>
      url.endsWith('/config')
        ? new Response('a: 1\n', { status: 200, headers: { 'Content-Type': 'application/yaml', ETag: '"c1"' } })
        : json(200, { ok: url }, { ETag: '"e1"' }),
    );
    const hooks = renderHook(
      () => ({
        me: useMe(),
        streams: useStreams(),
        statuses: useStatuses(),
        stream: useStream('cam 1'),
        resolved: useResolved('cam1'),
        status: useStatus('cam1'),
        sessions: useSessions({ stream: 'cam1', direction: 'publish', limit: 1 }),
        dvr: useDvr('cam1', { from: 10, to: 20 }),
        assets: useAssets(),
        vod: useVodMounts(),
        dir: useVodDir('m', 'a/b'),
        config: useConfig(),
        configStatus: useConfigStatus(),
        webhooks: useWebhooks(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(Object.values(hooks.result.current).every((q) => q.isSuccess)).toBe(true));
    const keys = queryClient
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey);
    expect(keys).toHaveLength(14);
    for (const k of keys) expect(k.slice(0, 2)).toEqual([SERVER.url, 'alice']);
    expect(hooks.result.current.stream.data).toEqual({
      data: { ok: 'http://10.0.0.5:8081/api/v1/streams/cam%201' },
      etag: '"e1"',
    });
    expect(hooks.result.current.config.data).toEqual({ data: 'a: 1\n', etag: '"c1"' });
    expect(calls.map((c) => c.url.slice(SERVER.url.length)).sort()).toEqual(
      [
        '/api/v1/me',
        '/api/v1/streams',
        '/api/v1/status',
        '/api/v1/streams/cam%201',
        '/api/v1/streams/cam1/resolved',
        '/api/v1/streams/cam1/status',
        '/api/v1/sessions?stream=cam1&direction=publish&limit=1',
        '/api/v1/streams/cam1/dvr?from=10&to=20',
        '/api/v1/assets',
        '/api/v1/vod',
        '/api/v1/vod/m/files?dir=a%2Fb',
        '/api/v1/config',
        '/api/v1/config/status',
        '/api/v1/webhooks',
      ].sort(),
    );

    await act(async () => {
      signOut('user');
    });
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .every((q) => q.queryKey[0] === 'signed-out'),
    ).toBe(true);
    expect(queryClient.getQueryCache().find({ queryKey: [SERVER.url] })).toBeUndefined();
    hooks.unmount();
  });

  it('runs nothing while signed out, and useSession follows the session', async () => {
    const { calls } = mockFetch(() => json(200, {}));
    const { result } = renderHook(() => ({ s: useSession(), me: useMe(), dir: useVodDir('m') }), { wrapper });
    expect(result.current.s).toBeNull();
    expect(result.current.me.fetchStatus).toBe('idle');
    expect(calls).toHaveLength(0);
    await act(async () => {
      await signInForTest();
    });
    expect(result.current.s?.user).toBe('alice');
    await waitFor(() => expect(result.current.me.isSuccess).toBe(true));
    expect(calls.map((c) => c.url)).toContain(`${SERVER.url}/api/v1/vod/m/files`);
  });

  it('invalidate marks the session tail stale', async () => {
    await invalidate(['streams']);
    await signInForTest();
    const key = keyOf({ server: SERVER, user: 'alice' }, ['streams']);
    queryClient.setQueryData(key, { streams: [] });
    await invalidate(['streams']);
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('retries only a lost or failing server', () => {
    expect(shouldRetry(0, new ApiError(0, 'unreachable', 'x'))).toBe(true);
    expect(shouldRetry(1, new ApiError(503, 'unavailable', 'x'))).toBe(true);
    expect(shouldRetry(2, new ApiError(503, 'unavailable', 'x'))).toBe(false);
    expect(shouldRetry(0, new ApiError(404, 'not_found', 'x'))).toBe(false);
    expect(shouldRetry(0, new ApiError(0, 'signed-out', 'x'))).toBe(false);
    expect(shouldRetry(0, new Error('x'))).toBe(false);
  });
});
