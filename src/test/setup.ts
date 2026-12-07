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

// Vitest runs without globals, so Testing Library cannot register its own cleanup.
afterEach(() => {
  cleanup();
});
