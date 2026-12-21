import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { hangUntilAborted, headerOf, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { ROW_THUMB_MAX_MS, ROW_THUMB_MS, RowThumb, thumbDelay } from './RowThumb';

/** A stand-in IntersectionObserver: each instance remembers its targets; show() reports them on screen. */
class FakeObserver {
  static all: FakeObserver[] = [];
  targets: Element[] = [];
  constructor(readonly cb: IntersectionObserverCallback) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.targets.push(el);
  }
  unobserve(el: Element) {
    this.targets = this.targets.filter((t) => t !== el);
  }
  disconnect() {
    this.targets = [];
  }
  takeRecords() {
    return [];
  }
  /** Reports the targets that pick keeps (all by default) on screen or off it. */
  report(on: boolean, pick: (t: Element) => boolean = () => true) {
    const entries = this.targets
      .filter(pick)
      .map((target) => ({ target, isIntersecting: on }) as IntersectionObserverEntry);
    if (entries.length > 0) this.cb(entries, this as unknown as IntersectionObserver);
  }
}

/** Reports every observed thumb whose name is in names as on screen (the rows share one observer). */
function show(names: string[]) {
  act(() => {
    for (const o of FakeObserver.all) o.report(true, (t) => names.includes(t.getAttribute('data-name') ?? ''));
  });
}

function urlApi() {
  let n = 0;
  const create = vi.fn(() => `blob:row-${++n}`);
  const revoke = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke });
  return { create, revoke };
}

const notFound = () => json(404, { error: { code: 'not_found', message: 'no thumbnail' } });

/** Advances the fake clock by ms, and checks the read count is still n just before it and n + 1 at it. */
async function nextReadAfter(calls: unknown[], ms: number) {
  const n = calls.length;
  await vi.advanceTimersByTimeAsync(ms - 1_000);
  expect(calls).toHaveLength(n);
  await vi.advanceTimersByTimeAsync(1_000);
  await waitFor(() => expect(calls).toHaveLength(n + 1));
}

const jpeg = () =>
  new Response(new Blob(['jpeg'], { type: 'image/jpeg' }), { headers: { 'Content-Type': 'image/jpeg' } });

function setVisibility(v: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
}

const Three = () => (
  <>
    <RowThumb name="a" />
    <RowThumb name="b" />
    <RowThumb name="c" />
  </>
);

beforeEach(() => {
  FakeObserver.all = [];
  Object.defineProperty(window, 'IntersectionObserver', { configurable: true, writable: true, value: FakeObserver });
});

afterEach(() => {
  // biome-ignore lint/suspicious/noExplicitAny: jsdom has none; the stub is removed again.
  delete (window as any).IntersectionObserver;
  setVisibility('visible');
  signOut('user');
});

