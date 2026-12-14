import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Menu } from './Menu';

function Harness({ align }: { align?: 'start' | 'end' }) {
  return (
    <>
      <p>Outside</p>
      <Menu label="Live" {...(align === undefined ? {} : { align })}>
        {(close) => (
          <>
            <button type="button" className="dropdown-item">
              First
            </button>
            <button type="button" className="dropdown-item" onClick={() => close(true)}>
              Last
            </button>
          </>
        )}
      </Menu>
      <button type="button">After</button>
    </>
  );
}

const toggle = () => screen.getByRole('button', { name: 'Live' });

describe('Menu', () => {
  it('a click opens the panel and sets aria-expanded', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(toggle()).toHaveClass('dropdown-toggle');
    expect(toggle().closest('.dropdown')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'First' })).toBeNull();
    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    const panel = document.getElementById(toggle().getAttribute('aria-controls') ?? '');
    expect(panel).toHaveClass('dropdown-menu', 'show');
    expect(panel).toContainElement(screen.getByRole('button', { name: 'First' }));
    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('the open panel carries data-bs-popper="static", and dropdown-menu-end with align end', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Harness />);
    await user.click(toggle());
    let panel = document.querySelector('.dropdown-menu');
    expect(panel).toHaveAttribute('data-bs-popper', 'static');
    expect(panel).not.toHaveClass('dropdown-menu-end');
    unmount();
    render(<Harness align="end" />);
    await user.click(toggle());
    panel = document.querySelector('.dropdown-menu');
    expect(panel).toHaveAttribute('data-bs-popper', 'static');
    expect(panel).toHaveClass('dropdown-menu-end');
  });

  it('Esc closes it and focuses the toggle', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(toggle());
    await user.tab();
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(toggle()).toHaveFocus();
  });

  it('a pointerdown outside closes it', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(toggle());
    await user.click(screen.getByText('Outside'));
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('tabbing past the last item closes it', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(toggle());
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('close(true) from an item focuses the toggle', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(toggle());
    await user.click(screen.getByRole('button', { name: 'Last' }));
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(toggle()).toHaveFocus();
  });

  it('names the toggle with ariaLabel and marks it current', () => {
    render(
      <Menu label="alice" ariaLabel="User menu: alice, editor" current toggleClassName="nav-link">
        {() => null}
      </Menu>,
    );
    const t = screen.getByRole('button', { name: 'User menu: alice, editor' });
    expect(t).toHaveAttribute('aria-current', 'true');
    expect(t).toHaveClass('dropdown-toggle', 'nav-link');
  });
});
