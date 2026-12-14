import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../api/session';
import { signInForTest } from '../test/http';
import { TOAST_MS, ToastProvider, useAnnounce, useToast } from './Toasts';

function Pusher() {
  const toast = useToast();
  const announce = useAnnounce();
  return (
    <>
      <button type="button" onClick={() => toast({ text: 'Saved: applied as live' })}>
        ok
      </button>
      <button type="button" onClick={() => toast({ text: 'Delete failed', tone: 'error' })}>
        err
      </button>
      <button type="button" onClick={() => announce('Upload 50 % done')}>
        say
      </button>
      <button type="button" onClick={() => toast({ text: 'Failed: srt://h:9999?passphrase=hunter22', tone: 'error' })}>
        secret
      </button>
      <button type="button" onClick={() => announce('Copied http://h/x?token=t0k')}>
        saysecret
      </button>
    </>
  );
}

function Bare() {
  useToast();
  return null;
}

afterEach(() => vi.useRealTimers());

describe('Toasts', () => {
  it('one polite live region', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <Pusher />
      </ToastProvider>,
    );
    const regions = document.querySelectorAll('[aria-live]');
    expect(regions).toHaveLength(1);
    expect(regions[0]).toHaveAttribute('aria-live', 'polite');
    await user.click(screen.getByRole('button', { name: 'ok' }));
    await user.click(screen.getByRole('button', { name: 'err' }));
    await user.click(screen.getByRole('button', { name: 'say' }));
    const region = regions[0] as HTMLElement;
    expect(region).toHaveTextContent('Saved: applied as live');
    expect(region).toHaveTextContent('Delete failed');
    expect(region).toHaveTextContent('Upload 50 % done');
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0);
  });

  it('each toast is shown (.toast.show)', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <Pusher />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'ok' }));
    await user.click(screen.getByRole('button', { name: 'err' }));
    const toasts = document.querySelectorAll('.toasts .toast');
    expect(toasts).toHaveLength(2);
    for (const t of toasts) {
      expect(t).toHaveClass('toast', 'show');
      expect(t.querySelector('.toast-body')).not.toBeNull();
    }
    expect(toasts[0]).toHaveAttribute('data-tone', 'ok');
    expect(toasts[1]).toHaveAttribute('data-tone', 'error');
    expect(toasts[0]?.querySelector('.toast-body')).toHaveTextContent('Saved: applied as live');
  });

  it('toast and announcement text is redacted (R-CN9)', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <Pusher />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'secret' }));
    await user.click(screen.getByRole('button', { name: 'saysecret' }));
    const region = document.querySelector('[aria-live]') as HTMLElement;
    expect(region).toHaveTextContent('passphrase=xxxxx');
    expect(region).toHaveTextContent('token=xxxxx');
    expect(document.body).not.toHaveTextContent('hunter22');
    expect(document.body).not.toHaveTextContent('t0k');
  });

  it('ok toasts leave on their own; errors stay until dismissed', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Pusher />
      </ToastProvider>,
    );
    act(() => screen.getByRole('button', { name: 'ok' }).click());
    act(() => screen.getByRole('button', { name: 'err' }).click());
    act(() => {
      vi.advanceTimersByTime(TOAST_MS);
    });
    expect(screen.queryByText('Saved: applied as live')).toBeNull();
    expect(screen.getByText('Delete failed')).toBeInTheDocument();
    act(() => screen.getByRole('button', { name: 'Dismiss: Delete failed' }).click());
    expect(screen.queryByText('Delete failed')).toBeNull();
  });

  it('useToast outside the provider is an error', () => {
    vi.spyOn(globalThis, 'reportError').mockImplementation(() => {});
    expect(() => render(<Bare />)).toThrow(/ToastProvider/);
  });

  it('a sign-out clears every toast, its timers and the announcement (I2)', async () => {
    await signInForTest();
    const user = userEvent.setup();
    const st = vi.spyOn(globalThis, 'clearTimeout');
    render(
      <ToastProvider>
        <Pusher />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'ok' }));
    await user.click(screen.getByRole('button', { name: 'err' }));
    await user.click(screen.getByRole('button', { name: 'say' }));
    const region = document.querySelector('[aria-live]') as HTMLElement;
    expect(region).toHaveTextContent('Saved: applied as live');
    const before = st.mock.calls.length;
    act(() => signOut('idle'));
    expect(region).toHaveTextContent(/^$/);
    expect(region.querySelectorAll('.toast')).toHaveLength(0);
    // The ok toast's dismiss timer went with it.
    expect(st.mock.calls.length).toBe(before + 1);
    // A later sign-in starts empty, and new toasts show as before.
    await signInForTest();
    expect(region).toHaveTextContent(/^$/);
    await user.click(screen.getByRole('button', { name: 'ok' }));
    expect(region).toHaveTextContent('Saved: applied as live');
    signOut('user');
  });
});
