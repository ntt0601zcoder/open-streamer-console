import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedEvent } from '../../api/feedHub';
import { signOut } from '../../api/session';
import { renderUi, signInAs } from '../../test/render';
import { formatDateTime } from '../../ui/format';
import type { LiveFeedView } from '../events/useLiveFeed';
import { StreamEvents } from './StreamEvents';

let view: LiveFeedView;
vi.mock('../events/useLiveFeed', () => ({ useLiveFeed: () => view }));

const NOW = Date.parse('2026-12-07T09:10:00Z');
const E = (n: number, type: string, stream: string | undefined, data: object = {}): FeedEvent => ({
  id: `b-${n}`,
  type,
  // Newer events have bigger n, one minute apart; n = 100 is now.
  time: new Date(NOW - (100 - n) * 60_000).toISOString(),
  data,
  ...(stream === undefined ? {} : { stream }),
});

function feed(recent: FeedEvent[], filter: readonly string[] = ['*']): LiveFeedView {
  return { state: 'open', recent, total: recent.length, filter, perTab: false, setFilter: () => {} };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  await signInAs('viewer');
});

afterEach(() => {
  vi.useRealTimers();
  signOut('user');
});

describe('StreamEvents', () => {
  it("only this stream's stream, input and push events, newest first, at most 20", () => {
    // The feed is newest first: 30 of cam1's, mixed with other families and streams.
    const recent: FeedEvent[] = [];
    for (let n = 99; n >= 60; n--) {
      if (n % 4 === 3) recent.push(E(n, 'input.switched', 'cam1', { from: 0, to: 1, url: 'rtmp://u:pw@h/x' }));
      else if (n % 4 === 0) recent.push(E(n, 'stream.started', 'cam1'));
      else if (n % 4 === 1) recent.push(E(n, 'transcoder.started', 'cam1', { child: 'transcoder' }));
      else recent.push(E(n, 'push.connected', n % 8 === 2 ? 'cam1' : 'cam2', { push: 'yt', target: 'rtmp://a/b' }));
    }
    recent.push(E(10, 'config.applied', undefined, { source: 'api' }));
    view = feed(recent);
    renderUi(<StreamEvents name="cam1" />);
    const card = screen.getByRole('region', { name: 'Recent events' });
    const items = within(card).getAllByRole('listitem');
    expect(items).toHaveLength(20);
    const kept = recent.filter((e) => e.stream === 'cam1' && /^(stream|input|push)\./.test(e.type));
    expect(items.map((li) => li.getAttribute('data-id'))).toEqual(kept.slice(0, 20).map((e) => e.id));
    expect(card).not.toHaveTextContent('Transcoder started');
    expect(card).not.toHaveTextContent('cam2');
    // A summary as the Events page words it, redacted; the time relative, the exact one in title.
    const first = items[0] as HTMLElement;
    expect(first).toHaveTextContent('Switched from input 0 to input 1: rtmp://xxxxx@h/x');
    expect(card).not.toHaveTextContent('pw@');
    const time = first.querySelector('time') as HTMLTimeElement;
    expect(time).toHaveAttribute('dateTime', recent[0]?.time);
    expect(time).toHaveTextContent('1 min ago');
    expect(time).toHaveAttribute('title', formatDateTime(recent[0]?.time ?? ''));
    expect(card).toHaveTextContent('Since this console tab opened.');
    // The list scrolls inside its card (max-height): a named tab stop, so a keyboard can scroll it.
    const list = within(card).getByRole('group', { name: 'Recent events of cam1' });
    expect(list).toHaveClass('sd-events-list');
    expect(list).toHaveAttribute('tabindex', '0');
    expect(within(list).getAllByRole('listitem')).toHaveLength(20);
    expect(card).not.toHaveTextContent("This tab's Events filter applies here too.");
  });

  it("the filter note shows when the tab's filter is not every family", () => {
    view = feed([E(99, 'stream.started', 'cam1')], ['stream.*', 'session.*']);
    renderUi(<StreamEvents name="cam1" />);
    expect(screen.getByRole('region', { name: 'Recent events' })).toHaveTextContent(
      "Since this console tab opened. This tab's Events filter applies here too.",
    );
  });

  it('empty: "Nothing yet since this tab opened."', () => {
    view = feed([E(99, 'stream.started', 'cam2')]);
    renderUi(<StreamEvents name="cam1" />);
    const card = screen.getByRole('region', { name: 'Recent events' });
    expect(card).toHaveTextContent('Nothing yet since this tab opened.');
    expect(within(card).queryByRole('list')).toBeNull();
  });

  it('relative times follow the clock', () => {
    view = feed([E(100, 'stream.started', 'cam1')]);
    renderUi(<StreamEvents name="cam1" />);
    const time = () => screen.getByRole('region', { name: 'Recent events' }).querySelector('time');
    expect(time()).toHaveTextContent('just now');
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(time()).toHaveTextContent('1 min ago');
  });

  it('an event newer than the last clock tick reads "just now", not a date', () => {
    view = feed([E(100, 'stream.started', 'cam1')]);
    const { rerender } = renderUi(<StreamEvents name="cam1" />);
    // 20 s on, before the next 30 s tick, a new event arrives.
    vi.setSystemTime(NOW + 20_000);
    view = feed([{ ...E(100, 'stream.stopped', 'cam1'), id: 'b-101', time: new Date(NOW + 20_000).toISOString() }]);
    rerender(<StreamEvents name="cam1" />);
    expect(screen.getByRole('region', { name: 'Recent events' }).querySelector('time')).toHaveTextContent('just now');
  });

  it('the token role gets nothing', async () => {
    signOut('user');
    await signInAs('token');
    view = feed([E(99, 'stream.started', 'cam1')]);
    renderUi(<StreamEvents name="cam1" />);
    expect(screen.queryByRole('region', { name: 'Recent events' })).toBeNull();
    expect(screen.queryByText('Started')).toBeNull();
  });
});
