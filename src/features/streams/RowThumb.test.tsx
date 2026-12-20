import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { hangUntilAborted, headerOf, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { ROW_THUMB_MS, RowThumb } from './RowThumb';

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
  report(on: boolean) {
    const entries = this.targets.map((target) => ({ target, isIntersecting: on }) as IntersectionObserverEntry);
    this.cb(entries, this as unknown as IntersectionObserver);
  }
}

/** Reports every observed thumb whose name is in names as on screen. */
function show(names: string[]) {
  act(() => {
    for (const o of FakeObserver.all)
      if (o.targets.some((t) => names.includes(t.getAttribute('data-name') ?? ''))) o.report(true);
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
});
