import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedEvent } from '../../api/feedHub';
import { POLL_MS } from '../../api/queries';
import { COALESCE_MS, EVERYTHING, floorFor, invalidationsFor, makeInvalidator } from './invalidate';

const ev = (type: string, stream?: string): FeedEvent => ({
  id: `b-${type}`,
  type,
  time: '2026-12-07T00:00:00Z',
  data: {},
  ...(stream === undefined ? {} : { stream }),
});

describe('invalidationsFor', () => {
  it('each family to its keys; a reset invalidates everything', () => {
    const own = [
      ['stream', 'cam1'],
      ['resolved', 'cam1'],
      ['dvr', 'cam1'],
    ];
    // Every event moves the bus's counts and the targets' queues: the webhook state comes last in each.
    const W = ['webhooks'];
    expect(invalidationsFor(ev('stream.created', 'cam1'))).toEqual([['streams'], ['status'], ...own, W]);
    expect(invalidationsFor(ev('stream.updated', 'cam1'))).toEqual([['streams'], ['status'], ...own, W]);
    expect(invalidationsFor(ev('stream.deleted', 'cam1'))).toEqual([['streams'], ['status'], ...own, W]);
    for (const t of ['stream.started', 'stream.stopped', 'stream.failed', 'stream.restarted'])
      expect(invalidationsFor(ev(t, 'cam1'))).toEqual([['status'], W]);
    for (const t of ['input.active', 'input.switched', 'input.failed'])
      expect(invalidationsFor(ev(t, 'cam1'))).toEqual([['status'], W]);
    for (const t of ['transcoder.started', 'transcoder.exited', 'push.connected', 'push.failed'])
      expect(invalidationsFor(ev(t, 'cam1'))).toEqual([['status'], W]);
    // session.* (opt-in): the sessions lists and the states, which count viewers.
    expect(invalidationsFor(ev('session.started', 'cam1'))).toEqual([['sessions'], ['status'], W]);
    expect(invalidationsFor(ev('session.ended', 'cam1'))).toEqual([['sessions'], ['status'], W]);
    // dvr: the recording family.
    for (const t of ['recording.started', 'recording.stopped', 'recording.dropped'])
      expect(invalidationsFor(ev(t, 'cam1'))).toEqual([['dvr', 'cam1'], W]);
    expect(invalidationsFor(ev('webhook.test'))).toEqual([W]);
    // config: templates, users, VOD mounts and webhooks all live there.
    expect(invalidationsFor(ev('config.applied'))).toEqual([EVERYTHING]);
    expect(invalidationsFor(ev('config.reload_failed'))).toEqual([['config-status'], W]);
    expect(invalidationsFor(ev('tls.reloaded'))).toEqual([['config-status'], W]);
    expect(invalidationsFor(ev('tls.reload_failed'))).toEqual([['config-status'], W]);
    expect(invalidationsFor(ev('server.started'))).toEqual([EVERYTHING]);
    expect(invalidationsFor(ev('server.stopping'))).toEqual([W]);
    // A runtime stream is a stream event; /streams holds the runtime array.
    expect(
      invalidationsFor({ ...ev('stream.created', 'live-a'), data: { runtime: true, template: 'pub' } }),
    ).toContainEqual(['streams']);
    // An unknown family changes only the webhook state; the safety poll covers the rest.
    expect(invalidationsFor(ev('future.thing'))).toEqual([W]);
    // EVERYTHING is the empty tail: a prefix of every key of the session.
    expect(EVERYTHING).toEqual([]);
  });
});

describe('session.refused', () => {
  const refused = (policy: string): FeedEvent => ({
    ...ev('session.refused', 'cam1'),
    data: { served: 'cam1', output: 'hls', remote: '192.0.2.4', reason: 'ip_denied', policy },
  });

  it("session.refused invalidates its policy's status", () => {
    // A refusal starts no session: neither the lists nor the viewers move.
    expect(invalidationsFor(refused('geo-vn'))).toEqual([['policy-status', 'geo-vn'], ['webhooks']]);
    expect(invalidationsFor(refused(''))).toEqual([['webhooks']]);
    expect(invalidationsFor(ev('session.refused', 'cam1'))).toEqual([['webhooks']]);
  });

  it('a flood of refusals reads it at most once per POLL_MS', () => {
    expect(floorFor(refused('geo-vn'), ['policy-status', 'geo-vn'])).toBe(POLL_MS);
  });
});

