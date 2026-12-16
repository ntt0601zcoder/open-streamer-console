import { useMemo } from 'react';
import { familyOf } from '../../api/events';
import { useSession } from '../../api/queries';
import { Card } from '../../ui/Card';
import { formatAgo, formatDateTime } from '../../ui/format';
import { useNow } from '../../ui/useNow';
import { summaryOf } from '../events/EventTable';
import { useLiveFeed } from '../events/useLiveFeed';

/** The families a stream's page lists (its runs, its inputs and its pushes), with the word its badge shows. */
const SHOWN: ReadonlyMap<string, string> = new Map([
  ['stream', 'Stream'],
  ['input', 'Input'],
  ['push', 'Push'],
]);
/** The most events the card lists. */
export const RECENT_EVENTS_MAX = 20;
/** How often the relative times are redrawn. */
const NOW_MS = 30_000;

/**
 * The stream page's Recent events card (inventory item 6): the tab's live
 * feed (it opens none of its own) filtered to this stream's stream, input
 * and push events, newest first, at most 20, each worded as on the Events
 * page with a relative time. The feed keeps only what this tab's Events
 * filter takes, so a note says so when that filter is not every family.
 * The token role has no feed and no stream page: nothing is rendered.
 */
export function StreamEvents({ name }: { name: string }) {
  const role = useSession()?.role;
  const feed = useLiveFeed();
  // The tick only forces a redraw every 30 s; the times are read against the clock itself below.
  useNow(NOW_MS);
  const events = useMemo(() => {
    const out = [];
    for (const e of feed.recent) {
      if (e.stream !== name || !SHOWN.has(familyOf(e.type))) continue;
      out.push(e);
      if (out.length === RECENT_EVENTS_MAX) break;
    }
    return out;
  }, [feed.recent, name]);
  if (role === undefined || role === 'token') return null;
  const everyFamily = feed.filter.length === 1 && feed.filter[0] === '*';
  // The clock as of this render (a tick or a new event), never the tick's own older reading.
  const at = new Date();

  return (
    <Card
      title="Recent events"
      subtitle={
        <>
          Since this console tab opened.
          {!everyFamily && " This tab's Events filter applies here too."}
        </>
      }
      className="sd-events"
      flush
    >
      {events.length === 0 ? (
        <p className="card-body text-secondary m-0">Nothing yet since this tab opened.</p>
      ) : (
        // The list scrolls inside the card (streams.css): a named tab stop, so a keyboard can scroll it.
        // biome-ignore lint/a11y/useSemanticElements: a scroll box, not a set of form controls (fieldset).
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard scrolls the box only once it has focus (WCAG 2.1.1).
        <div className="sd-events-list" role="group" aria-label={`Recent events of ${name}`} tabIndex={0}>
          <ul className="list-group list-group-flush">
            {events.map((e) => {
              const family = familyOf(e.type);
              return (
                <li key={e.id} className="list-group-item sd-event" data-id={e.id} data-family={family}>
                  <span className="badge sd-event-family">{SHOWN.get(family)}</span>
                  <span className="sd-event-summary">{summaryOf(e)}</span>
                  <time className="sd-event-time" dateTime={e.time} title={formatDateTime(e.time)}>
                    {formatAgo(e.time, at)}
                  </time>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}
