import { afterEach, describe, expect, it, vi } from 'vitest';
import { anySignal } from './signals';

type WithAny = { any?: (s: AbortSignal[]) => AbortSignal };
const statics = AbortSignal as unknown as WithAny;
const nativeAny = statics.any;

/** Runs fn with AbortSignal.any deleted, as on Safari before 17.4. */
function withoutAny(fn: () => void) {
  delete statics.any;
  try {
    fn();
  } finally {
    statics.any = nativeAny;
  }
}

afterEach(() => {
  statics.any = nativeAny;
});

describe('anySignal', () => {
  it('uses AbortSignal.any when present', () => {
    expect(typeof nativeAny).toBe('function');
    const spy = vi.spyOn(AbortSignal as unknown as Required<WithAny>, 'any');
    const a = new AbortController();
    const s = anySignal([a.signal]);
    expect(spy).toHaveBeenCalledWith([a.signal]);
    a.abort('why');
    expect(s.aborted).toBe(true);
    expect(s.reason).toBe('why');
  });

  it('with AbortSignal.any deleted, aborting either source aborts the result with that source reason', () => {
    withoutAny(() => {
      for (const which of [0, 1]) {
        const cs = [new AbortController(), new AbortController()];
        const s = anySignal(cs.map((c) => c.signal));
        expect(s.aborted).toBe(false);
        const reason = new DOMException('t', 'TimeoutError');
        cs[which]?.abort(reason);
        expect(s.aborted).toBe(true);
        expect(s.reason).toBe(reason);
      }
    });
  });

  it('an already-aborted source gives an aborted result', () => {
    withoutAny(() => {
      const a = new AbortController();
      a.abort('early');
      const s = anySignal([new AbortController().signal, a.signal]);
      expect(s.aborted).toBe(true);
      expect(s.reason).toBe('early');
    });
    const b = new AbortController();
    b.abort('native');
    expect(anySignal([b.signal]).aborted).toBe(true);
  });

  it('the fallback removes its listeners after aborting', () => {
    withoutAny(() => {
      const cs = [new AbortController(), new AbortController()];
      const adds = cs.map((c) => vi.spyOn(c.signal, 'addEventListener'));
      const removes = cs.map((c) => vi.spyOn(c.signal, 'removeEventListener'));
      const s = anySignal(cs.map((c) => c.signal));
      cs[1]?.abort('x');
      expect(s.aborted).toBe(true);
      for (let i = 0; i < 2; i++) {
        expect(adds[i]).toHaveBeenCalledTimes(1);
        expect(removes[i]).toHaveBeenCalledTimes(1);
        expect(removes[i]?.mock.calls[0]?.[1]).toBe(adds[i]?.mock.calls[0]?.[1]);
      }
      // A later abort of the other source changes nothing.
      cs[0]?.abort('y');
      expect(s.reason).toBe('x');
    });
  });

  it('the fallback calls no setTimeout', () => {
    const st = vi.spyOn(globalThis, 'setTimeout');
    withoutAny(() => {
      const a = new AbortController();
      const s = anySignal([a.signal, new AbortController().signal]);
      a.abort();
      expect(s.aborted).toBe(true);
    });
    expect(st).not.toHaveBeenCalled();
  });
});