describe('makeInvalidator', () => {
  const S = { server: { url: 'http://h:1' }, user: 'alice' };
  let client: QueryClient;
  let calls: unknown[][];
  let refetchTypes: unknown[];
  const visible = { hidden: () => false };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    client = new QueryClient();
    calls = [];
    refetchTypes = [];
    vi.spyOn(client, 'invalidateQueries').mockImplementation(async (f) => {
      calls.push([...((f?.queryKey as unknown[]) ?? [])]);
      refetchTypes.push(f?.refetchType);
    });
  });
  afterEach(() => vi.useRealTimers());

  it('a burst invalidates each key once, after COALESCE_MS', () => {
    const inv = makeInvalidator(client, S, visible);
    for (let i = 0; i < 50; i++) inv.add(invalidationsFor(ev('session.started', 'cam1')));
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(COALESCE_MS);
    expect(calls).toEqual([
      ['http://h:1', 'alice', 'sessions'],
      ['http://h:1', 'alice', 'status'],
      ['http://h:1', 'alice', 'webhooks'],
    ]);
    // A later event starts a new window.
    inv.add([['webhooks']]);
    vi.advanceTimersByTime(COALESCE_MS);
    expect(calls.at(-1)).toEqual(['http://h:1', 'alice', 'webhooks']);
  });

  it('everything swallows the rest; cancel drops what waits', () => {
    const inv = makeInvalidator(client, S, visible);
    inv.add([['status']]);
    inv.all();
    vi.advanceTimersByTime(COALESCE_MS);
    expect(calls).toEqual([['http://h:1', 'alice']]);
    inv.add([['status']]);
    inv.cancel();
    vi.advanceTimersByTime(COALESCE_MS);
    expect(calls).toHaveLength(1);
  });

  it('session reads and the webhook state wait POLL_MS; the rest COALESCE_MS (I4)', () => {
    expect(floorFor(ev('session.started', 'cam1'), ['sessions'])).toBe(POLL_MS);
    expect(floorFor(ev('session.ended', 'cam1'), ['status'])).toBe(POLL_MS);
    expect(floorFor(ev('stream.failed', 'cam1'), ['webhooks'])).toBe(POLL_MS);
    expect(floorFor(ev('stream.failed', 'cam1'), ['status'])).toBe(COALESCE_MS);
    expect(floorFor(ev('config.applied'), EVERYTHING)).toBe(COALESCE_MS);
    const inv = makeInvalidator(client, S, visible);
    inv.event(ev('session.started', 'cam1'));
    inv.event(ev('stream.failed', 'cam1'));
    vi.advanceTimersByTime(COALESCE_MS);
    // The stream's state now; the session read and the webhook state later.
    expect(calls).toEqual([['http://h:1', 'alice', 'status']]);
    vi.advanceTimersByTime(POLL_MS - COALESCE_MS);
    // status went at 1 s, so the slow lane does not read it again.
    expect(calls).toEqual([
      ['http://h:1', 'alice', 'status'],
      ['http://h:1', 'alice', 'sessions'],
      ['http://h:1', 'alice', 'webhooks'],
    ]);
  });

  it('a steady session burst refetches no more than once per POLL_MS (I4)', () => {
    const inv = makeInvalidator(client, S, visible);
    const sessions = () => calls.filter((c) => c[2] === 'sessions').length;
    // Ten viewers a second come and go for 12 s.
    for (let t = 0; t < 12_000; t += 100) {
      inv.event(ev(t % 200 === 0 ? 'session.started' : 'session.ended', 'cam1'));
      vi.advanceTimersByTime(100);
      expect(sessions()).toBeLessThanOrEqual(Math.floor((t + 100) / POLL_MS));
    }
    expect(sessions()).toBe(2);
    vi.advanceTimersByTime(POLL_MS);
    expect(sessions()).toBe(3);
    // Then nothing is pending.
    vi.advanceTimersByTime(POLL_MS * 4);
    expect(sessions()).toBe(3);
  });

  it('while the tab is hidden, a flush only marks reads stale: no refetch (I4)', () => {
    let hidden = true;
    const inv = makeInvalidator(client, S, { hidden: () => hidden });
    inv.event(ev('stream.failed', 'cam1'));
    inv.all();
    vi.advanceTimersByTime(COALESCE_MS);
    expect(calls).toEqual([['http://h:1', 'alice']]);
    expect(refetchTypes).toEqual(['none']);
    hidden = false;
    inv.event(ev('stream.failed', 'cam1'));
    vi.advanceTimersByTime(POLL_MS);
    expect(refetchTypes.slice(1)).toEqual([undefined, undefined]);
  });

  it('with a real client: hidden marks an active read stale and reads nothing; shown reads it (I4)', async () => {
    vi.useRealTimers();
    const real = new QueryClient();
    const key = ['http://h:1', 'alice', 'status'];
    let reads = 0;
    const obs = new QueryObserver(real, { queryKey: key, queryFn: async () => ++reads, staleTime: Infinity });
    const unsub = obs.subscribe(() => {});
    await vi.waitFor(() => expect(reads).toBe(1));
    let hidden = true;
    const inv = makeInvalidator(real, S, { hidden: () => hidden });
    inv.add([['status']], 0);
    await vi.waitFor(() => expect(real.getQueryState(key)?.isInvalidated).toBe(true));
    expect(reads).toBe(1);
    hidden = false;
    inv.add([['status']], 0);
    await vi.waitFor(() => expect(reads).toBe(2));
    unsub();
  });
});
