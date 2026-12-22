import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import type { InputError, Status } from '../../api/contract';
import { useStatus, useStatuses } from '../../api/queries';
import { signOut } from '../../api/session';
import { type FetchCall, hangUntilAborted, headerOf, json, mockFetch } from '../../test/http';
import { signInAs } from '../../test/render';
import { inputStat, statsStatus } from '../../test/v201';
import {
  activateInput,
  errorKey,
  newError,
  type PendingSwitch,
  SETTLE_GRACE_MS,
  settle,
  switchDeadlineMs,
  switchErrorText,
  useInputSwitch,
  useSwitching,
} from './inputSwitch';

const toast = vi.hoisted(() => vi.fn());
vi.mock('../../ui/Toasts', async (actual) => ({
  ...(await actual<typeof import('../../ui/Toasts')>()),
  useToast: () => toast,
}));

beforeEach(() => {
  toast.mockReset();
});

afterEach(() => {
  signOut('user');
  vi.useRealTimers();
});

const BASE = 'http://10.0.0.5:8081';
const STATUS_URL = `${BASE}/api/v1/streams/cam1/status`;
const ACTIVATE_URL = `${BASE}/api/v1/streams/cam1/inputs/1/activate`;
const T0 = new Date('2026-12-20T10:00:00Z');

/** A two-input v2.0.1 status of cam1: input 0 active and not pinned, overridden by o. */
const two = (o: Partial<Status> = {}) =>
  statsStatus('cam1', {
    inputs: ['rtmp://src.example/a', 'rtmp://src.example/b'],
    input_stats: [
      inputStat(0, { state: 'active', bitrate_kbps: 4500 }),
      inputStat(1, { state: 'standby', bitrate_kbps: 1200 }),
    ],
    ...o,
  });

const ACCEPTED = { stream: 'cam1', input: 1, state: 'switching', pinned_input: 1 };

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
}

const texts = () => toast.mock.calls.map((c) => (c[0] as { text: string }).text);
const tones = () => toast.mock.calls.map((c) => (c[0] as { tone?: string }).tone ?? 'ok');
const statusReads = (calls: FetchCall[]) => calls.filter((c) => c.url === STATUS_URL).length;

/**
 * The stream page's pairing: useStatus beside useInputSwitch, fetch mocked
 * by route. now() is the status the next read answers; activate answers
 * with answer (the 202 by default).
 */
async function page(
  now: () => Status | Promise<Response>,
  answer: () => Response | Promise<Response> = () => json(202, ACCEPTED),
) {
  await signInAs('editor');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(T0);
  const f = mockFetch((url, init) => {
    if (url === STATUS_URL) {
      const s = now();
      return s instanceof Promise ? s : json(200, s);
    }
    if (url.endsWith('/activate') && init.method === 'POST') return answer();
    return json(404, { error: { code: 'not_found', message: 'nope' } });
  });
  const hook = renderHook(
    () => {
      const q = useStatus('cam1');
      const sw = useInputSwitch('cam1', { status: q.data, at: q.dataUpdatedAt });
      return { q, sw };
    },
    { wrapper: wrapper() },
  );
  await act(() => vi.advanceTimersByTimeAsync(0));
  return { ...f, hook };
}

/** The turns tick takes after its advance: each moves the clock by 1 ms. */
const FLUSH_TURNS = 4;

/** Advances the clock by ms, then lets the reads it started answer and render. */
async function tick(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  // A Response's body is read on real macrotasks, which fake timers do not run; TanStack
  // then notifies on a zero timeout, which the fake clock runs only once it moves (1 ms a turn).
  for (let i = 0; i < FLUSH_TURNS; i++) {
    await act(async () => {
      await new Promise<void>((r) => setImmediate(r));
      await vi.advanceTimersByTimeAsync(1);
    });
  }
}

describe('switchDeadlineMs', () => {
  it("is the input's start limit plus the stall limit, the default start limit for none or 0", () => {
    expect(switchDeadlineMs(undefined)).toBe(15_000);
    expect(switchDeadlineMs(7)).toBe(12_000);
    expect(switchDeadlineMs(0)).toBe(15_000);
  });
});

