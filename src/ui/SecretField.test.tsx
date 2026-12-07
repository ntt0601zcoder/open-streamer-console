import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { MASK } from '../lib/redact';
import { SecretField } from './SecretField';

function Harness({ initial, spy }: { initial: string; spy: (v: string) => void }) {
  const [v, setV] = useState(initial);
  return (
    <SecretField
      label="SRT passphrase"
      value={v}
      onChange={(n) => {
        spy(n);
        setV(n);
      }}
    />
  );
}

describe('SecretField', () => {
  it('shows xxxxx', () => {
    render(<Harness initial={MASK} spy={() => {}} />);
    const input = screen.getByLabelText('SRT passphrase') as HTMLInputElement;
    expect(input.value).toBe('xxxxx');
    expect(input).toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'Replace' })).toBeInTheDocument();
  });

  it('Replace empties and focuses', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Harness initial={MASK} spy={spy} />);
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    const input = screen.getByLabelText('SRT passphrase') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input).not.toHaveAttribute('readonly');
    expect(input).toHaveFocus();
    expect(spy).toHaveBeenLastCalledWith('');
    await user.keyboard('new secret');
    expect(spy).toHaveBeenLastCalledWith('new secret');
  });

  it('Keep restores xxxxx', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Harness initial={MASK} spy={spy} />);
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    await user.keyboard('abc');
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    const input = screen.getByLabelText('SRT passphrase') as HTMLInputElement;
    expect(input.value).toBe('xxxxx');
    expect(input).toHaveAttribute('readonly');
    expect(spy).toHaveBeenLastCalledWith(MASK);
    expect(screen.getByRole('button', { name: 'Replace' })).toHaveFocus();
  });

  it('onChange receives xxxxx when untouched', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Harness initial={MASK} spy={spy} />);
    // Untouched: nothing is sent but the mask, so the server keeps the secret.
    expect(spy).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    expect(spy.mock.calls.at(-1)).toEqual([MASK]);
  });

  it('with no secret set it is a plain password field with no Replace', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Harness initial="" spy={spy} />);
    const input = screen.getByLabelText('SRT passphrase') as HTMLInputElement;
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Keep' })).toBeNull();
    await user.type(input, 'x1');
    expect(spy).toHaveBeenLastCalledWith('x1');
  });
});
