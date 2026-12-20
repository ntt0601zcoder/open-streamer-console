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
    expect(b).toHaveClass('btn', 'btn-primary', 'btn--primary');
    expect(b.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('quiet is btn-ghost-secondary; danger is btn-danger; size sm is btn-sm', () => {
    render(
      <>
        <Button variant="quiet">Cancel</Button>
        <Button variant="danger" size="sm">
          Delete
        </Button>
        <Button>Refresh</Button>
        <Button iconOnly icon="close" aria-label="Close" />
      </>,
    );
    const quiet = screen.getByRole('button', { name: 'Cancel' });
    expect(quiet).toHaveClass('btn', 'btn-ghost-secondary', 'btn--quiet');
    expect(quiet).not.toHaveClass('btn-sm');
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('btn', 'btn-danger', 'btn--danger', 'btn-sm');
    const secondary = screen.getByRole('button', { name: 'Refresh' });
    expect(secondary).toHaveClass('btn', 'btn--secondary');
    expect(secondary.className).not.toMatch(/btn-(primary|danger|ghost)/);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveClass('btn', 'btn-icon');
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

  it('EmptyState writes .empty-subtitle', () => {
    const { container } = render(
      <EmptyState title="No sessions match" icon="sessions" action={<button type="button">Clear filters</button>}>
        Try another filter.
      </EmptyState>,
    );
    const empty = container.querySelector('.empty');
    expect(empty?.querySelector('.empty-icon svg')).toHaveAttribute('aria-hidden', 'true');
    expect(empty?.querySelector('h2.empty-title')).toHaveTextContent('No sessions match');
    expect(empty?.querySelector('p.empty-subtitle')).toHaveTextContent('Try another filter.');
    expect(empty?.querySelector('.empty-text')).toBeNull();
    expect(empty?.querySelector('.empty-action')).toHaveTextContent('Clear filters');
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
