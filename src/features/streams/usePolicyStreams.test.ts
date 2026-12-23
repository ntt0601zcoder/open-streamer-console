import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POLL_MS } from '../../api/queries';
import { signOut } from '../../api/session';
import { mockFetch } from '../../test/http';
import { noRoute, policyServer, refusal } from '../../test/policyServer';
import { signInAs } from '../../test/render';
import { status, streamList } from '../../test/streams';
import { policy, policyStatus } from '../../test/v201';
import { buildRows, type StreamRow } from './rows';
import { type PolicyStreams, policyOfRow, usePolicyStreams } from './usePolicyStreams';

function read() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return renderHook(() => usePolicyStreams(), { wrapper }).result;
}

const settle = () => new Promise((r) => setTimeout(r, 50));

beforeEach(async () => {
  await signInAs('viewer');
});
afterEach(() => {
  vi.useRealTimers();
  signOut('user');
});

describe('usePolicyStreams', () => {
  const geo = policy('geo');
  const tok = policy('tok', { require_token: true });

  it('maps every stream and template to the policy that names it', async () => {
    policyServer({
      policies: [geo, tok],
      status: {
        geo: policyStatus('geo', { streams: ['cam1'], templates: ['cams'] }),
        tok: policyStatus('tok', { streams: ['cam2'] }),
      },
    });
    const r = read();
    expect(r.current).toBeNull();
    await waitFor(() => expect(r.current).not.toBeNull());
    expect([...(r.current as PolicyStreams).streams]).toEqual([
      ['cam1', geo],
      ['cam2', tok],
    ]);
    expect([...(r.current as PolicyStreams).templates]).toEqual([['cams', geo]]);
  });

  it('no policy: empty maps, and no status read', async () => {
    const st = policyServer();
    const r = read();
    await waitFor(() => expect(r.current).not.toBeNull());
    expect(r.current?.streams.size).toBe(0);
    expect(st.calls.every((c) => c.path === '/api/v1/policies')).toBe(true);
  });

  it('an older server: empty maps', async () => {
    mockFetch(noRoute);
    const r = read();
    await waitFor(() => expect(r.current).not.toBeNull());
    expect(r.current?.streams.size).toBe(0);
    expect(r.current?.templates.size).toBe(0);
  });

  it('21 policies: null, and no status read; 20 are read', async () => {
    const many = Array.from({ length: 21 }, (_, i) => policy(`p${i}`));
    const st = policyServer({ policies: many });
    const r = read();
    await waitFor(() => expect(st.calls).toHaveLength(1));
    await settle();
    expect(r.current).toBeNull();
    expect(st.calls).toHaveLength(1);

    policyServer({ policies: many.slice(1) });
    const r20 = read();
    await waitFor(() => expect(r20.current).not.toBeNull());
  });

  it('the list and each status are read again every POLL_MS', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const st = policyServer({ policies: [geo], status: { geo: policyStatus('geo', { streams: ['cam1'] }) } });
    const r = read();
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(r.current?.streams.get('cam1')).toEqual(geo);
    const lists = () => st.calls.filter((c) => c.path === '/api/v1/policies').length;
    const statuses = () => st.calls.filter((c) => c.path === '/api/v1/policies/geo/status').length;
    expect([lists(), statuses()]).toEqual([1, 1]);
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 10));
    expect([lists(), statuses()]).toEqual([2, 2]);
  });

  it('a status that cannot be read: null', async () => {
    const st = policyServer({ policies: [geo], statusAnswer: () => refusal(500, 'internal', 'no') });
    const r = read();
    await waitFor(() => expect(st.calls).toHaveLength(2));
    await settle();
    expect(r.current).toBeNull();
  });
});

describe('policyOfRow', () => {
  const geo = policy('geo');
  const tok = policy('tok', { require_token: true });
  const ps: PolicyStreams = { streams: new Map([['cam1', geo]]), templates: new Map([['cams', tok]]) };
  const rowOf = (name: string, template: string | undefined, runtime: boolean): StreamRow => {
    const list = runtime
      ? { streams: [], runtime: [{ name, template: template ?? '', since: '2026-12-07T08:00:00Z' }] }
      : streamList([{ name, ...(template === undefined ? {} : { template }) }]);
    const [r] = buildRows(list, [status(name, { runtime })]);
    if (r === undefined) throw new Error('no row');
    return r;
  };

  it("the row's own name first, then a runtime row's template", () => {
    expect(policyOfRow(ps, rowOf('cam1', 'cams', false))).toBe(geo);
    expect(policyOfRow(ps, rowOf('live-a', 'cams', true))).toBe(tok);
    expect(policyOfRow(ps, rowOf('cam9', undefined, false))).toBeUndefined();
  });

  it('a configured stream that turned its template policy off has none', () => {
    // The status lists every stream whose resolved document names the policy: one it leaves out has playback_policy "".
    expect(policyOfRow(ps, rowOf('cam9', 'cams', false))).toBeUndefined();
  });
});
