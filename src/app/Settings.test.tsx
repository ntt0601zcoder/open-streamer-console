import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentSession, signIn, signOut } from '../api/session';
import { PREFS_KEY, readPrefs, writePrefs } from '../lib/prefs';
import { readSession, writeSession } from '../lib/sessionStore';
import { json, loginDoc, mockFetch, SERVER, tokenOf } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { startIdle, stopIdle } from './idleControl';
import { Settings } from './Settings';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

afterEach(() => {
  stopIdle();
  vi.useRealTimers();
  signOut('user');
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

function idleSelect(): HTMLSelectElement {
  return screen.getByRole('combobox', { name: 'Sign out after inactivity' }) as HTMLSelectElement;
}

describe('Settings', () => {
  it('idle is Off by default', () => {
    renderUi(<Settings open onClose={() => {}} />);
    expect(idleSelect().value).toBe('0');
    expect(screen.getByRole('option', { name: 'Off' })).toHaveProperty('selected', true);
    expect([...idleSelect().options].map((o) => o.text)).toEqual(['Off', '15 min', '30 min', '60 min', '120 min']);
    expect(screen.getByRole('radio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');
  });

  it('choosing 30 writes prefs.idleMinutes 30 and restarts the idle timer', async () => {
    await signInAs('editor');
    vi.useFakeTimers();
    renderUi(<Settings open onClose={() => {}} />);
    fireEvent.change(idleSelect(), { target: { value: '30' } });
    expect(readPrefs().idleMinutes).toBe(30);
    vi.advanceTimersByTime(30 * 60_000 - 1);
    expect(currentSession()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(currentSession()).toBeNull();
  });

  it('choosing Off stops a running idle timer', async () => {
    await signInAs('editor');
    vi.useFakeTimers();
    renderUi(<Settings open onClose={() => {}} />);
    fireEvent.change(idleSelect(), { target: { value: '15' } });
    fireEvent.change(idleSelect(), { target: { value: '0' } });
    vi.advanceTimersByTime(24 * 60 * 60_000);
    expect(currentSession()).not.toBeNull();
  });

  it('a limit set in another tab starts here too, counting from now', async () => {
    await signInAs('editor');
    vi.useFakeTimers();
    startIdle();
    vi.advanceTimersByTime(60 * 60_000);
    writePrefs({ ...readPrefs(), idleMinutes: 15 });
    vi.advanceTimersByTime(15 * 60_000 - 1);
    expect(currentSession()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(currentSession()).toBeNull();
  });

  it('a limit turned on counts from now for the servers no tab is on; a change of it does not', async () => {
    const left = 'http://10.0.0.6:8081';
    const old = Date.now() - 5 * 3_600_000;
    writeSession(left, { token: tokenOf('2'), user: 'alice', expires: Date.now() + 86_400_000, active: old });
    await signInAs('editor');
    renderUi(<Settings open onClose={() => {}} />);
    const before = Date.now();
    fireEvent.change(idleSelect(), { target: { value: '15' } });
    const active = readSession(left)?.active ?? 0;
    expect(active).toBeGreaterThanOrEqual(before);
    vi.useFakeTimers({ now: active + 60_000 });
    fireEvent.change(idleSelect(), { target: { value: '30' } });
    expect(readSession(left)?.active).toBe(active);
  });

  it('says what the inactivity limit counts: every tab with a kept session, this tab without', async () => {
    await signInAs('editor');
    const { unmount } = renderUi(<Settings open onClose={() => {}} />);
    expect(idleSelect()).toHaveAccessibleDescription(
      'With no pointer or key input in this tab for this long, the console signs out.',
    );
    unmount();
    signOut('user');
    const fetched = mockFetch((url) =>
      url.endsWith('/login') ? json(200, loginDoc()) : new Response(null, { status: 204 }),
    );
    await signIn(SERVER, 'alice', 'correct horse');
    renderUi(<Settings open onClose={() => {}} />);
    expect(idleSelect()).toHaveAccessibleDescription(
      'With no pointer or key input for this long, in any tab, the console signs out. Time with the browser closed counts.',
    );
    signOut('user');
    fetched.spy.mockRestore();
  });

  it('the theme radios form a radiogroup named Theme; Dark pins data-theme and data-bs-theme', async () => {
    const user = userEvent.setup();
    renderUi(<Settings open onClose={() => {}} />);
    const group = screen.getByRole('radiogroup', { name: 'Theme' });
    // Tabler's segmented control, one tab stop: the chosen option.
    expect(group).toHaveClass('nav-segmented');
    expect(
      within(group)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual(['System', 'Light', 'Dark']);
    expect(within(group).getByRole('radio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(group).getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(document.documentElement).toHaveAttribute('data-bs-theme', 'dark');
    expect(within(group).getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
    // Arrows move and choose, as in any radio group.
    await user.keyboard('{ArrowLeft}');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(document.documentElement).toHaveAttribute('data-bs-theme', 'light');
  });

  it('Autoplay previews is a Tabler switch and Sign out after inactivity a select', () => {
    renderUi(<Settings open onClose={() => {}} />);
    const autoplay = screen.getByRole('checkbox', { name: 'Autoplay previews' });
    expect(autoplay).toHaveClass('form-check-input');
    expect(autoplay.closest('.form-switch')).not.toBeNull();
    expect(autoplay).toBeChecked();
    // The console's select (ui.css: select.input is Tabler's form-select).
    expect(idleSelect().tagName).toBe('SELECT');
    expect(idleSelect()).toHaveClass('input');
  });

  it('theme override sets data-theme', () => {
    renderUi(<Settings open onClose={() => {}} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(readPrefs().theme).toBe('dark');
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    fireEvent.click(screen.getByRole('radio', { name: 'System' }));
    expect(document.documentElement).not.toHaveAttribute('data-theme');
    expect(readPrefs().theme).toBeUndefined();
  });

  it('nothing but theme, idle and autoplay is written', () => {
    writePrefs({
      lastServerUrl: 'http://10.0.0.5:8081',
      lastUser: 'alice',
      recent: ['http://h:1'],
      idleMinutes: 0,
      autoplay: true,
    });
    const before = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
    renderUi(<Settings open onClose={() => {}} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    fireEvent.change(idleSelect(), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Autoplay previews' }));
    expect(localStorage.length).toBe(1);
    const after = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
    expect(after).toEqual({ ...before, theme: 'dark', idleMinutes: 60, autoplay: false });
  });

  it('Autoplay previews writes prefs.autoplay', () => {
    renderUi(<Settings open onClose={() => {}} />);
    const box = screen.getByRole('checkbox', { name: 'Autoplay previews' });
    expect(box).toBeChecked();
    expect(box).toHaveAccessibleDescription(
      "Open streams start playing, muted, when you open their page, and in the Streams grid when you point at or focus their card. Streams that need a token never start on their own. Each preview counts as a viewer session; an HLS or DASH one lasts until the server's idle timeout.",
    );
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(readPrefs().autoplay).toBe(false);
    fireEvent.click(box);
    expect(readPrefs().autoplay).toBe(true);
  });

  it('Close calls onClose', () => {
    const onClose = vi.fn();
    renderUi(<Settings open onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