describe('activateInput', () => {
  it('activateInput posts with no body', async () => {
    await signInAs('editor');
    const { calls } = mockFetch(() => json(202, { ...ACCEPTED, stream: 'cam 1' }));
    await expect(activateInput('cam 1', 1)).resolves.toEqual({ ...ACCEPTED, stream: 'cam 1' });
    expect(calls).toHaveLength(1);
    const c = calls[0] as FetchCall;
    expect(c.url).toBe(`${BASE}/api/v1/streams/cam%201/inputs/1/activate`);
    expect(c.init.method).toBe('POST');
    expect(headerOf(c.init, 'X-Requested-By')).not.toBeNull();
    expect(headerOf(c.init, 'Content-Type')).toBeNull();
    expect(c.init.body).toBeUndefined();
  });
});

describe('switchErrorText', () => {
  it('words every refusal', () => {
    const cases: [unknown, string][] = [
      [new ApiError(409, 'not_running', 'the stream is not running'), 'Not switched: the stream is not running.'],
      [new ApiError(404, 'not_found', 'no such input'), 'Not switched: input 2 no longer exists.'],
      [new ApiError(404, 'not_found', 'no such stream'), 'Not switched: the stream no longer exists.'],
      [new ApiError(403, 'forbidden', 'forbidden'), 'Not switched: switching inputs needs the editor role.'],
      [new ApiError(503, 'unavailable', 'stopping'), 'Not switched: the server is stopping.'],
      [new ApiError(0, 'unreachable', "Can't reach the server."), "Not switched: Can't reach the server."],
      [
        new ApiError(500, 'internal', 'dial rtmp://u:pw@host.example/live failed'),
        'Not switched: dial rtmp://xxxxx@host.example/live failed',
      ],
    ];
    for (const [err, text] of cases) expect(switchErrorText(err, 1)).toBe(text);
  });
});

const pend = (o: Partial<PendingSwitch> = {}): PendingSwitch => ({
  input: 1,
  from: 0,
  at: 1_000,
  until: 15_000,
  seen: new Set(),
  known: true,
  ...o,
});

describe('settle', () => {
  it('took when the input is active, failed when the pin moved or cleared first, else pending until the grace ends', () => {
    const p = pend();
    expect(settle(p, two({ active_input: 1, pinned_input: 1 }), 2_000)).toBe('took');
    expect(settle(p, two({ pinned_input: -1 }), 2_000)).toBe('failed');
    expect(settle(p, two({ pinned_input: 0 }), 2_000)).toBe('failed');
    expect(settle(p, two({ pinned_input: 1 }), p.until + SETTLE_GRACE_MS - 1)).toBe('pending');
    expect(settle(p, two({ pinned_input: 1 }), p.until + SETTLE_GRACE_MS + 1)).toBe('timeout');
  });
});

describe('newError', () => {
  it('newError ignores errors the input already had, whatever their time', () => {
    const now = Date.now();
    const e1: InputError = { at: new Date(now + 3_600_000).toISOString(), message: 'old: server clock ahead' };
    const e2: InputError = { at: new Date(now - 60_000).toISOString(), message: 'new: server clock behind' };
    const p = pend({ seen: new Set([errorKey(e1)]) });
    const only = two({ input_stats: [inputStat(0, { state: 'active' }), inputStat(1, { errors: [e1] })] });
    expect(newError(p, only)).toBeNull();
    const both = two({ input_stats: [inputStat(0, { state: 'active' }), inputStat(1, { errors: [e1, e2] })] });
    expect(newError(p, both)).toEqual(e2);
  });
});

