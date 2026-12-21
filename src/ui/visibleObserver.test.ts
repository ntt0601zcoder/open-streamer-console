import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { observeVisible } from './visibleObserver';

/** A counting stand-in IntersectionObserver: each instance remembers its targets and its options. */
class FakeObserver {
  static all: FakeObserver[] = [];
  targets: Element[] = [];
  disconnected = 0;
  constructor(
    readonly cb: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit,
  ) {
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
    this.disconnected++;
  }
  takeRecords() {
    return [];
  }
  /** Reports the given targets on screen (on) or off it. */
  report(targets: Element[], on: boolean) {
    this.cb(
      targets.map((target) => ({ target, isIntersecting: on }) as IntersectionObserverEntry),
      this as unknown as IntersectionObserver,
    );
  }
}

const els = (n: number) => Array.from({ length: n }, () => document.createElement('span'));
const two = (): [Element, Element] => [document.createElement('span'), document.createElement('span')];

beforeEach(() => {
  FakeObserver.all = [];
  Object.defineProperty(window, 'IntersectionObserver', { configurable: true, writable: true, value: FakeObserver });
});

afterEach(() => {
  // biome-ignore lint/suspicious/noExplicitAny: jsdom has none; the stub is removed again.
  delete (window as any).IntersectionObserver;
});

describe('observeVisible', () => {
  it('1000 elements share one observer', () => {
    const offs = els(1000).map((el) => observeVisible(el, () => {}));
    expect(FakeObserver.all).toHaveLength(1);
    expect(FakeObserver.all[0]?.targets).toHaveLength(1000);
    expect(FakeObserver.all[0]?.options?.rootMargin).toBe('120px 0px');
    for (const off of offs) off();
  });

  it('another rootMargin gets its own observer', () => {
    const [a, b] = two();
    const offA = observeVisible(a, () => {});
    const offB = observeVisible(b, () => {}, '0px');
    expect(FakeObserver.all.map((o) => o.options?.rootMargin)).toEqual(['120px 0px', '0px']);
    offA();
    offB();
  });

  it('its callback reaches only its element', () => {
    const [a, b] = two();
    const seenA = vi.fn();
    const seenB = vi.fn();
    const offA = observeVisible(a, seenA);
    const offB = observeVisible(b, seenB);
    FakeObserver.all[0]?.report([a], true);
    expect(seenA).toHaveBeenCalledWith(true);
    expect(seenB).not.toHaveBeenCalled();
    FakeObserver.all[0]?.report([b], false);
    expect(seenB).toHaveBeenCalledWith(false);
    expect(seenA).toHaveBeenCalledTimes(1);
    offA();
    // An entry still queued for an element no longer watched reaches nobody.
    FakeObserver.all[0]?.report([a], false);
    expect(seenA).toHaveBeenCalledTimes(1);
    offB();
  });

  it('the last unobserve disconnects it', () => {
    const [a, b] = two();
    const offA = observeVisible(a, () => {});
    const offB = observeVisible(b, () => {});
    const io = FakeObserver.all[0] as FakeObserver;
    offA();
    expect(io.disconnected).toBe(0);
    expect(io.targets).toEqual([b]);
    // Twice is harmless.
    offA();
    expect(io.targets).toEqual([b]);
    offB();
    expect(io.disconnected).toBe(1);
    // The next watch makes a new observer.
    const offC = observeVisible(a, () => {});
    expect(FakeObserver.all).toHaveLength(2);
    offC();
  });

  it("a second watch of an element takes it over: the first watch's unwatch leaves it watched", () => {
    const [a] = two();
    const first = vi.fn();
    const second = vi.fn();
    const offFirst = observeVisible(a, first);
    const offSecond = observeVisible(a, second);
    const io = FakeObserver.all[0] as FakeObserver;
    offFirst();
    expect(io.targets).toContain(a);
    io.report([a], true);
    expect(second).toHaveBeenCalledWith(true);
    expect(first).not.toHaveBeenCalled();
    offSecond();
    expect(io.disconnected).toBe(1);
  });

  it('without IntersectionObserver it watches nothing', () => {
    // biome-ignore lint/suspicious/noExplicitAny: jsdom has none; this test runs without the stub.
    delete (window as any).IntersectionObserver;
    const seen = vi.fn();
    const off = observeVisible(document.createElement('span'), seen);
    off();
    expect(seen).not.toHaveBeenCalled();
  });
});
