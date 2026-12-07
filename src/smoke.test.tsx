import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PREFS_KEY } from './lib/prefs';
import { mount } from './main';

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  history.replaceState(null, '', '/');
});

describe('smoke', () => {
  it('mounts and, signed out, shows the sign-in page', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const r = mount(root);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    await waitFor(() => expect(location.hash).toBe('#/login'));
    expect(document.title).toBe('Sign in · Open Streamer console');
    r.unmount();
  });

  it('applies the stored theme before the first paint', () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ theme: 'dark' }));
    const root = document.createElement('div');
    document.body.append(root);
    const r = mount(root);
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    r.unmount();
  });
});
