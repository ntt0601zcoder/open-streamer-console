import { memo } from 'react';
import type { DvrInfo } from '../../api/queries';
import { Button } from '../../ui/Button';
import { formatDateTime, formatDuration } from '../../ui/format';

export type DvrRangeDoc = DvrInfo['ranges'][number];

/**
 * The timeline's table equivalent (R-CN16): one row per recorded range,
 * newest first, with the hole before it and a "Play from start" button.
 * The server returns at most 1000 ranges, so the table never grows past
 * that.
 */
export const RangeTable = memo(function RangeTable({
  ranges,
  canPlay,
  onPlay,
}: {
  /** Ascending, as the server sends them. */
  ranges: readonly DvrRangeDoc[];
  canPlay: boolean;
  onPlay(r: DvrRangeDoc): void;
}) {
  const rows = ranges.map((r, i) => {
    const prev = i > 0 ? ranges[i - 1] : undefined;
    const gap = prev === undefined ? null : (Date.parse(r.from) - Date.parse(prev.to)) / 1000;
    return { r, gap };
  });
  rows.reverse();
  return (
    <div className="table-wrap">
      <table className="table dvr-ranges">
        <caption className="table-caption">Recorded ranges, newest first</caption>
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
    </div>
  );
});
