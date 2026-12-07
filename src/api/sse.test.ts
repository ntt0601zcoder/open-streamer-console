import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Conn, frame, RESET, settle, streamResponse } from '../test/feed';
import { hangUntilAborted, json, mockFetch, signInForTest } from '../test/http';
import { currentSession, signOut } from './session';
import { eventOf, type FeedEvent, type FeedState, FrameParser, feedPath, openFeed, REARM_MS, STALL_MS } from './sse';

let conns: Conn[];
let answers: ((init: RequestInit) => Response | Promise<Response>)[];

beforeEach(async () => {
  await signInForTest();
  conns = [];
  answers = [];
  mockFetch((url, init) => {
    const next = answers.shift();
    if (next !== undefined) {
      conns.push({ url, signal: init.signal ?? undefined, push() {}, end() {}, aborted: () => false });
      return next(init);
    }
    const { res, conn } = streamResponse(init);
    conns.push({ url, ...conn });
    return res;
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  signOut('user');
});

function recorder() {
  const events: FeedEvent[] = [];
  const states: FeedState[] = [];
  let resets = 0;
  return {
    events,
    states,
    resets: () => resets,
    o: {
      onEvent: (e: FeedEvent) => events.push(e),
      onReset: () => {
        resets++;
      },
      onState: (s: FeedState) => states.push(s),
    },
  };
}

const last = () => {
  const c = conns.at(-1);
  if (c === undefined) throw new Error('no connection');
  return c;
};

describe('FrameParser', () => {
  it('parses frames split across chunks', () => {
    const p = new FrameParser();
    const text = `${frame('b-1', 'stream.started', 'cam1')}: keep-alive\n\n${frame('b-2', 'stream.stopped')}${RESET}`;
    const out = [];
    for (let i = 0; i < text.length; i += 7) out.push(...p.push(text.slice(i, i + 7)));
    expect(out.map((f) => [f.id, f.event])).toEqual([
      ['b-1', 'stream.started'],
      ['b-2', 'stream.stopped'],
      [undefined, 'reset'],
    ]);
    expect(eventOf(out[0] ?? { data: '' })).toEqual({
      id: 'b-1',
      type: 'stream.started',
      time: '2026-12-07T00:00:00Z',
      stream: 'cam1',
      data: {},
    });
  });

  it('handles CRLF, CR, several data lines, fields without a value and odd frames', () => {
    const p = new FrameParser();
    const out = p.push('id: 1\r\nevent: x\r\ndata: a\rdata\r');
    expect(out).toEqual([]);
    const out2 = p.push('\ndata:b\n\nretry: 5\nid: a\0b\n\n');
    expect(out2).toEqual([{ id: '1', event: 'x', data: 'a\n\nb' }]);
    expect(eventOf({ data: 'not json' })).toBeNull();
    expect(eventOf({ data: '3' })).toBeNull();
    expect(eventOf({ data: '{"type":"x"}' })).toBeNull();
    expect(eventOf({ data: '{"id":"b-9","type":"t","time":5}' })).toEqual({
      id: 'b-9',
      type: 't',
      time: '',
      data: undefined,
    });
  });
});

describe('feedPath', () => {
  it('keeps commas and takes only types and last_id', () => {
    expect(feedPath()).toBe('/api/v1/events');
    expect(feedPath(['*', 'session.*'])).toBe('/api/v1/events?types=*,session.*');
    expect(feedPath([], 'b-5')).toBe('/api/v1/events?last_id=b-5');
    expect(feedPath(['stream.*'], 'a b')).toBe('/api/v1/events?types=stream.*&last_id=a%20b');
  });
});

describe('openFeed', () => {
  it('reads events with the credential and reports open', async () => {
    const r = recorder();
    const close = openFeed({ types: ['*'], ...r.o });
    await settle();
    expect(last().url).toBe('http://10.0.0.5:8081/api/v1/events?types=*');
    expect(r.states).toEqual(['open']);
    last().push(frame('b-1', 'stream.started', 'cam1').slice(0, 20));
    await settle();
    last().push(frame('b-1', 'stream.started', 'cam1').slice(20));
    await settle();
    expect(r.events.map((e) => e.id)).toEqual(['b-1']);
    close();
    expect(last().aborted()).toBe(true);
  });

  it('reconnects with last_id after a drop, 1 s doubling to 30 s', async () => {
    const r = recorder();
    const close = openFeed({ lastId: 'b-0', ...r.o });
    await settle();
    expect(last().url).toBe('http://10.0.0.5:8081/api/v1/events?last_id=b-0');
    last().push(frame('b-1', 'stream.started') + frame('b-2', 'stream.stopped'));
    await settle();
    last().end();
    await settle();
    expect(r.states).toEqual(['open', 'retrying']);
    await vi.advanceTimersByTimeAsync(999);
    expect(conns).toHaveLength(1);
    // Every later attempt fails at the network.
    answers.push(...Array.from({ length: 8 }, () => () => Promise.reject(new TypeError('Failed to fetch'))));
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(conns).toHaveLength(2);
    expect(last().url).toBe('http://10.0.0.5:8081/api/v1/events?last_id=b-2');
    const gaps: number[] = [];
    for (let i = 0; i < 6; i++) {
      const before = conns.length;
      let waited = 0;
      while (conns.length === before) {
        await vi.advanceTimersByTimeAsync(1000);
        waited += 1000;
      }
      gaps.push(waited);
    }
    expect(gaps).toEqual([2000, 4000, 8000, 16000, 30000, 30000]);
    expect(r.states).toEqual(['open', 'retrying']);
    close();
  });

  it('starts again at 1 s after a connection opens', async () => {
    const r = recorder();
    const close = openFeed(r.o);
    await settle();
    answers.push(() => Promise.reject(new TypeError('x')));
    last().end();
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(conns).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2000);
    await settle();
    expect(conns).toHaveLength(3);
    expect(r.states).toEqual(['open', 'retrying', 'open']);
    last().end();
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    expect(conns).toHaveLength(4);
    close();
  });

  it('a reset frame calls onReset', async () => {
    const r = recorder();
    const close = openFeed({ lastId: 'old-9', ...r.o });
    await settle();
    last().push(RESET + frame('n-1', 'stream.started'));
    await settle();
    expect(r.resets()).toBe(1);
    expect(r.events.map((e) => e.id)).toEqual(['n-1']);
    close();
  });

  it('a reset drops the resume point: the next reconnect sends no last_id (server m13)', async () => {
    const r = recorder();
    const close = openFeed({ lastId: 'old-9', ...r.o });
    await settle();
    expect(last().url).toBe('http://10.0.0.5:8081/api/v1/events?last_id=old-9');
    // The reset, and the connection drops before any new event.
    last().push(RESET);
    await settle();
    last().end();
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(conns).toHaveLength(2);
    expect(last().url).toBe('http://10.0.0.5:8081/api/v1/events');
    expect(r.resets()).toBe(1);
    // An event after it is the resume point again.
    last().push(frame('n-1', 'stream.started'));
    await settle();
    last().end();
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(last().url).toBe('http://10.0.0.5:8081/api/v1/events?last_id=n-1');
    close();
  });

  it('503 is paused-full, tried again after 5 s or Retry-After', async () => {
    const r = recorder();
    answers.push(() => json(503, { error: { code: 'unavailable', message: 'too many event feeds are open' } }));
    answers.push(() => json(503, {}, { 'Retry-After': '9' }));
    const close = openFeed(r.o);
    await settle();
    expect(r.states).toEqual(['paused-full']);
    await vi.advanceTimersByTimeAsync(4999);
    expect(conns).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(conns).toHaveLength(2);
    expect(r.states).toEqual(['paused-full']);
    await vi.advanceTimersByTimeAsync(8999);
    expect(conns).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(conns).toHaveLength(3);
    expect(r.states).toEqual(['paused-full', 'open']);
    close();
  });

  it('a 503 for a feed that is not running is unavailable, not paused-full', async () => {
    const r = recorder();
    answers.push(() => json(503, { error: { code: 'unavailable', message: 'the event feed is unavailable' } }));
    answers.push(() => new Response('not json', { status: 503 }));
    const close = openFeed(r.o);
    await settle();
    expect(r.states).toEqual(['unavailable']);
    await vi.advanceTimersByTimeAsync(5000);
    await settle();
    expect(conns).toHaveLength(2);
    expect(r.states).toEqual(['unavailable']);
    await vi.advanceTimersByTimeAsync(5000);
    await settle();
    expect(r.states).toEqual(['unavailable', 'open']);
    close();
  });

  it('a 401 signs out and closes; a 404 closes; a 500 retries', async () => {
    let r = recorder();
    answers.push(() => json(404, { error: { code: 'not_found', message: 'no event feed' } }));
    let close = openFeed(r.o);
    await settle();
    expect(r.states).toEqual(['closed']);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(conns).toHaveLength(1);
    close();

    r = recorder();
    answers.push(() => json(500, {}));
    close = openFeed(r.o);
    await settle();
    expect(r.states).toEqual(['retrying']);
    close();

    r = recorder();
    answers.push(() => json(401, {}));
    close = openFeed(r.o);
    await settle();
    expect(r.states).toEqual(['closed']);
    expect(currentSession()).toBeNull();
    close();

    // Signed out, it does not try.
    r = recorder();
    const n = conns.length;
    close = openFeed(r.o);
    await settle();
    expect(r.states).toEqual(['closed']);
    expect(conns).toHaveLength(n);
    close();
  });

  it('close stops retries and callbacks', async () => {
    const r = recorder();
    answers.push(() => Promise.reject(new TypeError('x')));
    const close = openFeed(r.o);
    await settle();
    expect(r.states).toEqual(['retrying']);
    close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(conns).toHaveLength(1);
    expect(r.states).toEqual(['retrying']);
  });
});

describe('the stall watchdog', () => {
  /**
   * The browser's AbortSignal.timeout made controllable: fire(ms) moves the
   * wall clock on by ms and fires the latest one, as the browser does when
   * its time is up.
   */
  function watchdogs() {
    const made: { c: AbortController; ms: number }[] = [];
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      const c = new AbortController();
      made.push({ c, ms });
      return c.signal;
    });
    return {
      made,
      spy,
      latest: () => made.at(-1)?.c as AbortController,
      pass: (ms: number) => {
        now += ms;
      },
      fire(ms: number) {
        now += ms;
        made.at(-1)?.c.abort(new DOMException('t', 'TimeoutError'));
      },
    };
  }

  it('a connection silent for 45 s is dropped and resumed with last_id', async () => {
    const w = watchdogs();
    const r = recorder();
    const close = openFeed(r.o);
    await settle();
    expect(w.spy).toHaveBeenCalledWith(STALL_MS);
    expect(STALL_MS).toBe(45_000);
    last().push(frame('b-1', 'x.a'));
    await settle();
    w.fire(STALL_MS);
    await settle();
    expect(conns[0]?.aborted()).toBe(true);
    expect(r.states).toEqual(['open', 'retrying']);
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(last().url).toBe('http://10.0.0.5:8081/api/v1/events?last_id=b-1');
    expect(r.states).toEqual(['open', 'retrying', 'open']);
    close();
  });

  it('a chunk renews it only when it is REARM_MS old, keep-alives included; an old one does nothing (m7)', async () => {
    const w = watchdogs();
    const r = recorder();
    const close = openFeed(r.o);
    await settle();
    const before = w.made.length;
    // A busy feed: a chunk every 100 ms makes no new timeout until REARM_MS has passed.
    for (let i = 0; i < 49; i++) {
      w.pass(100);
      last().push(': keep-alive\n\n');
      await settle();
    }
    expect(w.made.length).toBe(before);
    w.pass(100);
    last().push(': keep-alive\n\n');
    await settle();
    expect(REARM_MS).toBe(5_000);
    expect(w.made.length).toBe(before + 1);
    expect(w.spy).toHaveBeenLastCalledWith(STALL_MS);
    w.made[before - 1]?.c.abort();
    await settle();
    expect(conns[0]?.aborted()).toBe(false);
    expect(r.states).toEqual(['open']);
    close();
    w.latest().abort();
    expect(r.states).toEqual(['open']);
  });

  it('still drops after exactly 45 s of silence when chunks did not renew it (m7)', async () => {
    const w = watchdogs();
    const r = recorder();
    const close = openFeed(r.o);
    await settle();
    // A chunk 3 s after the arm: too soon to renew.
    w.pass(3_000);
    last().push(': keep-alive\n\n');
    await settle();
    const armed = w.made.length;
    // The timeout fires 45 s after its arm, 42 s after the chunk: not a stall yet.
    w.fire(STALL_MS - 3_000);
    await settle();
    expect(conns[0]?.aborted()).toBe(false);
    expect(w.made.length).toBe(armed + 1);
    expect(w.made.at(-1)?.ms).toBe(3_000);
    // 45 s after the chunk: the stall.
    w.fire(3_000);
    await settle();
    expect(conns[0]?.aborted()).toBe(true);
    expect(r.states).toEqual(['open', 'retrying']);
    close();
  });

  it('a server that never answers stalls too', async () => {
    const w = watchdogs();
    const r = recorder();
    answers.push((init) => hangUntilAborted(init));
    const close = openFeed(r.o);
    await settle();
    expect(w.made).toHaveLength(1);
    w.fire(STALL_MS);
    await settle();
    expect(r.states).toEqual(['retrying']);
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(r.states).toEqual(['retrying', 'open']);
    close();
  });

  it('uses no setTimeout while the feed is open', async () => {
    watchdogs();
    const st = vi.spyOn(globalThis, 'setTimeout');
    const r = recorder();
    const close = openFeed(r.o);
    await settle();
    last().push(`${frame('b-1', 'x.a')}: keep-alive\n\n`);
    await settle();
    expect(r.events).toHaveLength(1);
    expect(st).not.toHaveBeenCalled();
    close();
  });
});
