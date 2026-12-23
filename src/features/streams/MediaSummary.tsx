import type { JSX } from 'react';
import type { Status } from '../../api/queries';
import { Icon } from '../../ui/icons';
import { formatKbps, ingestKbps, qualityOf, renditionLine, trackLine } from './stats';

/**
 * v1's media summary (inventory 2.5.f, 2.5.g): the source's tracks as the
 * stream receives them, beside what it serves, one line per track or rung,
 * and, with a ladder, the active input's rate against the sum of the rungs'.
 * The quality badge names the tallest source video. Rendered only for a
 * status with input_stats (hasStats): a v2.0.0 status keeps the chips.
 * While the generation is measuring (its first 10 s) the in-and-out line
 * waits until both sides have a rate, as the Ingest figure says Measuring….
 */
export function MediaSummary({ status, measuring }: { status: Status; measuring: boolean }): JSX.Element {
  const quality = qualityOf(status.tracks);
  const ladder = status.renditions ?? [];
  const inKbps = ingestKbps(status);
  const outKbps = ladder.reduce((sum, r) => sum + r.bitrate_kbps, 0);
  const flow = ladder.length > 0 && inKbps !== null && (!measuring || (inKbps > 0 && outKbps > 0));
  return (
    <div className="media-summary">
      <section>
        <div className="media-head">
          <h3 className="datagrid-title">Input media</h3>
          {quality !== null && (
            <span className="badge os-chip" title={quality.title}>
              {quality.label}
            </span>
          )}
        </div>
        {status.tracks.length === 0 ? (
          <p className="text-secondary">No tracks yet</p>
        ) : (
          <ul className="media-lines">
            {status.tracks.map((t) => (
              <li key={t.track}>
                <Icon name={t.kind === 'video' ? 'video' : 'volume'} />
                <span>{trackLine(t)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <div className="media-head">
          <h3 className="datagrid-title">Output media</h3>
        </div>
        {ladder.length === 0 ? (
          <p className="text-secondary">The source, as it comes.</p>
        ) : (
          <ul className="media-lines">
            {ladder.map((r) => (
              <li key={r.name}>
                <Icon name="video" />
                <span>{renditionLine(r)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {flow && <p className="media-flow">{`${formatKbps(inKbps)} in → ${formatKbps(outKbps)} out`}</p>}
    </div>
  );
}
