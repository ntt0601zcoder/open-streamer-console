import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useActiveWhileVisible } from './useVisibility';

let state: DocumentVisibilityState = 'visible';

function setVisibility(v: DocumentVisibilityState) {
  state = v;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

beforeEach(() => {
  state = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  // jsdom's own getter lives on Document.prototype: dropping the stub brings it back.
  delete (document as { visibilityState?: unknown }).visibilityState;
});

describe('useActiveWhileVisible', () => {
  it('inactive while hidden at mount; active once visible', () => {
    state = 'hidden';
    const { result } = renderHook(() => useActiveWhileVisible());
    expect(result.current).toEqual({ active: false, pausedHidden: false });
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(result.current.active).toBe(false);
    setVisibility('visible');
    expect(result.current).toEqual({ active: true, pausedHidden: false });
  });

  it('60 s hidden turns it inactive and pausedHidden; visible again resets both', () => {
    const { result } = renderHook(() => useActiveWhileVisible());
    expect(result.current).toEqual({ active: true, pausedHidden: false });
    setVisibility('hidden');
    act(() => {
      vi.advanceTimersByTime(59_999);
    });
    expect(result.current.active).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toEqual({ active: false, pausedHidden: true });
    setVisibility('visible');
    expect(result.current).toEqual({ active: true, pausedHidden: false });
  });

  it('a short hide (59 s) keeps it active', () => {
    const { result } = renderHook(() => useActiveWhileVisible());
    setVisibility('hidden');
    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    setVisibility('visible');
    // The spell is over: its timer must not fire later.
    setVisibility('hidden');
    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(result.current).toEqual({ active: true, pausedHidden: false });
    setVisibility('visible');
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(result.current).toEqual({ active: true, pausedHidden: false });
  });

  it('a custom spell length', () => {
    const { result } = renderHook(() => useActiveWhileVisible(1000));
    setVisibility('hidden');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current).toEqual({ active: false, pausedHidden: true });
  });
});
