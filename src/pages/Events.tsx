import type { FeedState } from '../api/feedHub';
import { EventTable } from '../features/events/EventTable';
import { useLiveFeed } from '../features/events/useLiveFeed';
import { Icon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';

/** Carry 6: a plain note, not a warning, when this tab opens its own feed. */
export const PER_TAB_NOTE = 'Live updates in this tab use their own connection.';

/**
 * What the page says of the feed, beside the slate's notices (retrying,
 * paused, unavailable), which it does not repeat.
 */
const STATE_NOTE: Partial<Record<FeedState, string>> = {
  open: 'Live: new events appear at the top.',
  follower: 'Connecting to the live feed…',
  hidden: 'Live updates resume when this tab is shown.',
  closed: 'Live updates are off. Pages read again every 5 s.',
};

/**
 * The live event feed (R-CN13): this tab's share of the one feed per
 * browser, its own filter, at most the latest 500 events.
 */
export function Events() {
  const feed = useLiveFeed();
  const note = STATE_NOTE[feed.state];
  return (
    <section className="os-page os-page--list">
      <PageHeader pretitle="Live" title="Events">
        {note !== undefined && <p className="page-subtitle text-secondary m-0">{note}</p>}
        {feed.perTab && (
          <p className="ev-feed-note">
            <Icon name="info" size={16} />
            {PER_TAB_NOTE}
          </p>
        )}
      </PageHeader>
      <EventTable events={feed.recent} total={feed.total} filter={feed.filter} onFilter={feed.setFilter} />
    </section>
  );
}
