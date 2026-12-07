import { useSyncExternalStore } from 'react';
import type { FeedState } from './sse';

/**
 * This tab's live feed state, as the app's feed (useLiveFeed) last
 * reported it, for the reads that decide how often to poll (Task 19).
 * 'closed' until a feed reports, so a page without one polls.
 */
let state: FeedState = 'closed';
const subs = new Set<() => void>();

export function feedState(): FeedState {
  return state;
}

export function setFeedState(s: FeedState): void {
  if (s === state) return;
  state = s;
  for (const cb of [...subs]) cb();
}

export function onFeedState(cb: () => void): () => void {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}

/** The feed state, re-rendering when it changes. */
export function useFeedState(): FeedState {
  return useSyncExternalStore(onFeedState, feedState, feedState);
}
