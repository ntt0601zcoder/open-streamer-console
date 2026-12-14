import { useMemo } from 'react';
import { useStatuses, useStreams } from '../api/queries';
import { buildRows } from '../features/streams/rows';
import { StreamTable } from '../features/streams/StreamTable';
import { ErrorBanner } from '../ui/ErrorBanner';

const LIVE = { live: true } as const;

/**
 * Configured and runtime streams (R-CN13): /streams for the records and
 * the runtime array, and one /status read for every state (R-CN11), both
 * read again as the live feed reports changes (every 5 s while it is down),
 * only while the tab is visible. A failed refresh keeps
 * the last rows under the error.
 */
export function Streams() {
  const streams = useStreams(LIVE);
  const statuses = useStatuses(LIVE);
  const rows = useMemo(
    () =>
      streams.data !== undefined && statuses.data !== undefined
        ? buildRows(streams.data, statuses.data.streams)
        : undefined,
    [streams.data, statuses.data],
  );
  const error = streams.error ?? statuses.error;
  const retry = () => {
    void streams.refetch();
    void statuses.refetch();
  };

  return (
    <section className="os-page">
      <h1>Streams</h1>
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
