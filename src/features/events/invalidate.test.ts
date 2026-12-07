import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedEvent } from '../../api/feedHub';
import { COALESCE_MS, EVERYTHING, invalidationsFor, makeInvalidator } from './invalidate';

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
    for (const t of ['stream.started', 'stream.stopped', 'stream.failed'])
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

describe('makeInvalidator', () => {
  const S = { server: { url: 'http://h:1' }, user: 'alice' };
  let client: QueryClient;
  let calls: unknown[][];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    client = new QueryClient();
    calls = [];
    vi.spyOn(client, 'invalidateQueries').mockImplementation(async (f) => {
      calls.push([...((f?.queryKey as unknown[]) ?? [])]);
    });
  });
  afterEach(() => vi.useRealTimers());

  it('a burst invalidates each key once, after COALESCE_MS', () => {
    const inv = makeInvalidator(client, S);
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
    const inv = makeInvalidator(client, S);
    inv.add([['status']]);
    inv.all();
    vi.advanceTimersByTime(COALESCE_MS);
    expect(calls).toEqual([['http://h:1', 'alice']]);
    inv.add([['status']]);
    inv.cancel();
    vi.advanceTimersByTime(COALESCE_MS);
    expect(calls).toHaveLength(1);
  });
});
