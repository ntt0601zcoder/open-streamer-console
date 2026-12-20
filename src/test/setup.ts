import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// jsdom has no layout, and its window.scrollTo only reports "Not
// implemented". The shell scrolls to the top after each navigation, so a
// silent no-op stands in for it. A plain property, not a spy, so
// restoreMocks never puts jsdom's back. The scripts' tests run in node, with no window.
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'scrollTo', { configurable: true, writable: true, value: () => {} });
}

// jsdom's media elements only report "Not implemented" for play, pause
// and load. The players call them, so silent stand-ins take their place:
// play resolves, as a browser that allows muted autoplay does. Plain
// properties again, so restoreMocks puts these back, not jsdom's.
if (typeof HTMLMediaElement !== 'undefined') {
  for (const [name, value] of [
    ['play', () => Promise.resolve()],
    ['pause', () => {}],
    ['load', () => {}],
  ] as const) {
    Object.defineProperty(HTMLMediaElement.prototype, name, { configurable: true, writable: true, value });
  }
}

// jsdom has no layout either: a Range measures nothing, and has no getClientRects at all.
// CodeMirror measures one to draw the cursor and to scroll it into view; without these it
// throws in a timer, which only prints to stderr. Empty measures stand in.
if (typeof Range !== 'undefined' && typeof Range.prototype.getClientRects !== 'function') {
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value: () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }),
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
}

// Vitest runs without globals, so Testing Library cannot register its own cleanup.
afterEach(() => {
  cleanup();
});
