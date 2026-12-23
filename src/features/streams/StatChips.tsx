import type { JSX, ReactNode } from 'react';
import type { Status } from '../../api/queries';
import { formatCount } from '../../ui/format';
import { formatKbps, hasStats, ingestKbps, ladderOf, qualityOf } from './stats';

/**
 * A stream's live statistics as v1's list showed them (contract A), for the
 * Streams list and grid: the active input's rate, the source's quality and
 * the ladder. Each one reads the fields themselves, so a v2.0.0 status
 * (no input_stats) shows none of them (the older-server rule).
 */

const NO_MEDIA = 'No media from the active input';

/**
 * The active input's rate: "4.5 Mbit/s"; Measuring… while nothing has
 * arrived and the row is measuring (its generation's first 10 s, by the
 * read's time); an amber dash for a running stream at 0 after that. Null
 * without stats, with no active input, or for a stream not running or
 * starting.
 */
export function IngestRate({
  status,
  measuring,
}: {
  status: Status | undefined;
  measuring: boolean;
}): JSX.Element | null {
  if (!hasStats(status) || (status.state !== 'running' && status.state !== 'starting')) return null;
  const kbps = ingestKbps(status);
  if (kbps === null) return null;
  if (kbps > 0)
    return (
      <span className="input-rate" title="Ingest rate of the active input">
        <span className="visually-hidden">Ingest </span>
        {formatKbps(kbps)}
      </span>
    );
  if (measuring) return <span className="input-rate text-secondary">Measuring…</span>;
  if (status.state !== 'running') return null;
  return (
    <span className="input-rate input-rate--none" title={NO_MEDIA}>
      <span aria-hidden="true">—</span>
      <span className="visually-hidden">{NO_MEDIA}</span>
    </span>
  );
}

/** A chip with more to say: title for the pointer, and the same words hidden after its text for a screen reader. */
export function TitledChip({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <span className="badge os-chip" title={title}>
      {children}
      <span className="visually-hidden"> ({title})</span>
    </span>
  );
}

/** The source's quality word (4K, FHD, HD or SD) as a chip, its size in the title; null without a measured video. */
export function QualityChip({ status }: { status: Status | undefined }): JSX.Element | null {
  if (!hasStats(status)) return null;
  const q = qualityOf(status.tracks);
  if (q === null) return null;
  return <TitledChip title={q.title}>{q.label}</TitledChip>;
}

/** The ladder as a chip, "3 renditions", the labels in the title; null without a running ladder. */
export function LadderChip({ status }: { status: Status | undefined }): JSX.Element | null {
  const rungs = ladderOf(status);
  if (rungs.length === 0) return null;
  return (
    <TitledChip title={rungs.map((r) => r.label).join(', ')}>
      {`${formatCount(rungs.length)} ${rungs.length === 1 ? 'rendition' : 'renditions'}`}
    </TitledChip>
  );
}
