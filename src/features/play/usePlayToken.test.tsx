import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { type FetchCall, hangUntilAborted, json, mockFetch } from '../../test/http';
import { signInAs } from '../../test/render';
import { usePlayToken } from './usePlayToken';
import { NEEDS_TOKEN } from './usePreviewToken';

const TOKEN = '1796120100.console.SECRETSIGNATUREvalue';
const mints = (calls: FetchCall[]) => calls.filter((c) => c.url.endsWith('/token'));

afterEach(() => {
  vi.useRealTimers();
  signOut('user');
});

describe('usePlayToken', () => {
  it('never mints on mount', async () => {
    await signInAs('editor');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { calls } = mockFetch(() => json(200, { token: TOKEN, expires_at: new Date(Date.now() + 900_000) }));
    const { result } = renderHook(() => usePlayToken('cam1', true));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(result.current.state).toBe('idle');
    expect(result.current.token).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it('an open stream is open and mints nothing', async () => {
    await signInAs('viewer');
    const { calls } = mockFetch(() => json(500, {}));
    const { result } = renderHook(() => usePlayToken('cam1', false));
    expect(result.current.state).toBe('open');
    act(() => result.current.mint());
    expect(result.current.state).toBe('open');
    expect(calls).toHaveLength(0);
  });

  it('mint() mints {ttl_sec:900,id:"console"} once and holds the token', async () => {
    await signInAs('editor');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { calls } = mockFetch(() => json(200, { token: TOKEN, expires_at: new Date(Date.now() + 900_000) }));
    const { result } = renderHook(() => usePlayToken('cam1', true));
    act(() => result.current.mint());
    expect(result.current.state).toBe('minting');
    // A second call while minting does nothing.
    act(() => result.current.mint());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.state).toBe('ready');
    expect(result.current.token).toBe(TOKEN);
    expect(mints(calls)).toHaveLength(1);
    const call = mints(calls)[0];
    expect(call?.url).toBe('http://10.0.0.5:8081/api/v1/streams/cam1/token');
    expect(call?.init.method).toBe('POST');
    expect(JSON.parse(String(call?.init.body))).toEqual({ ttl_sec: 900, id: 'console' });
    // Ready: mint() again keeps the token and mints nothing.
    act(() => result.current.mint());
    expect(mints(calls)).toHaveLength(1);
  });

  it('expiry drops the token; mint() again mints anew', async () => {
    await signInAs('editor');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));
    const { calls } = mockFetch(() => json(200, { token: TOKEN, expires_at: new Date(Date.now() + 900_000) }));
    const { result } = renderHook(() => usePlayToken('cam1', true));
    act(() => result.current.mint());
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(899_000));
    expect(result.current.state).toBe('ready');
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(result.current.state).toBe('expired');
    expect(result.current.token).toBeUndefined();
    expect(mints(calls)).toHaveLength(1);
    act(() => result.current.mint());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.state).toBe('ready');
    expect(mints(calls)).toHaveLength(2);
  });

  it('a clock far off is bounded by the TTL', async () => {
    await signInAs('editor');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));
    // The server says a day from now: the preview still ends after 15 minutes.
    mockFetch(() => json(200, { token: TOKEN, expires_at: new Date(Date.now() + 86_400_000) }));
    const { result } = renderHook(() => usePlayToken('cam1', true));
    act(() => result.current.mint());
    await act(() => vi.advanceTimersByTimeAsync(900_000));
    expect(result.current.state).toBe('expired');
  });

  it('a failed mint is an error, and mint() tries again', async () => {
    await signInAs('editor');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let n = 0;
    const { calls } = mockFetch(() =>
      ++n === 1
        ? json(403, { error: { code: 'forbidden', message: 'no' } })
        : json(200, { token: TOKEN, expires_at: new Date(Date.now() + 900_000) }),
    );
    const { result } = renderHook(() => usePlayToken('cam1', true));
    act(() => result.current.mint());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.state).toBe('error');
    expect(result.current.error).toBe("You can't mint for this stream.");
    act(() => result.current.mint());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.state).toBe('ready');
    expect(mints(calls)).toHaveLength(2);
  });

  it('a viewer is forbidden and mints nothing', async () => {
    await signInAs('viewer');
    const { calls } = mockFetch(() => json(500, {}));
    const { result } = renderHook(() => usePlayToken('cam1', true));
    expect(result.current.state).toBe('forbidden');
    expect(result.current.error).toBe(NEEDS_TOKEN);
    act(() => result.current.mint());
    expect(result.current.state).toBe('forbidden');
    expect(calls).toHaveLength(0);
  });

  it('unmount aborts an in-flight mint', async () => {
    await signInAs('editor');
    const { calls } = mockFetch((_url, init) => hangUntilAborted(init));
    const { result, unmount } = renderHook(() => usePlayToken('cam1', true));
    act(() => result.current.mint());
    expect(mints(calls)).toHaveLength(1);
    const signal = mints(calls)[0]?.init.signal;
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});
