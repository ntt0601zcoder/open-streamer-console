import { useEffect, useMemo, useRef } from 'react';
import { Link } from 'wouter';
import { useConfigStatus, useSession, useSessions, useStatuses, useWebhooks } from '../api/queries';
import { allowed } from '../app/routes';
import { useCan } from '../app/useCan';
import { type Attention, attention } from '../features/dashboard/attention';
import { viewersOf } from '../features/streams/rows';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { formatCount, formatSince } from '../ui/format';
import { Icon } from '../ui/icons';
import { StatusLamp } from '../ui/StatusLamp';
import { useAnnounce } from '../ui/Toasts';

/** The most lines "Needs attention" shows; past it, a count links to Streams. */
export const MAX_SHOWN = 50;

const LIVE = { live: true } as const;
const PUBLISHERS = { direction: 'publish', limit: 1 } as const;

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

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

/**
 * The rundown (R-CN15): what needs attention, most severe first, then one
 * "On air" line of counts. It is made for a wall display left open for a
 * day: every read is replaced, never appended, every 5 s while the tab is
 * visible; the list shows at most MAX_SHOWN lines; and a change in the
 * attention count is said through the console's polite region.
 */
export function Dashboard() {
  const statuses = useStatuses(LIVE);
  const config = useConfigStatus(LIVE);
  const hooks = useWebhooks(LIVE);
  const publishers = useSessions(PUBLISHERS, LIVE);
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

  const n = items.length;
  const said = useRef<number | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (said.current !== null && said.current !== n) announce(`Needs attention: ${n}`);
    said.current = n;
  }, [ready, n, announce]);

  const error = statuses.error ?? config.error ?? hooks.error;
  const retry = () => {
    void statuses.refetch();
    void config.refetch();
    void hooks.refetch();
    void publishers.refetch();
  };

  const total = statuses.data?.streams.length ?? 0;
  const now = new Date(updatedAt);

  return (
    <section className="page rundown">
      <h1>Rundown</h1>
      {error !== null && <ErrorBanner error={error} onRetry={retry} />}
      {!ready ? (
        error === null && (
          <p className="page-note" aria-busy="true">
            Reading the rundown…
          </p>
        )
      ) : (
        <>
          {n > 0 ? (
            <section className="attn" aria-labelledby="attn-title">
              <h2 id="attn-title" className="rundown-title">
                Needs attention ({formatCount(n)})
              </h2>
              <ul className="attn-list" aria-label="Needs attention">
                {keyed(items.slice(0, MAX_SHOWN)).map(([key, a]) => (
                  <AttentionLine
                    key={key}
                    a={a}
                    now={now}
                    linkable={a.href !== undefined && role !== undefined && allowed(a.href, role)}
                  />
                ))}
              </ul>
              {n > MAX_SHOWN && (
                <p className="attn-more">
                  <Link href="/streams">{formatCount(n - MAX_SHOWN)} more: see Streams</Link>
                </p>
              )}
            </section>
          ) : total === 0 ? (
            <EmptyState
              title="No streams yet."
              action={
                can.write ? (
                  <Link href="/new-stream" className="btn btn--primary">
                    <Icon name="plus" />
                    New stream
                  </Link>
                ) : undefined
              }
            >
              {can.write ? 'Add one, and its state shows here.' : 'An editor adds them; their state shows here.'}
            </EmptyState>
          ) : (
            <p className="rundown-clear">
              <span className="lamp" data-tone="program">
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                  <circle cx="6" cy="6" r="5" fill="currentColor" />
                </svg>
              </span>
              All streams are on air.
            </p>
          )}

          <section className="onair" aria-labelledby="onair-title">
            <h2 id="onair-title" className="onair-title">
              On air
            </h2>
            <ul className="onair-counts">
              <li>{formatCount(counts.running)} running</li>
              <li>{formatCount(counts.starting)} starting</li>
              <li>{plural(counts.viewers, 'viewer', 'viewers')}</li>
              {publishers.data !== undefined && <li>{plural(publishers.data.total, 'publisher', 'publishers')}</li>}
            </ul>
          </section>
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
    <li className="attn-line" data-kind={a.kind}>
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
      <span className="attn-since">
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
