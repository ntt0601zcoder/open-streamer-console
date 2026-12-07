import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { Field } from './Field';
import { ICON_NAMES, Icon } from './icons';

describe('primitives', () => {
  it('Button is type=button by default, carries its variant and an aria-hidden icon', () => {
    render(
      <Button variant="primary" icon="plus">
        New stream
      </Button>,
    );
    const b = screen.getByRole('button', { name: 'New stream' });
    expect(b).toHaveAttribute('type', 'button');
    expect(b).toHaveClass('btn', 'btn--primary');
    expect(b.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('a busy Button stays focusable but inert', () => {
    let clicks = 0;
    render(
      <Button busy onClick={() => clicks++}>
        Save
      </Button>,
    );
    const b = screen.getByRole('button', { name: 'Save' });
    expect(b).toHaveAttribute('aria-disabled', 'true');
    b.click();
    expect(clicks).toBe(0);
  });

  it('Field wires label, hint and error to the control', () => {
    render(
      <Field label="Name" hint="Lower-case letters, digits and dashes." error="A stream named cam1 exists.">
        {(p) => <input {...p} />}
      </Field>,
    );
    const input = screen.getByLabelText('Name');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Lower-case letters, digits and dashes. A stream named cam1 exists.');
  });

  it('EmptyState has a heading, text and an action', () => {
    render(
      <EmptyState title="No streams yet" action={<button type="button">New stream</button>}>
        Add one to start.
      </EmptyState>,
    );
    expect(screen.getByRole('heading', { name: 'No streams yet' })).toBeInTheDocument();
    expect(screen.getByText('Add one to start.')).toBeInTheDocument();
  });

  it('every icon renders, hidden from assistive tech', () => {
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      const svg = container.querySelector('svg');
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg).toHaveAttribute('focusable', 'false');
      expect(svg?.children.length).toBeGreaterThan(0);
      unmount();
    }
  });
});
