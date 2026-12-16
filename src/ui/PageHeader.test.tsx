import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageHeader } from './PageHeader';

describe('PageHeader', () => {
  it('renders the pretitle, an h1 title and the actions', () => {
    const { container } = render(
      <PageHeader
        pretitle="Overview"
        title="Streams"
        actions={
          <button type="button" className="btn">
            New stream
          </button>
        }
      >
        <p>12 streams</p>
      </PageHeader>,
    );
    const header = container.querySelector('.page-header.d-print-none');
    expect(header).not.toBeNull();
    expect(container.querySelector('.page-pretitle')).toHaveTextContent('Overview');
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1).toHaveTextContent('Streams');
    expect(h1).toHaveClass('page-title');
    // The pretitle comes first, then the title, then the children, in one column.
    const col = h1.parentElement;
    expect(col).toHaveClass('col');
    expect(col?.firstElementChild).toHaveClass('page-pretitle');
    expect(col?.lastElementChild).toHaveTextContent('12 streams');
    const action = screen.getByRole('button', { name: 'New stream' });
    // Below 576 px the actions take their own row under the title; from sm up they sit at its end.
    expect(action.closest('.col-12.col-sm-auto.ms-sm-auto > .btn-list')).not.toBeNull();
  });

  it('with no pretitle or actions writes neither', () => {
    const { container } = render(<PageHeader title="Tokens" titleClassName="tok-title" />);
    expect(container.querySelector('.page-pretitle')).toBeNull();
    expect(container.querySelector('.btn-list')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Tokens' })).toHaveClass('page-title', 'tok-title');
  });
});
