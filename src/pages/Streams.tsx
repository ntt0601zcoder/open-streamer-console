import { useMemo } from 'react';
import { Link } from 'wouter';
import { useStatuses, useStreams } from '../api/queries';
import { useCan } from '../app/useCan';
import { useInputMemos } from '../features/streams/health';
import { buildRows } from '../features/streams/rows';
import { StreamTable } from '../features/streams/StreamTable';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Icon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';

const LIVE = { live: true } as const;

/**
 * Configured and runtime streams (R-CN13): /streams for the records and
 * the runtime array, and one /status read for every state (R-CN11), both
 * read again as the live feed reports changes (every 5 s while it is down),
 * only while the tab is visible. A failed refresh keeps
 * the last rows under the error. Each read also feeds the input memory
 * behind the Exhausted label. An editor's action is New stream.
 */
export function Streams() {
  const can = useCan();
  const streams = useStreams(LIVE);
  const statuses = useStatuses(LIVE);
  const memos = useInputMemos();
  // Each read is noted in the input memory the stream page shares (health.ts), with its time,
  // so a cached read shown again on remount is older than the page's and changes nothing.
  // Noting is idempotent, so doing it while rendering is safe.
  const at = statuses.dataUpdatedAt;
  const rows = useMemo(
    () =>
      streams.data !== undefined && statuses.data !== undefined
        ? buildRows(streams.data, statuses.data.streams, (st) => memos.note(st, at))
        : undefined,
    [streams.data, statuses.data, memos, at],
  );
  const error = streams.error ?? statuses.error;
  const retry = () => {
    void streams.refetch();
    void statuses.refetch();
  };

  return (
    <section className="os-page os-page--list">
      <PageHeader
        pretitle="Overview"
        title="Streams"
        actions={
          can.write ? (
            <Link href="/new-stream" className="btn btn-primary btn--primary">
              <Icon name="plus" />
              New stream
            </Link>
          ) : undefined
        }
      />
      {error !== null && <ErrorBanner error={error} onRetry={retry} />}
      {rows !== undefined ? (
        <StreamTable rows={rows} />
      ) : (
        error === null && (
          <p className="page-note" aria-busy="true">
            Reading the streams…
          </p>
        )
      )}
    </section>
  );
}
