import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { MASK } from '../lib/redact';
import { SecretField } from './SecretField';

function Harness({
  initial,
  spy,
  stored = initial === MASK,
}: {
  initial: string;
  spy: (v: string) => void;
  stored?: boolean;
}) {
  const [v, setV] = useState(initial);
  return (
    <SecretField
      label="SRT passphrase"
      value={v}
      stored={stored}
      onChange={(n) => {
        spy(n);
        setV(n);
      }}
    />
  );
}

const field = () => screen.getByLabelText('SRT passphrase') as HTMLInputElement;

describe('SecretField', () => {
  it('shows xxxxx', () => {
    render(<Harness initial={MASK} spy={() => {}} />);
    expect(field().value).toBe('xxxxx');
    expect(field()).toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Keep' })).toBeNull();
  });

  it('Replace empties and focuses', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Harness initial={MASK} spy={spy} />);
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    expect(field().value).toBe('');
    expect(field()).not.toHaveAttribute('readonly');
    expect(field()).toHaveAttribute('type', 'password');
    expect(field()).toHaveFocus();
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
    expect(field().value).toBe('xxxxx');
    expect(field()).toHaveAttribute('readonly');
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
    expect(field()).toHaveAttribute('type', 'password');
    expect(field()).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Keep' })).toBeNull();
    await user.type(field(), 'x1');
    expect(spy).toHaveBeenLastCalledWith('x1');
  });

  it("display follows value: changed from outside to '', it is an empty password field; to xxxxx, the mask with Replace", () => {
    const onChange = vi.fn();
    const { rerender } = render(<SecretField label="SRT passphrase" value={MASK} stored onChange={onChange} />);
    const el = field();
    expect(el).toHaveAttribute('readonly');
    rerender(<SecretField label="SRT passphrase" value="" stored onChange={onChange} />);
    // The same input, not a remount.
    expect(field()).toBe(el);
    expect(field()).toHaveAttribute('type', 'password');
    expect(field().value).toBe('');
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    rerender(<SecretField label="SRT passphrase" value={MASK} stored onChange={onChange} />);
    expect(field()).toHaveAttribute('readonly');
    expect(field().value).toBe('xxxxx');
    expect(screen.getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Keep shows only when stored and the value is not the mask', () => {
    const f = () => {};
    const { rerender } = render(<SecretField label="SRT passphrase" value="abc" stored onChange={f} />);
    expect(screen.getByRole('button', { name: 'Keep' })).toBeInTheDocument();
    rerender(<SecretField label="SRT passphrase" value="abc" stored={false} onChange={f} />);
    expect(screen.queryByRole('button', { name: 'Keep' })).toBeNull();
    rerender(<SecretField label="SRT passphrase" value={MASK} stored onChange={f} />);
    expect(screen.queryByRole('button', { name: 'Keep' })).toBeNull();
  });

  it('a mask with stored false shows xxxxx with Replace and no Keep', () => {
    render(<SecretField label="SRT passphrase" value={MASK} stored={false} onChange={() => {}} />);
    expect(field().value).toBe('xxxxx');
    expect(field()).toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Keep' })).toBeNull();
  });

  it('Replace focuses the input; Keep focuses Replace', async () => {
    const user = userEvent.setup();
    render(<Harness initial={MASK} spy={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    expect(field()).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.getByRole('button', { name: 'Replace' })).toHaveFocus();
  });

  it('typing xxxxxAb key by key keeps a password field holding it', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Harness initial="" spy={spy} stored />);
    await user.click(field());
    await user.keyboard('xxxxx');
    // Exactly the mask, while it is being typed: still a password field, with the hint.
    expect(field()).toHaveAttribute('type', 'password');
    expect(field()).not.toHaveAttribute('readonly');
    expect(screen.getByText('xxxxx alone keeps the stored value.')).toBeInTheDocument();
    await user.keyboard('Ab');
    expect(field()).toHaveAttribute('type', 'password');
    expect(field().value).toBe('xxxxxAb');
    expect(spy).toHaveBeenLastCalledWith('xxxxxAb');
  });

  it('after a Replace whose onChange the parent ignores, a later change from outside does not move focus', async () => {
    const user = userEvent.setup();
    const ignore = vi.fn();
    const { rerender } = render(
      <>
        <button type="button">elsewhere</button>
        <SecretField label="SRT passphrase" value={MASK} stored onChange={ignore} />
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    expect(ignore).toHaveBeenCalledWith('');
    // The parent kept the mask: nothing moved.
    expect(field()).toHaveAttribute('readonly');
    await user.click(screen.getByRole('button', { name: 'elsewhere' }));
    act(() =>
      rerender(
        <>
          <button type="button">elsewhere</button>
          <SecretField label="SRT passphrase" value="" stored onChange={ignore} />
        </>,
      ),
    );
    expect(field()).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'elsewhere' })).toHaveFocus();
  });

  it('an error sets aria-invalid and describes the input', () => {
    render(
      <SecretField
        label="SRT passphrase"
        value="short"
        stored={false}
        hint="Asked of SRT players."
        error="10 to 79 of A–Z, a–z, 0–9, . _ ~ -."
        onChange={() => {}}
      />,
    );
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(field()).toHaveAccessibleDescription('Asked of SRT players. 10 to 79 of A–Z, a–z, 0–9, . _ ~ -.');
  });

  it('inputRef reaches the input', () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <SecretField
        label="SRT passphrase"
        value={MASK}
        stored
        inputRef={ref}
        ekey="outputs.srt_passphrase"
        onChange={() => {}}
      />,
    );
    expect(ref.current).toBe(field());
    expect(field()).toHaveAttribute('data-ekey', 'outputs.srt_passphrase');
    expect(field()).not.toHaveAttribute('aria-invalid');
  });
});
