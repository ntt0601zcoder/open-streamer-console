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
 * day: every read is replaced, never appended, when the live feed says
 * something changed (every 5 s while the feed is down, and only while the
 * tab is visible); the list shows at most MAX_SHOWN stream lines; and a change in the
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

  return (
    <section className="os-page rundown">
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
                {keyed(view.shown).map(([key, a]) => (
                  <AttentionLine
                    key={key}
                    a={a}
                    now={now}
                    linkable={a.href !== undefined && role !== undefined && allowed(a.href, role)}
                  />
                ))}
              </ul>
              {view.moreStreams > 0 && (
                <p className="attn-more">
                  <Link href="/streams">
                    {formatCount(view.moreStreams)} more {view.moreStreams === 1 ? 'stream' : 'streams'}: see Streams
                  </Link>
                </p>
              )}
              {view.moreLoad > 0 && (
                <p className="attn-more">
                  {role !== undefined && allowed('/config', role) ? (
                    <Link href="/config">{formatCount(view.moreLoad)} more: see Config</Link>
                  ) : view.moreLoad === 1 ? (
                    '1 more entry did not load.'
                  ) : (
                    `${formatCount(view.moreLoad)} more entries did not load.`
                  )}
                </p>
              )}
            </section>
          ) : total === 0 ? (
            <EmptyState
              title="No streams yet."
              action={
                can.write ? (
                  <Link href="/new-stream" className="btn btn-primary btn--primary">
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
              {publishers.data !== undefined ? (
                <li>{plural(publishers.data.total, 'publisher', 'publishers')}</li>
              ) : (
                publishers.error !== null && <li>publishers unknown</li>
              )}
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
