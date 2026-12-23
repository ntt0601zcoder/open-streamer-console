import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { PREFS_KEY } from '../lib/prefs';
import { ThemeToggle } from './ThemeToggle';
import { applyTheme } from './theme';

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-bs-theme');
  localStorage.removeItem(PREFS_KEY);
});

describe('ThemeToggle', () => {
  it('in light it is "Switch to dark theme"; a click turns the page dark and renames it', async () => {
    const user = userEvent.setup();
    // jsdom has no matchMedia: the system counts as light.
    applyTheme(undefined);
    render(<ThemeToggle />);
    const button = screen.getByRole('button', { name: 'Switch to dark theme' });
    expect(button).toHaveClass('nav-link');
    await user.click(button);
    expect(document.documentElement.dataset.bsTheme).toBe('dark');
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBe(button);
  });
});
