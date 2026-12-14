import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentSession, signOut } from '../api/session';
import { PREFS_KEY, readPrefs, writePrefs } from '../lib/prefs';
import { renderUi, signInAs } from '../test/render';
import { stopIdle } from './idleControl';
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
    expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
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
      'Open streams start playing, muted, when you open their page. Streams that need a token never start on their own.',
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
