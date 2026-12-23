import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { hangUntilAborted, json, ME, mockFetch, SERVER, signInForTest } from '../test/http';
import { status } from '../test/streams';
import { statsStatus } from '../test/v201';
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
  usePolicies,
  usePolicy,
  usePolicyStatus,
  useResolved,
  useSession,
  useSessions,
  useStatus,
  useStatuses,
  useStream,
  useStreams,
  useV201,
  useVodDir,
  useVodMounts,
  useWebhooks,
} from './queries';
import { currentSession, refreshSession, signOut } from './session';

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
    expect(keys).toHaveLength(13);
    for (const k of keys) expect(k.slice(0, 2)).toEqual([SERVER.url, 'alice']);
    expect(hooks.result.current.stream.data).toEqual({
      data: { ok: 'http://10.0.0.5:8081/api/v1/streams/cam%201' },
      etag: '"e1"',
    });
    expect(hooks.result.current.config.data).toEqual({ data: 'a: 1\n', etag: '"c1"' });
    expect(calls.map((c) => c.url.slice(SERVER.url.length)).sort()).toEqual(
      [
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
    const { result } = renderHook(() => ({ s: useSession(), dir: useVodDir('m') }), { wrapper });
    expect(result.current.s).toBeNull();
    expect(result.current.dir.fetchStatus).toBe('idle');
    expect(calls).toHaveLength(0);
    await act(async () => {
      await signInForTest();
    });
    expect(result.current.s?.user).toBe('alice');
    await waitFor(() => expect(result.current.dir.isSuccess).toBe(true));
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

  it("usePolicy('') does not fetch", async () => {
    await signInForTest();
    const { calls } = mockFetch(() => json(200, {}));
    const { result } = renderHook(() => usePolicy(''), { wrapper });
    expect(result.current.fetchStatus).toBe('idle');
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toHaveLength(0);
  });

  it("usePolicyStatus('') does not fetch", async () => {
    await signInForTest();
    const { calls } = mockFetch(() => json(200, {}));
    const { result } = renderHook(() => usePolicyStatus(''), { wrapper });
    expect(result.current.fetchStatus).toBe('idle');
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toHaveLength(0);
  });

  it("usePolicy('geo-vn') reads /api/v1/policies/geo-vn and keeps its ETag", async () => {
    await signInForTest();
    const { calls } = mockFetch(() => json(200, { code: 'geo-vn' }, { ETag: '"p1"' }));
    const { result } = renderHook(() => usePolicy('geo-vn'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ data: { code: 'geo-vn' }, etag: '"p1"' });
    expect(calls.map((c) => c.url)).toEqual([`${SERVER.url}/api/v1/policies/geo-vn`]);
  });

  it('usePolicies and usePolicyStatus read their routes', async () => {
    await signInForTest();
    const { calls } = mockFetch((url) => json(200, url.endsWith('/status') ? { code: 'a b' } : { policies: [] }));
    const { result } = renderHook(() => ({ list: usePolicies(), st: usePolicyStatus('a b') }), { wrapper });
    await waitFor(() => expect(result.current.list.isSuccess && result.current.st.isSuccess).toBe(true));
    expect(calls.map((c) => c.url.slice(SERVER.url.length)).sort()).toEqual([
      '/api/v1/policies',
      '/api/v1/policies/a%20b/status',
    ]);
  });

  describe('useV201 is false only for a route the server lacks', () => {
    const plain404 = () =>
      new Response('404 page not found\n', { status: 404, headers: { 'Content-Type': 'text/plain' } });

    it('a plain-text 404 on the policies read: false with the older status, true with pinned_input', async () => {
      await signInForTest();
      mockFetch(() => plain404());
      const { result } = renderHook(
        () => ({ list: usePolicies(), old: useV201(status('a')), none: useV201(), v201: useV201(statsStatus('a')) }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.list.isError).toBe(true));
      expect(result.current.old).toBe(false);
      expect(result.current.none).toBe(false);
      expect(result.current.v201).toBe(true);
    });

    it('a JSON list: true', async () => {
      await signInForTest();
      mockFetch(() => json(200, { policies: [] }));
      const { result } = renderHook(() => ({ list: usePolicies(), v: useV201(status('a')) }), { wrapper });
      await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
      expect(result.current.v).toBe(true);
    });

    it('a 500: true', async () => {
      await signInForTest();
      queryClient.setQueryDefaults(keyOf({ server: SERVER, user: 'alice' }, ['policies']), { retry: false });
      try {
        mockFetch(() => json(500, { error: { code: 'internal', message: 'x' } }));
        const { result } = renderHook(() => ({ list: usePolicies(), v: useV201(status('a')) }), { wrapper });
        await waitFor(() => expect(result.current.list.isError).toBe(true));
        expect(result.current.v).toBe(true);
      } finally {
        queryClient.setQueryDefaults(keyOf({ server: SERVER, user: 'alice' }, ['policies']), {});
      }
    });

    it('pending: true', async () => {
      await signInForTest();
      const { calls } = mockFetch((_url, init) => hangUntilAborted(init));
      const { result, unmount } = renderHook(() => useV201(status('a')), { wrapper });
      await waitFor(() => expect(calls).toHaveLength(1));
      expect(result.current).toBe(true);
      unmount();
    });

    it('the false answer survives a remount and a window focus, with one request', async () => {
      await signInForTest();
      const { calls } = mockFetch(() => plain404());
      const first = renderHook(() => useV201(status('a')), { wrapper });
      await waitFor(() => expect(first.result.current).toBe(false));
      first.unmount();
      const second = renderHook(() => useV201(status('a')), { wrapper });
      expect(second.result.current).toBe(false);
      try {
        act(() => {
          focusManager.setFocused(false);
          focusManager.setFocused(true);
        });
        expect(second.result.current).toBe(false);
        await new Promise((r) => setTimeout(r, 20));
        expect(second.result.current).toBe(false);
      } finally {
        focusManager.setFocused(undefined);
      }
      expect(calls).toHaveLength(1);
      second.unmount();
    });

    it('a 404 the Policies page read first holds for the first useV201 mount', async () => {
      await signInForTest();
      mockFetch(() => plain404());
      const page = renderHook(() => usePolicies(), { wrapper });
      await waitFor(() => expect(page.result.current.isError).toBe(true));
      page.unmount();
      const { calls } = mockFetch((_url, init) => hangUntilAborted(init));
      const editor = renderHook(() => useV201(status('a')), { wrapper });
      expect(editor.result.current).toBe(false);
      expect(calls).toHaveLength(0);
    });

    it('the false answer holds while the Policies page reads again', async () => {
      await signInForTest();
      mockFetch(() => plain404());
      const first = renderHook(() => useV201(status('a')), { wrapper });
      await waitFor(() => expect(first.result.current).toBe(false));
      first.unmount();
      const { calls } = mockFetch((_url, init) => hangUntilAborted(init));
      const { result, unmount } = renderHook(() => ({ p: usePolicies(), v: useV201(status('a')) }), { wrapper });
      await waitFor(() => expect(calls).toHaveLength(1));
      expect(result.current.p.fetchStatus).toBe('fetching');
      expect(result.current.v).toBe(false);
      unmount();
    });

    it('sign-out forgets the answer: the next session reads again', async () => {
      await signInForTest();
      mockFetch(() => plain404());
      const first = renderHook(() => useV201(status('a')), { wrapper });
      await waitFor(() => expect(first.result.current).toBe(false));
      first.unmount();
      signOut('user');
      await signInForTest();
      const { calls } = mockFetch(() => json(200, { policies: [] }));
      const { result } = renderHook(() => ({ list: usePolicies(), v: useV201(status('a')) }), { wrapper });
      await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
      expect(result.current.v).toBe(true);
      expect(calls).toHaveLength(1);
    });

    it('an upgraded server is asked again: the answer holds for the version that gave it', async () => {
      await signInForTest();
      let version = '2.0.0';
      const { calls } = mockFetch((url) => {
        if (url.endsWith('/me')) return json(200, { ...ME, version });
        return version === '2.0.0' ? plain404() : json(200, { policies: [] });
      });
      const seen: boolean[] = [];
      const { result } = renderHook(
        () => {
          const v = useV201();
          seen.push(v);
          return v;
        },
        { wrapper },
      );
      await waitFor(() => expect(result.current).toBe(false));
      // The same server, read again at the same version: still the older one, and not asked again.
      await act(async () => {
        await refreshSession();
      });
      expect(result.current).toBe(false);
      expect(calls.filter((c) => c.url.endsWith('/policies'))).toHaveLength(1);
      version = '2.0.1';
      seen.length = 0;
      await act(async () => {
        await refreshSession();
      });
      await waitFor(() => expect(queryClient.getQueryState([SERVER.url, 'alice', 'policies'])?.status).toBe('success'));
      expect(result.current).toBe(true);
      // The old version's 404 is not taken for the new one's answer, even for a render.
      expect(seen).not.toContain(false);
      // And back: a server put back to v2.0.0 is known by its first answer.
      version = '2.0.0';
      await act(async () => {
        await refreshSession();
        await invalidate(['policies']);
      });
      await waitFor(() => expect(result.current).toBe(false));
    });

    it('a role change keeps the answer: no v2.0.1 control flashes, and nothing is asked again', async () => {
      await signInForTest();
      let role = 'editor';
      const { calls } = mockFetch((url) => (url.endsWith('/me') ? json(200, { ...ME, role }) : plain404()));
      const seen: boolean[] = [];
      const { result } = renderHook(
        () => {
          const v = useV201();
          seen.push(v);
          return v;
        },
        { wrapper },
      );
      await waitFor(() => expect(result.current).toBe(false));
      seen.length = 0;
      role = 'viewer';
      await act(async () => {
        await refreshSession();
      });
      expect(currentSession()?.role).toBe('viewer');
      await new Promise((r) => setTimeout(r, 20));
      expect(result.current).toBe(false);
      expect(seen).not.toContain(true);
      expect(calls.filter((c) => c.url.endsWith('/policies'))).toHaveLength(1);
    });

    it("the older version's 404 that answers after the upgrade says nothing of the new one", async () => {
      await signInForTest();
      let version = ME.version;
      let answer = () => {};
      const held = new Promise<void>((r) => {
        answer = r;
      });
      let asked = 0;
      mockFetch(async (url) => {
        if (url.endsWith('/me')) return json(200, { ...ME, version });
        if (++asked > 1) return json(200, { policies: [] });
        await held;
        return plain404();
      });
      const seen: boolean[] = [];
      const { result } = renderHook(
        () => {
          const v = useV201();
          seen.push(v);
          return { v, list: usePolicies() };
        },
        { wrapper },
      );
      await waitFor(() => expect(asked).toBe(1));
      version = '2.0.1';
      // The new version alone makes the read stale: no event asks for it here.
      await act(async () => {
        await refreshSession();
        answer();
        await held;
      });
      await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
      expect(result.current.v).toBe(true);
      expect(seen).not.toContain(false);
      expect(asked).toBe(2);
    });

    it.each(['the 404', 'the version'])(
      'upgraded, put back and upgraded again: asked anew, %s first',
      async (first) => {
        let version = '2.0.1';
        await signInForTest(SERVER, { ...ME, version });
        let held: Promise<void> | undefined;
        mockFetch(async (url) => {
          if (url.endsWith('/me')) return json(200, { ...ME, version });
          if (version === '2.0.1') return json(200, { policies: [] });
          await held;
          return plain404();
        });
        const { result } = renderHook(() => ({ list: usePolicies(), v: useV201() }), { wrapper });
        await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
        // Put back to v2.0.0: its 404 answers a read of the v2.0.1 session, before or after /me says so.
        version = '2.0.0';
        if (first === 'the 404') {
          await act(() => invalidate(['policies']));
          await waitFor(() => expect(result.current.v).toBe(false));
          await act(() => refreshSession());
        } else {
          let answer = () => {};
          held = new Promise((r) => {
            answer = r;
          });
          await act(async () => {
            const read = invalidate(['policies']);
            await refreshSession();
            answer();
            await read;
          });
        }
        await waitFor(() => expect(result.current.list.isError).toBe(true));
        // Upgraded again: the 404 noted under this same version is forgotten.
        version = '2.0.1';
        await act(() => refreshSession());
        expect(result.current.v).toBe(true);
        await act(() => invalidate(['policies']));
        await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
        expect(result.current.v).toBe(true);
      },
    );

    it('two callers make one request', async () => {
      await signInForTest();
      const { calls } = mockFetch(() => json(200, { policies: [] }));
      const { result } = renderHook(() => ({ a: useV201(status('a')), b: useV201(), list: usePolicies() }), {
        wrapper,
      });
      await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
      expect(result.current.a && result.current.b).toBe(true);
      expect(calls.map((c) => c.url)).toEqual([`${SERVER.url}/api/v1/policies`]);
    });
  });
});
