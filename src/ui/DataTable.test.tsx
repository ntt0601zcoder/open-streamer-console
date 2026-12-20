import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { type Column, DataTable } from './DataTable';

type Row = { name: string; viewers: number };
const ROWS: Row[] = [
  { name: 'cam2', viewers: 5 },
  { name: 'cam1', viewers: 12 },
  { name: 'cam3', viewers: 0 },
];
const COLUMNS: Column<Row>[] = [
  { key: 'name', header: 'Name', cell: (r) => r.name, sort: (a, b) => a.name.localeCompare(b.name) },
  { key: 'viewers', header: 'Viewers', cell: (r) => r.viewers, sort: (a, b) => a.viewers - b.viewers, numeric: true },
  { key: 'note', header: 'Note', cell: () => '-' },
];

const names = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((tr) => within(tr).getAllByRole('cell')[0]?.textContent);

describe('DataTable', () => {
  it('aria-sort; empty state', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <DataTable rows={ROWS} columns={COLUMNS} rowKey={(r) => r.name} empty="No streams yet." caption="Streams" />,
    );
    expect(screen.getByRole('table', { name: 'Streams' })).toBeInTheDocument();
    const nameHeader = screen.getByRole('columnheader', { name: /Name/ });
    const viewersHeader = screen.getByRole('columnheader', { name: /Viewers/ });
    expect(nameHeader).not.toHaveAttribute('aria-sort');
    expect(names()).toEqual(['cam2', 'cam1', 'cam3']);

    await user.click(within(nameHeader).getByRole('button'));
    expect(nameHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(names()).toEqual(['cam1', 'cam2', 'cam3']);
    await user.click(within(nameHeader).getByRole('button'));
    expect(nameHeader).toHaveAttribute('aria-sort', 'descending');
    expect(names()).toEqual(['cam3', 'cam2', 'cam1']);

    await user.click(within(viewersHeader).getByRole('button'));
    expect(viewersHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(nameHeader).not.toHaveAttribute('aria-sort');
    expect(names()).toEqual(['cam3', 'cam2', 'cam1']);

    // A column with no sort has no button.
    expect(within(screen.getByRole('columnheader', { name: 'Note' })).queryByRole('button')).toBeNull();

    rerender(
      <DataTable rows={[]} columns={COLUMNS} rowKey={(r) => r.name} empty="No streams yet." caption="Streams" />,
    );
    const cell = screen.getByText('No streams yet.').closest('td');
    expect(cell).toHaveAttribute('colspan', '3');
  });

  it('initialSort sorts at once', () => {
    render(
      <DataTable
        rows={ROWS}
        columns={COLUMNS}
        rowKey={(r) => r.name}
        empty="None"
        caption="Streams"
        initialSort={{ key: 'viewers', dir: 'descending' }}
      />,
    );
    expect(screen.getByRole('columnheader', { name: /Viewers/ })).toHaveAttribute('aria-sort', 'descending');
    expect(names()).toEqual(['cam1', 'cam2', 'cam3']);
  });

  it('sort buttons are reachable by keyboard', async () => {
    const user = userEvent.setup();
    render(<DataTable rows={ROWS} columns={COLUMNS} rowKey={(r) => r.name} empty="None" caption="Streams" />);
    await user.tab();
    expect(within(screen.getByRole('columnheader', { name: /Name/ })).getByRole('button')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute('aria-sort', 'ascending');
  });

  it('dense adds table-sm; the table has table-vcenter and card-table', () => {
    const { container, rerender } = render(
      <DataTable rows={ROWS} columns={COLUMNS} rowKey={(r) => r.name} empty="None" caption="Streams" />,
    );
    const table = screen.getByRole('table', { name: 'Streams' });
    expect(table).toHaveClass('table', 'table-vcenter', 'card-table');
    expect(table).not.toHaveClass('table-sm');
    expect(table.parentElement).toHaveClass('table-responsive', 'table-wrap');
    rerender(<DataTable rows={[]} columns={COLUMNS} rowKey={(r) => r.name} empty="None" caption="Streams" dense />);
    expect(screen.getByRole('table', { name: 'Streams' })).toHaveClass('table-sm');
    expect(container.querySelector('td.table-empty')).toHaveTextContent('None');
  });

  it('before is the first row, above the rows and above the empty message', () => {
    const before = (
      <tr className="lead">
        <td colSpan={3}>Parent folder</td>
      </tr>
    );
    const { rerender } = render(
      <DataTable rows={ROWS} columns={COLUMNS} rowKey={(r) => r.name} empty="None." caption="T" before={before} />,
    );
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveClass('lead');
    expect(rows).toHaveLength(4);
    rerender(
      <DataTable rows={[]} columns={COLUMNS} rowKey={(r) => r.name} empty="None." caption="T" before={before} />,
    );
    const empty = screen.getAllByRole('row').slice(1);
    expect(empty[0]).toHaveClass('lead');
    expect(empty[1]).toHaveTextContent('None.');
  });
});
