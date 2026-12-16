import { useMemo } from 'react';
import { Link } from 'wouter';
import { useMetricsText, useStatuses, useStreams } from '../api/queries';
import { type DvrRow, dvrRows } from '../features/dvr/dvrStreams';
import { parseMetrics } from '../features/metrics/parse';
import { Card } from '../ui/Card';
import { type Column, DataTable } from '../ui/DataTable';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { formatCount } from '../ui/format';
import { PageHeader } from '../ui/PageHeader';
import { StatusLamp } from '../ui/StatusLamp';
import { TableGhost } from '../ui/TableGhost';

const HEADS = ['Name', 'State', 'DVR', 'Recording'];

/** Whether the open recording gets media: a shape, a colour and a word (R-CN15); "—" when /metrics does not say. */
function RecordingCell({ recording }: { recording: boolean | null }) {
  if (recording === null) return <span className="text-secondary">—</span>;
  return (
    <span className="lamp badge" data-tone={recording ? 'program' : 'off'}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        {recording ? (
          <circle cx="6" cy="6" r="5" fill="currentColor" />
        ) : (
          <rect x="1.5" y="1.5" width="9" height="9" rx="1" fill="currentColor" />
        )}
      </svg>
      <span className="lamp-word">{recording ? 'Recording' : 'Idle'}</span>
    </span>
  );
}

const COLUMNS: Column<DvrRow>[] = [
  {
    key: 'name',
    header: 'Name',
    cell: (r) => (
      <Link href={`/dvr/${encodeURIComponent(r.name)}`} className="mono">
        {r.name}
      </Link>
    ),
  },
  { key: 'state', header: 'State', cell: (r) => <StatusLamp state={r.state} /> },
  {
    key: 'dvr',
    header: 'DVR',
    cell: (r) =>
      r.dvr === 'own' ? (
        'Own setting'
      ) : (
        <>
          From template <span className="mono">{r.template}</span>
        </>
      ),
  },
  { key: 'recording', header: 'Recording', cell: (r) => <RecordingCell recording={r.recording} /> },
];

/**
 * The DVR list (Library › DVR, #/dvr): the streams that record, each
 * linking to its DVR page. /streams and /status stay live; /metrics, the
 * only place a template's DVR shows (its open recordings), is read once.
 * Without /metrics only the streams with their own DVR setting are listed,
 * and the note says why.
 */
export function DvrIndex() {
  const streams = useStreams({ live: true });
  const statuses = useStatuses({ live: true });
  const metrics = useMetricsText({ refetchInterval: false });
  const families = useMemo(
    () => (typeof metrics.data === 'string' ? parseMetrics(metrics.data) : null),
    [metrics.data],
  );
  const rows = useMemo(
    () =>
      streams.data === undefined || statuses.data === undefined
        ? undefined
        : dvrRows(streams.data, statuses.data.streams, families),
    [streams.data, statuses.data, families],
  );
  const error = streams.error ?? statuses.error;
  // The rows wait for /metrics to answer, so an inherited row never pops in after the list shows.
  const ready = rows !== undefined && !metrics.isPending;
  const note =
    metrics.error !== null
      ? "Only streams with their own DVR setting are listed: the server's metrics couldn't be read."
      : 'Streams that inherit DVR from a template show here while their recording is open.';

  return (
    <section className="os-page os-page--list">
      <PageHeader pretitle="Library" title="DVR" />
      {error !== null && (
        <ErrorBanner
          error={error}
          onRetry={() => {
            void streams.refetch();
            void statuses.refetch();
          }}
        />
      )}
      {ready && rows.length === 0 ? (
        <div className="card">
          <EmptyState icon="dvr" title="No stream records.">
            Set dvr.retention_hours on a stream or its template.
          </EmptyState>
          {metrics.error !== null && (
            <div className="card-footer">
              <p className="text-secondary m-0">{note}</p>
            </div>
          )}
        </div>
      ) : (
        (ready || error === null) && (
          <Card
            title="Streams that record"
            subtitle={ready ? `${formatCount(rows.length)} ${rows.length === 1 ? 'stream' : 'streams'}` : undefined}
            className="dvr-index"
            flush
            footer={ready ? <p className="text-secondary m-0">{note}</p> : undefined}
          >
            {ready ? (
              <DataTable
                rows={rows}
                columns={COLUMNS}
                rowKey={(r) => r.name}
                caption="Streams that record"
                empty="No stream records."
              />
            ) : (
              <TableGhost heads={HEADS} label="Reading the streams…" />
            )}
          </Card>
        )
      )}
    </section>
  );
}
