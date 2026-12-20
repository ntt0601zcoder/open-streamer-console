/** Placeholder widths, in turn per column, so the rows read as rows of a table, not a block. */
const WIDTHS = ['col-8', 'col-6', 'col-7', 'col-9', 'col-5', 'col-6', 'col-4'];

/**
 * While a table's first read runs: its column heads over five placeholder
 * rows (Tabler's .placeholder, glowing), in a flush card's table markup.
 * The table is hidden from screen readers, which hear only label (such as
 * "Reading the assets…") inside the busy region.
 */
export function TableGhost({ heads, label, rows = 5 }: { heads: readonly string[]; label: string; rows?: number }) {
  return (
    <div className="table-responsive table-wrap" aria-busy="true">
      <p className="visually-hidden">{label}</p>
      <table className="table table-vcenter card-table" aria-hidden="true">
        <thead>
          <tr>
            {heads.map((h, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed heads, and an empty one may repeat.
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="placeholder-glow">
          {Array.from({ length: rows }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder rows that never reorder.
            <tr key={i} className="table-ghost">
              {heads.map((_, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder cells.
                <td key={j}>
                  <span className={`placeholder ${WIDTHS[(i + j) % WIDTHS.length]}`} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
