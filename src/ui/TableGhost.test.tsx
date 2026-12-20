import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TableGhost } from './TableGhost';

describe('TableGhost', () => {
  it('the heads over five placeholder rows, hidden from screen readers; only the label is read, in a busy region', () => {
    render(<TableGhost heads={['Name', 'Size']} label="Reading the assets…" />);
    const label = screen.getByText('Reading the assets…');
    expect(label).toHaveClass('visually-hidden');
    expect(label.closest('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    const table = document.querySelector('table') as HTMLTableElement;
    expect(table).toHaveAttribute('aria-hidden', 'true');
    expect([...table.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['Name', 'Size']);
    const rows = table.querySelectorAll('tbody tr.table-ghost');
    expect(rows).toHaveLength(5);
    for (const r of rows) expect(r.querySelectorAll('td .placeholder')).toHaveLength(2);
    expect(table.querySelector('tbody')).toHaveClass('placeholder-glow');
  });
});
