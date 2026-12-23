import { type ReactNode, useMemo, useState } from 'react';
import { Icon } from './icons';
import { TableScroll } from './TableScroll';

export interface Column<T> {
  key: string;
  header: string;
  cell(r: T): ReactNode;
  /** Present: the header is a sort button; ascending order. */
  sort?(a: T, b: T): number;
  /** Right-aligned, for numbers. */
  numeric?: boolean;
  /** Class of the column's header and cells, such as one a narrow screen hides. */
  className?: string;
}

/** The class of a column's header and cells, or undefined for none. */
const classOf = (c: { numeric?: boolean; className?: string }) =>
  [c.numeric === true ? 'num' : '', c.className ?? ''].filter((x) => x !== '').join(' ') || undefined;

export type SortDir = 'ascending' | 'descending';

/**
 * A full-width table in Tabler's markup, its header sticky while it fits
 * its card (TableScroll; R-CN15):
 * a card-table, so it runs to the edges of the card that holds it. Sortable headers are
 * buttons, and the sorted one carries aria-sort. With no rows it shows
 * empty in place of the body. The caption names the table; it is visually
 * hidden unless showCaption is set, because a page heading usually says
 * the same. before is a row of the caller's above all the others.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  empty,
  caption,
  showCaption = false,
  initialSort,
  dense = false,
  before,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey(r: T): string;
  empty: ReactNode;
  caption: string;
  showCaption?: boolean;
  initialSort?: { key: string; dir: SortDir };
  /** Tabler's compact rows (table-sm). */
  dense?: boolean;
  /** A row (a <tr>) before the rows and before the empty message, such as a folder's parent. */
  before?: ReactNode;
}) {
  const [sort, setSort] = useState(initialSort);
  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort?.key);
    if (col?.sort === undefined || sort === undefined) return rows;
    const by = col.sort;
    const sign = sort.dir === 'ascending' ? 1 : -1;
    return [...rows].sort((a, b) => sign * by(a, b));
  }, [rows, columns, sort]);

  const toggle = (key: string) =>
    setSort((s) => ({ key, dir: s?.key === key && s.dir === 'ascending' ? 'descending' : 'ascending' }));

  return (
    <TableScroll label={caption}>
      <table className={dense ? 'table table-vcenter card-table table-sm' : 'table table-vcenter card-table'}>
        <caption className={showCaption ? 'table-caption' : 'visually-hidden'}>{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => {
              const dir = sort?.key === c.key ? sort.dir : undefined;
              return (
                <th key={c.key} scope="col" aria-sort={dir} className={classOf(c)}>
                  {c.sort === undefined ? (
                    c.header
                  ) : (
                    <button type="button" className="sort" onClick={() => toggle(c.key)}>
                      {c.header}
                      <Icon
                        name={dir === 'ascending' ? 'sort-up' : dir === 'descending' ? 'sort-down' : 'sort-both'}
                        size={14}
                      />
                    </button>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {before}
          {sorted.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="table-empty">
                {empty}
              </td>
            </tr>
          ) : (
            sorted.map((r) => (
              <tr key={rowKey(r)}>
                {columns.map((c) => (
                  <td key={c.key} className={classOf(c)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </TableScroll>
  );
}
