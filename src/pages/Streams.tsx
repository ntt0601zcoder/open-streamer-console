import { type JSX, useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'wouter';
import { useMetricsText, useStatuses, useStreams } from '../api/queries';
import { useCan } from '../app/useCan';
import { recordingNow } from '../features/dvr/dvrStreams';
import { parseMetrics } from '../features/metrics/parse';
import { useInputMemos } from '../features/streams/health';
import { buildRows, needsAttention, type StreamRow } from '../features/streams/rows';
import { type StreamsView, StreamTable } from '../features/streams/StreamTable';
import { readPrefs, writePrefs } from '../lib/prefs';
import { Card } from '../ui/Card';
import { ErrorBanner } from '../ui/ErrorBanner';
import { formatCount } from '../ui/format';
import { Icon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';
import { TableGhost } from '../ui/TableGhost';

const LIVE = { live: true } as const;
/** /metrics, for the REC chips: every minute while the tab is visible (it can be large). */
const METRICS = { refetchInterval: 60_000 } as const;
const NONE: ReadonlySet<string> = new Set();
const READING = 'Reading the streams…';
const HEADS = ['', 'Name', 'State', 'Protocols', 'Viewers', 'Input', 'Health'];
const GHOST_CARDS = 6;

/**
 * Configured and runtime streams (R-CN13): /streams for the records and
 * the runtime array, and one /status read for every state (R-CN11), both
 * read again as the live feed reports changes (every 5 s while it is down),
 * only while the tab is visible. A failed refresh keeps
 * the last rows under the error. Each read also feeds the input memory
 * behind the Exhausted label. /metrics, read each minute, gives the REC
 * chips. The header counts the running streams, those that need
 * attention, and all. The list or the grid of cards (?view=list|grid, else
 * the last one chosen in this browser, else the list); placeholder rows or
 * cards until the first reads answer. An editor's action is New stream.
 */
export function Streams() {
  const can = useCan();
  const streams = useStreams(LIVE);
  const statuses = useStatuses(LIVE);
  const metrics = useMetricsText(METRICS);
  const memos = useInputMemos();
  const [params, setParams] = useSearchParams();
  const asked = params.get('view');
  const view: StreamsView = asked === 'list' || asked === 'grid' ? asked : (readPrefs().streamsView ?? 'list');
  const onView = useCallback(
    (v: StreamsView) => {
      writePrefs({ ...readPrefs(), streamsView: v });
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          n.set('view', v);
          return n;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  const recording = useMemo(
    () => (typeof metrics.data === 'string' ? recordingNow(parseMetrics(metrics.data)) : NONE),
    [metrics.data],
  );
  // Each read is noted in the input memory the stream page shares (health.ts), with its time,
  // so a cached read shown again on remount is older than the page's and changes nothing.
  // Noting is idempotent, so doing it while rendering is safe.
  const at = statuses.dataUpdatedAt;
  const rows = useMemo(
    () =>
      streams.data !== undefined && statuses.data !== undefined
        ? buildRows(streams.data, statuses.data.streams, (st) => memos.note(st, at), recording)
        : undefined,
    [streams.data, statuses.data, memos, at, recording],
  );
  const error = streams.error ?? statuses.error;
  const retry = () => {
    void streams.refetch();
    void statuses.refetch();
  };

  return (
    <section className="os-page">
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
      >
        {rows !== undefined && <Counts rows={rows} />}
      </PageHeader>
      {error !== null && <ErrorBanner error={error} onRetry={retry} />}
      {rows !== undefined ? (
        <StreamTable rows={rows} view={view} onView={onView} />
      ) : (
        error === null && <Ghost view={view} />
      )}
    </section>
  );
}

/** The header's counts: running, needing attention (Exhausted, Degraded, backoff, no input), and all. */
function Counts({ rows }: { rows: StreamRow[] }): JSX.Element {
  let running = 0;
  let attention = 0;
  for (const r of rows) {
    if (r.state === 'running') running++;
    if (needsAttention(r)) attention++;
  }
  return (
    <ul className="page-counts" aria-label="Stream counts">
      <li>
        <strong>{formatCount(running)}</strong> running
      </li>
      <li data-attention={attention > 0 ? '' : undefined}>
        {attention > 0 && <Icon name="warn" size={14} />}
        <strong>{formatCount(attention)}</strong> {attention === 1 ? 'needs' : 'need'} attention
      </li>
      <li>
        <strong>{formatCount(rows.length)}</strong> total
      </li>
    </ul>
  );
}

/** Until the first reads answer: Tabler placeholder rows in the list's card, or placeholder cards in the grid. */
function Ghost({ view }: { view: StreamsView }): JSX.Element {
  if (view === 'list')
    return (
      <Card flush className="streams">
        <TableGhost heads={HEADS} label={READING} />
      </Card>
    );
  return (
    <div aria-busy="true">
      <p className="visually-hidden">{READING}</p>
      <div className="stream-grid placeholder-glow" aria-hidden="true">
        {Array.from({ length: GHOST_CARDS }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder cards that never reorder.
          <div key={i} className="card stream-card stream-card-ghost">
            <div className="stream-card-media">
              <span className="placeholder stream-card-ghost-shot" />
            </div>
            <div className="card-body stream-card-body">
              <span className="placeholder col-7" />
              <span className="placeholder col-4" />
              <span className="placeholder col-9" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
