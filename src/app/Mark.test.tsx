import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import animatedDark from '../assets/logo/mark-animated-dark-96.webp';
import animatedLight from '../assets/logo/mark-animated-light-96.webp';
import stillDark from '../assets/logo/mark-small-dark.svg';
import stillLight from '../assets/logo/mark-small-light.svg';
import { REDUCED_MOTION } from '../ui/useMediaQuery';
import { Mark } from './Slate';
import { applyTheme } from './theme';

/** A system that asks for reduced motion or not, and can change its mind; every other query is false. */
function motion(reduced: boolean) {
  const listeners = new Set<() => void>();
  let now = reduced;
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() {
      return q === REDUCED_MOTION && now;
    },
    media: q,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  return (next: boolean) => {
    now = next;
    for (const fn of listeners) fn();
  };
}

function mark(): HTMLImageElement {
  const { container } = render(<Mark />);
  const images = container.querySelectorAll('img');
  // One image, so only the file in use is loaded.
  expect(images).toHaveLength(1);
  return images[0] as HTMLImageElement;
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-bs-theme');
});

describe('Mark', () => {
  it('uses four different files', () => {
    expect(new Set([animatedLight, animatedDark, stillLight, stillDark]).size).toBe(4);
  });

  it.each([
    ['light', false, animatedLight],
    ['dark', false, animatedDark],
    ['light', true, stillLight],
    ['dark', true, stillDark],
  ] as const)('theme %s, reduced motion %s', (theme, reduced, file) => {
    motion(reduced);
    applyTheme(theme);
    const img = mark();
    expect(img).toHaveAttribute('src', file);
    expect(img).toHaveClass('slate-mark');
    // Decorative: the name stands beside it.
    expect(img).toHaveAttribute('alt', '');
  });

  it('follows a switch of the theme on screen, whatever the system says', () => {
    motion(false);
    applyTheme('light');
    const img = mark();
    act(() => applyTheme('dark'));
    expect(img).toHaveAttribute('src', animatedDark);
    act(() => applyTheme('light'));
    expect(img).toHaveAttribute('src', animatedLight);
  });

  it('stands still as soon as the system asks for reduced motion', () => {
    const ask = motion(false);
    applyTheme('dark');
    const img = mark();
    act(() => ask(true));
    expect(img).toHaveAttribute('src', stillDark);
  });
});