describe('useInputSwitch', () => {
  it('a 202 shows Switching… and, once input 2 is active, Input 2 took over, pinned', async () => {
    let st = two();
    const { hook } = await page(() => st);
    await tick(1_000);
    act(() => hook.result.current.sw.activate(1, undefined));
    expect(hook.result.current.sw.busy).toBe(true);
    st = two({ pinned_input: 1 });
    await tick(0);
    expect(hook.result.current.sw.pending?.input).toBe(1);
    expect(texts()).toEqual(['Switching to input 2: it takes over at its next key frame.']);
    st = two({ active_input: 1, pinned_input: 1 });
    await tick(2_000);
    expect(hook.result.current.sw.pending).toBeNull();
    expect(texts()).toEqual([
      'Switching to input 2: it takes over at its next key frame.',
      'Input 2 took over, pinned.',
    ]);
    expect(tones()).toEqual(['ok', 'ok']);
  });

  it("a pending switch that is not active by its deadline ends with the input's last error", async () => {
    const old: InputError = { at: '2026-12-20T09:00:00Z', message: 'pipeline: start: refused' };
    const late: InputError = {
      at: '2026-12-20T09:59:00Z',
      message: 'pipeline: start: no frame within the start timeout (7s)',
    };
    const withErrors = (errors: InputError[], pinned: number) =>
      two({
        pinned_input: pinned,
        input_stats: [
          inputStat(0, { state: 'active', bitrate_kbps: 4500 }),
          inputStat(1, { state: 'opening', errors }),
        ],
      });
    let st = withErrors([old], -1);
    const { hook } = await page(() => st);
    await tick(1_000);
    act(() => hook.result.current.sw.activate(1, 7));
    st = withErrors([old], 1);
    await tick(0);
    const p = hook.result.current.sw.pending;
    expect(p === null ? 0 : p.until - p.at).toBe(12_000);
    await tick(11_000);
    expect(hook.result.current.sw.pending).not.toBeNull();
    st = withErrors([old, late], -1);
    await tick(2_000);
    expect(hook.result.current.sw.pending).toBeNull();
    expect(texts().at(-1)).toBe(
      "Input 2 didn't take over: pipeline: start: no frame within the start timeout (7s). The stream stayed on input 1.",
    );
    expect(tones().at(-1)).toBe('error');
  });

  it('a pin that clears (pinned_input -1) ends the pending switch as failed', async () => {
    const old: InputError = { at: '2026-12-20T09:00:00Z', message: 'pipeline: start: refused' };
    let st = two({ input_stats: [inputStat(0, { state: 'active' }), inputStat(1, { errors: [old] })] });
    const { hook } = await page(() => st);
    await tick(1_000);
    act(() => hook.result.current.sw.activate(1, undefined));
    st = two({ pinned_input: 1, input_stats: [inputStat(0, { state: 'active' }), inputStat(1, { errors: [old] })] });
    await tick(0);
    await tick(2_000);
    expect(hook.result.current.sw.pending).not.toBeNull();
    st = two({ pinned_input: -1, input_stats: [inputStat(0, { state: 'active' }), inputStat(1, { errors: [old] })] });
    await tick(2_000);
    expect(hook.result.current.sw.pending).toBeNull();
    expect(texts().at(-1)).toBe("Input 2 didn't take over. The stream stayed on input 1.");
  });

  it('no change past the deadline ends it as timed out', async () => {
    let st = two();
    const { hook } = await page(() => st);
    await tick(1_000);
    act(() => hook.result.current.sw.activate(1, undefined));
    st = two({ pinned_input: 1 });
    await tick(15_000 + SETTLE_GRACE_MS - 100);
    expect(hook.result.current.sw.pending).not.toBeNull();
    await tick(100);
    expect(hook.result.current.sw.pending).toBeNull();
    expect(texts().at(-1)).toBe("Input 2 didn't take over within 15 s. The stream stayed on input 1.");
    expect(tones().at(-1)).toBe('error');
  });

  it('an unknown start limit ends as not yet, never as a failure', async () => {
    let st = two();
    const { hook } = await page(() => st);
    await tick(1_000);
    act(() => hook.result.current.sw.activate(1, null));
    st = two({ pinned_input: 1 });
    await tick(15_000 + SETTLE_GRACE_MS + 1);
    expect(hook.result.current.sw.pending).toBeNull();
    expect(texts().at(-1)).toBe("Input 2 hasn't taken over yet. The stream is still on input 1.");
    expect(tones().at(-1)).toBe('warn');
  });

  it('no input in use at the end says so', async () => {
    let st = two();
    const { hook } = await page(() => st);
    await tick(1_000);
    act(() => hook.result.current.sw.activate(1, undefined));
    st = two({ pinned_input: 1 });
    await tick(0);
    st = two({ active_input: -1, state: 'no_input', pinned_input: -1 });
    await tick(2_000);
    expect(texts().at(-1)).toBe("Input 2 didn't take over. The stream has no input in use.");
  });

  it('while a switch is pending the status is read every 2 s', async () => {
    let st = two();
    const { hook, calls } = await page(() => st);
    expect(statusReads(calls)).toBe(1);
    await tick(1_000);
    act(() => hook.result.current.sw.activate(1, undefined));
    st = two({ pinned_input: 1 });
    await tick(0);
    expect(statusReads(calls)).toBe(2);
    await tick(2_000);
    expect(statusReads(calls)).toBe(3);
    await tick(2_000);
    expect(statusReads(calls)).toBe(4);
    await tick(2_000);
    expect(statusReads(calls)).toBe(5);
    st = two({ active_input: 1, pinned_input: 1 });
    await tick(2_000);
    // The read that showed it took, then the one read after the outcome.
    expect(statusReads(calls)).toBe(7);
    expect(hook.result.current.sw.pending).toBeNull();
    await tick(10_000);
    expect(statusReads(calls)).toBe(7);
  });

  it('a read in flight before the POST does not settle it as failed', async () => {
    let st = two();
    let hold = false;
    let release: ((r: Response) => void) | undefined;
    const { hook } = await page(() => {
      if (!hold) return st;
      hold = false;
      return new Promise<Response>((r) => {
        release = r;
      });
    });
    await tick(1_000);
    // A read starts before the POST and hangs.
    hold = true;
    void hook.result.current.q.refetch();
    await tick(0);
    expect(release).toBeDefined();
    act(() => hook.result.current.sw.activate(1, undefined));
    st = two({ pinned_input: 1 });
    await tick(0);
    // The stale answer arrives after the 202: pin -1, input 1 still active.
    release?.(json(200, two()));
    await tick(0);
    expect(texts()).toEqual(['Switching to input 2: it takes over at its next key frame.']);
    expect(hook.result.current.sw.pending).not.toBeNull();
    st = two({ active_input: 1, pinned_input: 1 });
    await tick(2_000);
    expect(texts().at(-1)).toBe('Input 2 took over, pinned.');
  });

  it('the status cached before the POST never settles it', async () => {
    const st = two();
    const { hook } = await page(() => st);
    await tick(1_000);
    // Every read after the POST hangs: only the cached read (pin -1) is there.
    const { calls } = mockFetch((url, init) => (url === STATUS_URL ? hangUntilAborted(init) : json(202, ACCEPTED)));
    act(() => hook.result.current.sw.activate(1, undefined));
    await tick(0);
    expect(hook.result.current.q.data?.pinned_input).toBe(-1);
    await tick(4_000);
    expect(hook.result.current.sw.pending).not.toBeNull();
    expect(texts()).toEqual(['Switching to input 2: it takes over at its next key frame.']);
    expect(statusReads(calls)).toBeGreaterThan(0);
  });

  it('the timeout fires with no new read', async () => {
    const { hook } = await page(() => two());
    await tick(1_000);
    const { calls } = mockFetch((url, init) => (url === STATUS_URL ? hangUntilAborted(init) : json(202, ACCEPTED)));
    act(() => hook.result.current.sw.activate(1, undefined));
    await tick(15_000 + SETTLE_GRACE_MS - 100);
    expect(hook.result.current.sw.pending).not.toBeNull();
    const before = statusReads(calls);
    await tick(100);
    expect(hook.result.current.sw.pending).toBeNull();
    expect(texts().at(-1)).toBe("Input 2 didn't take over within 15 s. The stream stayed on input 1.");
    expect(statusReads(calls)).toBe(before + 1);
  });

  it("the list's pending switch refreshes the list read", async () => {
    await signInAs('editor');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(T0);
    let st = two();
    const LIST = `${BASE}/api/v1/status`;
    const { calls } = mockFetch((url) => {
      if (url === LIST) return json(200, { streams: [st] });
      if (url === ACTIVATE_URL) return json(202, ACCEPTED);
      return json(404, { error: { code: 'not_found', message: 'nope' } });
    });
    const hook = renderHook(
      () => {
        const q = useStatuses();
        const row = q.data?.streams.find((s) => s.name === 'cam1');
        const sw = useInputSwitch('cam1', { status: row, at: q.dataUpdatedAt });
        return { q, sw };
      },
      { wrapper: wrapper() },
    );
    await tick(0);
    const reads = () => calls.filter((c) => c.url === LIST).length;
    expect(reads()).toBe(1);
    await tick(1_000);
    act(() => hook.result.current.sw.activate(1, null));
    st = two({ pinned_input: 1 });
    await tick(0);
    expect(reads()).toBe(2);
    st = two({ active_input: 1, pinned_input: 1 });
    await tick(2_000);
    expect(reads()).toBeGreaterThanOrEqual(3);
    expect(hook.result.current.sw.pending).toBeNull();
    expect(texts().at(-1)).toBe('Input 2 took over, pinned.');
  });

  it('a 200 for input 0 says Back to automatic', async () => {
    const { hook } = await page(
      () => two({ active_input: 0, pinned_input: -1 }),
      () => json(200, { stream: 'cam1', input: 0, state: 'active', pinned_input: -1 }),
    );
    act(() => hook.result.current.sw.activate(0, undefined));
    await tick(0);
    expect(hook.result.current.sw.pending).toBeNull();
    expect(texts()).toEqual(['Back to automatic: input 1 is in use.']);
  });

  it('a 200 for input 2 says it is in use, pinned', async () => {
    const { hook } = await page(
      () => two({ active_input: 1 }),
      () => json(200, { stream: 'cam1', input: 1, state: 'active', pinned_input: 1 }),
    );
    act(() => hook.result.current.sw.activate(1, undefined));
    await tick(0);
    expect(texts()).toEqual(['Input 2 is in use, pinned.']);
  });

  it('a refusal says why, as an error', async () => {
    const { hook } = await page(
      () => two(),
      () => json(409, { error: { code: 'not_running', message: 'the stream is not running' } }),
    );
    act(() => hook.result.current.sw.activate(1, undefined));
    await tick(0);
    expect(hook.result.current.sw.busy).toBe(false);
    expect(texts()).toEqual(['Not switched: the stream is not running.']);
    expect(tones()).toEqual(['error']);
  });

  it('a read taken before the 202, handed over after it, never settles it; a later one does', async () => {
    await signInAs('editor');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(T0);
    mockFetch((url, init) =>
      url.endsWith('/activate') && init.method === 'POST' ? json(202, ACCEPTED) : hangUntilAborted(init),
    );
    const before = T0.getTime();
    const hook = renderHook(({ read }: { read: { status: Status; at: number } }) => useInputSwitch('cam1', read), {
      wrapper: wrapper(),
      initialProps: { read: { status: two(), at: before } },
    });
    await tick(1_000);
    act(() => hook.result.current.activate(1, undefined));
    await tick(0);
    expect(hook.result.current.pending).not.toBeNull();
    // A new status object (pin -1: it would fail the switch) read before the 202 arrived.
    hook.rerender({ read: { status: two({ pinned_input: -1 }), at: before + 500 } });
    await tick(0);
    expect(hook.result.current.pending).not.toBeNull();
    expect(texts()).toEqual(['Switching to input 2: it takes over at its next key frame.']);
    // The same answer read after the 202: the pin cleared, so it failed.
    hook.rerender({ read: { status: two({ pinned_input: -1 }), at: Date.now() } });
    await tick(0);
    expect(hook.result.current.pending).toBeNull();
    expect(texts().at(-1)).toBe("Input 2 didn't take over. The stream stayed on input 1.");
  });

  it('a POST that answers after the page has gone still says its answer, naming the stream', async () => {
    let answer: ((r: Response) => void) | undefined;
    const { hook } = await page(
      () => two(),
      () =>
        new Promise<Response>((r) => {
          answer = r;
        }),
    );
    await tick(1_000);
    act(() => hook.result.current.sw.activate(1, undefined));
    await tick(0);
    hook.unmount();
    answer?.(json(202, ACCEPTED));
    await tick(0);
    expect(texts()).toEqual(['cam1: Switching to input 2: it takes over at its next key frame.']);
    toast.mockReset();

    // A refusal, and a 200.
    const second = await page(
      () => two(),
      () =>
        new Promise<Response>((r) => {
          answer = r;
        }),
    );
    act(() => second.hook.result.current.sw.activate(1, undefined));
    await tick(0);
    second.hook.unmount();
    answer?.(json(409, { error: { code: 'not_running', message: 'the stream is not running' } }));
    await tick(0);
    expect(texts()).toEqual(['cam1: Not switched: the stream is not running.']);
    expect(tones()).toEqual(['error']);
  });

  it('useSwitching lists the stream while its switch is pending', async () => {
    let st = two();
    const { hook } = await page(() => st);
    const sw = renderHook(() => useSwitching());
    expect([...sw.result.current]).toEqual([]);
    act(() => hook.result.current.sw.activate(1, undefined));
    st = two({ pinned_input: 1 });
    await tick(0);
    expect([...sw.result.current]).toEqual(['cam1']);
    st = two({ active_input: 1, pinned_input: 1 });
    await tick(2_000);
    expect([...sw.result.current]).toEqual([]);

    // Again, then unmounted.
    act(() => hook.result.current.sw.activate(1, undefined));
    st = two({ pinned_input: 1 });
    await tick(0);
    expect([...sw.result.current]).toEqual(['cam1']);
    hook.unmount();
    expect([...sw.result.current]).toEqual([]);
  });

  it('useSwitching is cleared on sign-out', async () => {
    const { hook } = await page(() => two());
    const sw = renderHook(() => useSwitching());
    act(() => hook.result.current.sw.activate(1, undefined));
    await tick(0);
    expect([...sw.result.current]).toEqual(['cam1']);
    act(() => signOut('user'));
    expect([...sw.result.current]).toEqual([]);
  });
});