describe('RowThumb', () => {
  it('only rows on screen fetch their thumbnail; unmount aborts and revokes', async () => {
    await signInAs('viewer');
    const { create, revoke } = urlApi();
    const signals: AbortSignal[] = [];
    const { calls } = mockFetch((_url, init) => {
      if (init.signal) signals.push(init.signal);
      return jpeg();
    });
    const { unmount, container } = renderUi(<Three />);
    // Nothing is fetched before the observer reports a row on screen.
    await act(async () => {});
    expect(calls).toHaveLength(0);
    show(['a', 'c']);
    await waitFor(() => expect(container.querySelectorAll('img')).toHaveLength(2));
    expect(calls.map((c) => new URL(c.url).pathname).sort()).toEqual([
      '/api/v1/streams/a/thumbnail.jpg',
      '/api/v1/streams/c/thumbnail.jpg',
    ]);
    expect(headerOf(calls[0]?.init ?? {}, 'Authorization')).toMatch(/^Basic /);
    // Decorative: the row's link names the stream.
    for (const img of container.querySelectorAll('img')) expect(img).toHaveAttribute('alt', '');
    expect(container.querySelector('[data-name="b"]')).toHaveAttribute('data-state', 'none');
    expect(create).toHaveBeenCalledTimes(2);
    unmount();
    expect(signals.length).toBeGreaterThanOrEqual(2);
    expect(signals.every((s) => s.aborted)).toBe(true);
    expect(revoke.mock.calls.map((c) => c[0]).sort()).toEqual(['blob:row-1', 'blob:row-2']);
  });

  it('a 404 shows the placeholder', async () => {
    await signInAs('viewer');
    urlApi();
    mockFetch(() => json(404, { error: { code: 'not_found', message: 'no thumbnail' } }));
    const { container } = renderUi(<RowThumb name="a" />);
    show(['a']);
    await waitFor(() => expect(container.querySelector('[data-name="a"]')).toHaveAttribute('data-state', 'none'));
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.row-thumb svg')).not.toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('reads again every ROW_THUMB_MS and revokes the URL it replaces', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await signInAs('viewer');
      const { revoke } = urlApi();
      const { calls } = mockFetch(jpeg);
      const { container } = renderUi(<RowThumb name="a" />);
      show(['a']);
      await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', 'blob:row-1'));
      expect(ROW_THUMB_MS).toBe(60_000);
      await vi.advanceTimersByTimeAsync(ROW_THUMB_MS);
      await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', 'blob:row-2'));
      expect(calls).toHaveLength(2);
      expect(revoke).toHaveBeenCalledWith('blob:row-1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a hidden tab does not read again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await signInAs('viewer');
      urlApi();
      const { calls } = mockFetch(jpeg);
      const { container } = renderUi(<RowThumb name="a" />);
      show(['a']);
      await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
      expect(calls).toHaveLength(1);
      act(() => setVisibility('hidden'));
      await vi.advanceTimersByTimeAsync(ROW_THUMB_MS * 3);
      expect(calls).toHaveLength(1);
      // Back on the tab, a stale shot is read at once.
      act(() => setVisibility('visible'));
      await waitFor(() => expect(calls).toHaveLength(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it('a read aborted mid-flight is read again at once when the row comes back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await signInAs('viewer');
      urlApi();
      const signals: AbortSignal[] = [];
      // The first read never answers until its row scrolls away; later reads answer at once.
      const { calls } = mockFetch((_url, init) => {
        if (init.signal) signals.push(init.signal);
        return signals.length > 1 ? jpeg() : hangUntilAborted(init);
      });
      const { container } = renderUi(<RowThumb name="a" />);
      show(['a']);
      await waitFor(() => expect(calls).toHaveLength(1));
      act(() => {
        for (const o of FakeObserver.all) o.report(false);
      });
      await waitFor(() => expect(signals[0]?.aborted).toBe(true));
      // Back on screen well within ROW_THUMB_MS: the aborted read never showed a shot, so it is not "recent".
      await vi.advanceTimersByTimeAsync(1_000);
      show(['a']);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(calls).toHaveLength(2);
      await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', 'blob:row-1'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('a row scrolled off screen stops reading', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await signInAs('viewer');
      urlApi();
      const { calls } = mockFetch(jpeg);
      const { container } = renderUi(<RowThumb name="a" />);
      show(['a']);
      await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
      act(() => {
        for (const o of FakeObserver.all) o.report(false);
      });
      await vi.advanceTimersByTimeAsync(ROW_THUMB_MS * 2);
      expect(calls).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it('thumbDelay doubles from ROW_THUMB_MS and stops at ROW_THUMB_MAX_MS', () => {
    expect(ROW_THUMB_MAX_MS).toBe(600_000);
    expect([0, 1, 2, 3, 4, 5, 40].map(thumbDelay)).toEqual([
      60_000, 120_000, 240_000, 480_000, 600_000, 600_000, 600_000,
    ]);
  });

  it('a 404 backs off: 120 s, then 240 s, capped at 10 min; a shot resets it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await signInAs('viewer');
      urlApi();
      let shot = false;
      const { calls } = mockFetch(() => (shot ? jpeg() : notFound()));
      const { container } = renderUi(<RowThumb name="a" />);
      show(['a']);
      await waitFor(() => expect(calls).toHaveLength(1));
      await nextReadAfter(calls, 120_000);
      await nextReadAfter(calls, 240_000);
      await nextReadAfter(calls, 480_000);
      await nextReadAfter(calls, 600_000);
      await nextReadAfter(calls, 600_000);
      // The stream starts making shots: the next 404-free read resets the wait to ROW_THUMB_MS.
      shot = true;
      await nextReadAfter(calls, 600_000);
      await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
      await nextReadAfter(calls, ROW_THUMB_MS);
      // And a 404 after a shot starts the back-off from its first step again.
      shot = false;
      await nextReadAfter(calls, ROW_THUMB_MS);
      await nextReadAfter(calls, 120_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('any other failure keeps ROW_THUMB_MS', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await signInAs('viewer');
      urlApi();
      const { calls } = mockFetch(() => json(503, { error: { code: 'unavailable', message: 'busy' } }));
      renderUi(<RowThumb name="a" />);
      show(['a']);
      await waitFor(() => expect(calls).toHaveLength(1));
      await nextReadAfter(calls, ROW_THUMB_MS);
      await nextReadAfter(calls, ROW_THUMB_MS);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the back-off survives a remount', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await signInAs('viewer');
      urlApi();
      const { calls } = mockFetch(notFound);
      const first = renderUi(<RowThumb name="a" />);
      show(['a']);
      await waitFor(() => expect(calls).toHaveLength(1));
      await vi.advanceTimersByTimeAsync(10_000);
      first.unmount();
      // The list re-rendered the row (a filter, a sort, a page change): no read at once.
      renderUi(<RowThumb name="a" />);
      show(['a']);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(calls).toHaveLength(1);
      // Still 120 s after the 404, not 120 s after the remount.
      await nextReadAfter(calls, 109_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('signing out forgets the back-off', async () => {
    await signInAs('viewer');
    urlApi();
    const first = mockFetch(notFound);
    const view = renderUi(<RowThumb name="a" />);
    show(['a']);
    await waitFor(() => expect(first.calls).toHaveLength(1));
    view.unmount();
    act(() => signOut('user'));
    await signInAs('viewer');
    const again = mockFetch(notFound);
    renderUi(<RowThumb name="a" />);
    show(['a']);
    await waitFor(() => expect(again.calls).toHaveLength(1));
  });

  it("a back-off is one server's: the same name on another server is read at once", async () => {
    await signInAs('viewer');
    urlApi();
    const first = mockFetch(notFound);
    const view = renderUi(<RowThumb name="a" />);
    show(['a']);
    await waitFor(() => expect(first.calls).toHaveLength(1));
    view.unmount();
    // A sign-in to another server, with no sign-out between: the map is not cleared.
    await signInAs('viewer', { name: 'Edge', url: 'http://10.0.0.6:8081', sameOrigin: false, kind: 'listed' });
    const again = mockFetch(notFound);
    renderUi(<RowThumb name="a" />);
    show(['a']);
    await waitFor(() => expect(again.calls).toHaveLength(1));
    expect(again.calls[0]?.url).toContain('10.0.0.6');
  });

  it('1000 rows create one IntersectionObserver', async () => {
    await signInAs('viewer');
    mockFetch(notFound);
    const names = Array.from({ length: 1000 }, (_, i) => `s${i}`);
    renderUi(
      <div>
        {names.map((name) => (
          <RowThumb key={name} name={name} />
        ))}
      </div>,
    );
    expect(FakeObserver.all).toHaveLength(1);
    expect(FakeObserver.all[0]?.targets).toHaveLength(1000);
  });
});
