import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { useConfigStatus, useMetricsText, useSession, useSessions, useStatuses, useWebhooks } from '../api/queries';
import { allowed } from '../app/routes';
import { useCan } from '../app/useCan';
import { type Attention, attention } from '../features/dashboard/attention';
import { bitrate, ingestBytes, ladderCounts, METRICS_POLL_MS } from '../features/dashboard/metricsCards';
import { StatCard } from '../features/dashboard/StatCard';
import { pushPoint } from '../features/dashboard/series';
import { parseMetrics } from '../features/metrics/parse';
import { viewersOf } from '../features/streams/rows';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { formatBitrate, formatCount, formatSince } from '../ui/format';
import { Icon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';
import { StatusLamp } from '../ui/StatusLamp';
import { useAnnounce } from '../ui/Toasts';
import '../styles/dashboard.css';

/**
 * The most stream lines (no input, backoff, failing push) "Needs
 * attention" shows; past it, a count of the other streams links to
 * Streams.
 */
export const MAX_SHOWN = 50;
/**
 * The most entries that did not load (load lines) it shows; past it, a
 * count links to Config. A broken config can hold hundreds.
 */
export const MAX_LOAD = 20;

/** What bound keeps, and what it counts instead of showing. */
export interface Bounded {
  shown: Attention[];
  /** Streams with a line left out and none shown. */
  moreStreams: number;
  /** Load lines left out. */
  moreLoad: number;
}

/**
 * The lines to show, in severity order. Stream and push lines are capped at
 * max and load lines at maxLoad; the few certificate, stale, restart and
 * webhook lines always show, and they don't appear on Streams.
 */
export function bound(items: Attention[], max = MAX_SHOWN, maxLoad = MAX_LOAD): Bounded {
  const shown: Attention[] = [];
  const hidden = new Set<string>();
  const listed = new Set<string>();
  let streamLines = 0;
  let loadLines = 0;
  let moreLoad = 0;
  for (const a of items) {
    if (a.kind === 'stream' || a.kind === 'push') {
      const id = a.href ?? a.text;
      if (streamLines < max) {
        streamLines++;
        shown.push(a);
        listed.add(id);
      } else {
        hidden.add(id);
      }
    } else if (a.kind === 'load') {
      if (loadLines < maxLoad) {
        loadLines++;
        shown.push(a);
      } else {
        moreLoad++;
      }
    } else {
      shown.push(a);
    }
  }
  for (const h of listed) hidden.delete(h);
  return { shown, moreStreams: hidden.size, moreLoad };
}

const LIVE = { live: true } as const;
const PUBLISHERS = { direction: 'publish', limit: 1 } as const;
const METRICS = { refetchInterval: METRICS_POLL_MS } as const;

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;
const lastReads = (what: string, points: readonly number[]) => `${what}, last ${formatCount(points.length)} reads`;

/** Red for what is off air or can't run; amber for the rest. */
const TONE: Record<Attention['kind'], 'tally' | 'standby'> = {
  stream: 'tally',
  load: 'tally',
  push: 'standby',
  stale: 'standby',
  restart: 'standby',
  cert: 'standby',
  webhook: 'standby',
};

/** The series drawn from /status: one point per new read (its dataUpdatedAt). */
interface StatusSeries {
  at: number;
  running: number[];
  viewers: number[];
}

/** The series drawn from /metrics: one point per new read; the ingest rate needs the read before. */
interface MetricSeries {
  at: number;
  last: { at: number; bytes: number } | null;
  rate: number | null;
  ingest: number[];
  transcoders: number[];
}

const NO_STATUS: StatusSeries = { at: 0, running: [], viewers: [] };
const NO_METRICS: MetricSeries = { at: 0, last: null, rate: null, ingest: [], transcoders: [] };

/** A card's value when there is no figure to show: smaller and muted, so it doesn't read as one. */
const none = (text: string) => <span className="stat-none">{text}</span>;

/** A stat card's value, its line, and whether its sparkline may show. */
interface Shown {
  value: ReactNode;
  sub: ReactNode;
  spark: boolean;
}

/**
 * The dashboard (R-CN15 as amended 2026-12-14): four stat cards (streams
 * running, viewers, ingest bitrate, transcoders) with sparklines, then what
 * needs attention, most severe first. It is made for a wall display left
 * open for a day:
 *
 * - every read is replaced, never appended, when the live feed says
 *   something changed (every 5 s while the feed is down, and only while
 *   the tab is visible);
 * - /metrics, large on a big server, is read on mount, then every
 *   METRICS_POLL_MS, never while the tab is hidden;
 * - each sparkline keeps at most SERIES_MAX points, in this component's
 *   state only;
 * - the list shows at most MAX_SHOWN stream lines, and a change in the
 *   attention count is said through the console's polite region.
 */
export function Dashboard() {
  const statuses = useStatuses(LIVE);
  const config = useConfigStatus(LIVE);
  const hooks = useWebhooks(LIVE);
  const publishers = useSessions(PUBLISHERS, LIVE);
  const metrics = useMetricsText(METRICS);
  const role = useSession()?.role;
  const can = useCan();
  const announce = useAnnounce();

  // Ages count from the latest status read, so they move with each refresh.
  const updatedAt = statuses.dataUpdatedAt;
  const ready = statuses.data !== undefined && config.data !== undefined && hooks.data !== undefined;

  const items = useMemo(
    () =>
      ready
        ? attention({
            statuses: statuses.data.streams,
            config: config.data,
            webhooks: hooks.data,
            now: new Date(updatedAt),
          })
        : [],
    [ready, statuses.data, config.data, hooks.data, updatedAt],
  );

  const counts = useMemo(() => {
    let running = 0;
    let starting = 0;
    let viewers = 0;
    for (const st of statuses.data?.streams ?? []) {
      if (st.state === 'running') running++;
      else if (st.state === 'starting') starting++;
      viewers += viewersOf(st);
    }
    return { running, starting, viewers };
  }, [statuses.data]);

  // One point per new status read. The updater is pure and keyed on the
  // read's time, so StrictMode's second run adds nothing.
  const [series, setSeries] = useState(NO_STATUS);
  const hasStatuses = statuses.data !== undefined;
  useEffect(() => {
    if (!hasStatuses || updatedAt === 0) return;
    setSeries((s) =>
      s.at === updatedAt
        ? s
        : {
            at: updatedAt,
            running: pushPoint(s.running, counts.running),
            viewers: pushPoint(s.viewers, counts.viewers),
          },
    );
  }, [hasStatuses, updatedAt, counts]);

  // /metrics: the ingest counter and the transcoder families, one point per new read.
  const families = useMemo(
    () => (typeof metrics.data === 'string' ? parseMetrics(metrics.data) : null),
    [metrics.data],
  );
  const metricsAt = metrics.dataUpdatedAt;
  const bytes = families === null ? null : ingestBytes(families);
  const ladders = useMemo(() => (families === null ? null : ladderCounts(families)), [families]);
  const [mSeries, setMSeries] = useState(NO_METRICS);
  useEffect(() => {
    if (ladders === null || metricsAt === 0) return;
    setMSeries((s) => {
      if (s.at === metricsAt) return s;
      const next = bytes === null ? null : { at: metricsAt, bytes };
      const rate = s.last !== null && next !== null ? bitrate(s.last, next) : null;
      return {
        at: metricsAt,
        last: next,
        rate,
        ingest: rate === null ? s.ingest : pushPoint(s.ingest, rate),
        transcoders: pushPoint(s.transcoders, ladders.running),
      };
    });
  }, [ladders, bytes, metricsAt]);

  const n = items.length;
  const view = useMemo(() => bound(items), [items]);
  const said = useRef<number | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (said.current !== null && said.current !== n) announce(`Needs attention: ${n}`);
    said.current = n;
  }, [ready, n, announce]);

  const error = statuses.error ?? config.error ?? hooks.error ?? publishers.error;
  const retry = () => {
    void statuses.refetch();
    void config.refetch();
    void hooks.refetch();
    void publishers.refetch();
  };

  const total = statuses.data?.streams.length ?? 0;
  const now = new Date(updatedAt);

  // A /metrics read that fails is the two cards' trouble, not the page's: no alert.
  const metricsDown = metrics.error !== null;
  const ingest: Shown = metricsDown
    ? { value: none('—'), sub: 'Metrics unavailable', spark: false }
    : families === null
      ? { value: none('—'), sub: 'Reading metrics…', spark: false }
      : bytes === null
        ? { value: none('Not reported'), sub: "This server doesn't report ingest bytes yet.", spark: false }
        : mSeries.rate === null
          ? { value: none('—'), sub: 'Measuring: a rate needs two reads, 30 s apart.', spark: true }
          : { value: formatBitrate(mSeries.rate), sub: 'Averaged since the read before', spark: true };
  const transcoders: Shown = metricsDown
    ? { value: none('—'), sub: 'Metrics unavailable', spark: false }
    : ladders === null
      ? { value: none('—'), sub: 'Reading metrics…', spark: false }
      : ladders.ladders === 0
        ? { value: '0', sub: '0 streams have a ladder', spark: true }
        : {
            value: formatCount(ladders.running),
            sub: `running of ${formatCount(ladders.ladders)} with a ladder`,
            spark: true,
          };

  const newStream = (
    <Link href="/new-stream" className="btn btn-primary btn--primary">
      <Icon name="plus" />
      New stream
    </Link>
  );

  return (
    <section className="os-page dashboard">
      <PageHeader pretitle="Overview" title="Dashboard" actions={can.write ? newStream : undefined} />
      {error !== null && <ErrorBanner error={error} onRetry={retry} />}
      {!ready ? (
        error === null && (
          <p className="page-note" aria-busy="true">
            Reading the dashboard…
          </p>
        )
      ) : (
        <>
          <div className="row row-deck row-cards">
            <div className="col-sm-6 col-lg-3">
              <StatCard
                title="Streams running"
                value={`${formatCount(counts.running)} / ${formatCount(total)}`}
                sub={`${formatCount(counts.starting)} starting`}
                points={series.running}
                sparkLabel={lastReads('Running streams', series.running)}
                tone="green"
              />
            </div>
            <div className="col-sm-6 col-lg-3">
              <StatCard
                title="Viewers"
                value={formatCount(counts.viewers)}
                sub={
                  publishers.data !== undefined
                    ? plural(publishers.data.total, 'publisher', 'publishers')
                    : publishers.error !== null
                      ? 'publishers unknown'
                      : 'Reading publishers…'
                }
                points={series.viewers}
                sparkLabel={lastReads('Viewers', series.viewers)}
                tone="primary"
              />
            </div>
            <div className="col-sm-6 col-lg-3">
              <StatCard
                title="Ingest bitrate"
                value={ingest.value}
                sub={ingest.sub}
                {...(ingest.spark
                  ? { points: mSeries.ingest, sparkLabel: lastReads('Ingest bitrate', mSeries.ingest) }
                  : {})}
                tone="azure"
              />
            </div>
            <div className="col-sm-6 col-lg-3">
              <StatCard
                title="Transcoders"
                value={transcoders.value}
                sub={transcoders.sub}
                {...(transcoders.spark
                  ? {
                      points: mSeries.transcoders,
                      sparkLabel: lastReads('Transcoders running', mSeries.transcoders),
                    }
                  : {})}
                tone="orange"
              />
            </div>
          </div>

          {n > 0 ? (
            <Card title={`Needs attention (${formatCount(n)})`} className="attn" flush>
              <ul className="list-group list-group-flush attn-list" aria-label="Needs attention">
                {keyed(view.shown).map(([key, a]) => (
                  <AttentionLine
                    key={key}
                    a={a}
                    now={now}
                    linkable={a.href !== undefined && role !== undefined && allowed(a.href, role)}
                  />
                ))}
              </ul>
              {(view.moreStreams > 0 || view.moreLoad > 0) && (
                <div className="card-footer attn-more">
                  {view.moreStreams > 0 && (
                    <p>
                      <Link href="/streams">
                        {formatCount(view.moreStreams)} more {view.moreStreams === 1 ? 'stream' : 'streams'}: see
                        Streams
                      </Link>
                    </p>
                  )}
                  {view.moreLoad > 0 && (
                    <p>
                      {role !== undefined && allowed('/config', role) ? (
                        <Link href="/config">{formatCount(view.moreLoad)} more: see Config</Link>
                      ) : view.moreLoad === 1 ? (
                        '1 more entry did not load.'
                      ) : (
                        `${formatCount(view.moreLoad)} more entries did not load.`
                      )}
                    </p>
                  )}
                </div>
              )}
            </Card>
          ) : total === 0 ? (
            <Card>
              <EmptyState title="No streams yet." icon="streams" action={can.write ? newStream : undefined}>
                {can.write ? 'Add one, and its state shows here.' : 'An editor adds them; their state shows here.'}
              </EmptyState>
            </Card>
          ) : (
            <Card className="all-clear">
              <p className="all-clear-line">
                <span className="lamp" data-tone="program">
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                    <circle cx="6" cy="6" r="5" fill="currentColor" />
                  </svg>
                </span>
                All streams are on air.
              </p>
            </Card>
          )}
        </>
      )}
    </section>
  );
}

/** Each line with a key from its kind and text, numbered when two read alike, so a line keeps its element across refreshes. */
function keyed(items: Attention[]): [string, Attention][] {
  const seen = new Map<string, number>();
  return items.map((a) => {
    const base = `${a.kind}\n${a.text}`;
    const k = seen.get(base) ?? 0;
    seen.set(base, k + 1);
    return [`${base}\n${k}`, a];
  });
}

function AttentionLine({ a, now, linkable }: { a: Attention; now: Date; linkable: boolean }) {
  return (
    <li className="list-group-item attn-line" data-kind={a.kind}>
      <span className="attn-mark">
        {a.state !== undefined ? (
          <StatusLamp state={a.state} />
        ) : (
          <span className="attn-icon" data-tone={TONE[a.kind]}>
            <Icon name="warn" size={16} />
          </span>
        )}
      </span>
      <span className="attn-text">
        {linkable && a.href !== undefined ? <Link href={a.href}>{a.text}</Link> : a.text}
      </span>
      <span className="attn-since text-secondary">
        {a.since !== undefined && (
          <>
            {formatSince(a.since, now)}
            <span className="visually-hidden"> ago</span>
          </>
        )}
      </span>
    </li>
  );
}
