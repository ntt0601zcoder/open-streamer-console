import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Card } from './Card';

describe('Card', () => {
  it('a titled card is a region named by its title', () => {
    const { container } = render(
      <Card title="Outputs" subtitle="What the stream serves" actions={<button type="button">Edit</button>}>
        <p>HLS, DASH</p>
      </Card>,
    );
    const region = screen.getByRole('region', { name: 'Outputs' });
    expect(region.tagName).toBe('SECTION');
    expect(region).toHaveClass('card');
    const h2 = screen.getByRole('heading', { level: 2, name: 'Outputs' });
    expect(h2).toHaveClass('card-title');
    expect(h2.closest('.card-header')).not.toBeNull();
    expect(container.querySelector('.card-header .card-subtitle')).toHaveTextContent('What the stream serves');
    expect(screen.getByRole('button', { name: 'Edit' }).closest('.card-header .card-actions')).not.toBeNull();
    expect(screen.getByText('HLS, DASH').closest('.card-body')).not.toBeNull();
  });

  it('flush puts children outside .card-body', () => {
    const { container } = render(
      <Card title="Ranges" flush id="ranges" className="dvr-card">
        <table className="table card-table">
          <tbody>
            <tr>
              <td>row</td>
            </tr>
          </tbody>
        </table>
      </Card>,
    );
    expect(container.querySelector('.card-body')).toBeNull();
    const card = container.querySelector('section.card');
    expect(card).toHaveAttribute('id', 'ranges');
    expect(card).toHaveClass('dvr-card');
    expect(card?.querySelector(':scope > table.card-table')).not.toBeNull();
  });

  it('a footer goes in .card-footer, after the body', () => {
    const { container } = render(
      <Card title="Config" footer={<span>No unsaved changes</span>}>
        <p>Text</p>
      </Card>,
    );
    const footer = container.querySelector('.card > .card-footer');
    expect(footer).toHaveTextContent('No unsaved changes');
    expect(footer?.previousElementSibling).toHaveClass('card-body');
  });

  it('level 3 makes an h3', () => {
    render(
      <Card title="Ingest" level={3}>
        x
      </Card>,
    );
    expect(screen.getByRole('heading', { level: 3, name: 'Ingest' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });

  it('a subtitle alone still gets a header', () => {
    const { container } = render(<Card subtitle="Last 24 h">body</Card>);
    expect(container.querySelector('.card-header .card-subtitle')).toHaveTextContent('Last 24 h');
    expect(container.querySelector('.card-title')).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('an untitled card has no header and is no region', () => {
    const { container } = render(<Card>plain</Card>);
    expect(container.querySelector('.card-header')).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.getByText('plain')).toHaveClass('card-body');
  });

  it('focusableTitle makes the heading focusable; titleRef reaches it', () => {
    const ref = createRef<HTMLHeadingElement>();
    render(
      <Card title="Inputs" titleRef={ref} focusableTitle>
        body
      </Card>,
    );
    const h = screen.getByRole('heading', { name: 'Inputs' });
    expect(h).toHaveAttribute('tabindex', '-1');
    expect(ref.current).toBe(h);
    ref.current?.focus();
    expect(h).toHaveFocus();
  });
});
