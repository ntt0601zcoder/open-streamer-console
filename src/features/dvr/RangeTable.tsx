import { memo } from 'react';
import type { DvrInfo } from '../../api/queries';
import { Button } from '../../ui/Button';
import { formatDateTime, formatDuration } from '../../ui/format';
import { TableScroll } from '../../ui/TableScroll';

export type DvrRangeDoc = DvrInfo['ranges'][number];
export type DvrGapDoc = DvrInfo['gaps'][number];

/**
 * The timeline's table equivalent (R-CN16): one row per recorded range,
 * newest first, with the server's hole before it (the gap whose end is
 * the range's start) and a "Play from start" button.
 * The server returns at most 1000 ranges, so the table never grows past
 * that. It is a card-table: the DVR page puts it in a flush card titled
 * "Recorded ranges", so its caption is for screen readers.
 */
export const RangeTable = memo(function RangeTable({
  ranges,
  gaps,
  canPlay,
  onPlay,
}: {
  /** Ascending, as the server sends them. */
  ranges: readonly DvrRangeDoc[];
  /** The server's gaps between consecutive ranges. */
  gaps: readonly DvrGapDoc[];
  canPlay: boolean;
  onPlay(r: DvrRangeDoc): void;
}) {
  const before = new Map(gaps.map((g) => [g.end, (Date.parse(g.end) - Date.parse(g.start)) / 1000]));
  const rows = ranges.map((r) => ({ r, gap: before.get(r.from) ?? null }));
  rows.reverse();
  return (
    <TableScroll label="Recorded ranges, newest first">
      <table className="table table-vcenter card-table table-sm dvr-ranges">
        <caption className="visually-hidden">Recorded ranges, newest first</caption>
        <thead>
          <tr>
            <th scope="col">From</th>
            <th scope="col">To</th>
            <th scope="col" className="num">
              Length
            </th>
            <th scope="col" className="num dvr-gap-col">
              Gap before it
            </th>
            {canPlay && (
              <th scope="col">
                <span className="visually-hidden">Play</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={canPlay ? 5 : 4} className="table-empty">
                Nothing is recorded in this span.
              </td>
            </tr>
          ) : (
            rows.map(({ r, gap }) => (
              <tr key={r.from}>
                <td>
                  <time dateTime={r.from}>{formatDateTime(r.from)}</time>
                </td>
                <td>
                  <time dateTime={r.to}>{formatDateTime(r.to)}</time>
                </td>
                <td className="num">{formatDuration((Date.parse(r.to) - Date.parse(r.from)) / 1000)}</td>
                <td className="num dvr-gap-col">{gap === null ? '' : formatDuration(gap)}</td>
                {canPlay && (
                  <td className="dvr-play-col">
                    <Button
                      variant="quiet"
                      className="btn--compact"
                      aria-label={`Play from start of the range at ${formatDateTime(r.from)}`}
                      onClick={() => onPlay(r)}
                    >
                      Play from start
                    </Button>
                  </td>
                )}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </TableScroll>
  );
});
