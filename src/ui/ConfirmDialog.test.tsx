import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

describe('ConfirmDialog', () => {
  it('confirm and cancel', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="End this session?"
        confirmLabel="End session"
        onConfirm={onConfirm}
        onCancel={onCancel}
      >
        The viewer is refused for 60 s from that address.
      </ConfirmDialog>,
    );
    expect(screen.getByRole('dialog', { name: 'End this session?' })).toHaveTextContent('refused for 60 s');
    await user.click(screen.getByRole('button', { name: 'End session' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('requireText keeps the action off until the text is typed exactly', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Delete cam1"
        confirmLabel="Delete"
        danger
        requireText="cam1"
        onConfirm={onConfirm}
        onCancel={() => {}}
      >
        This removes the stream.
      </ConfirmDialog>,
    );
    const go = screen.getByRole('button', { name: 'Delete' });
    expect(go).toBeDisabled();
    await user.type(screen.getByLabelText('Type cam1 to confirm'), 'cam');
    expect(go).toBeDisabled();
    await user.type(screen.getByLabelText('Type cam1 to confirm'), '1');
    expect(go).toBeEnabled();
    await user.click(go);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('busy disables the action and says so', () => {
    render(
      <ConfirmDialog open title="t" confirmLabel="Delete" busy onConfirm={() => {}} onCancel={() => {}}>
        x
      </ConfirmDialog>,
    );
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveAttribute('aria-disabled', 'true');
  });
});
