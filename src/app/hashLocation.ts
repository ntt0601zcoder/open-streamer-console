import { useSyncExternalStore } from 'react';

/**
 * Hash routing with a query inside the hash (R-CN14): #/sessions?stream=cam1.
 * The location is the path alone (/sessions), so routes, the navbar and the
 * shell's focus move never see a filter change; the query is wouter's
 * search (useSearch, useSearchParams). wouter's own hash hook keeps the
 * query in the location and moves a navigated one out of the hash into
 * location.search, which a reload or a shared link would lose.
 */

const PREFIX = /^#?\/?/;

let listeners: (() => void)[] = [];
const notify = () => {
  for (const l of listeners) l();
};

// popstate too: Safari's Back and Forward over pushState entries may not fire hashchange.
function subscribe(cb: () => void): () => void {
  if (listeners.push(cb) === 1) {
    addEventListener('hashchange', notify);
    addEventListener('popstate', notify);
  }
  return () => {
    listeners = listeners.filter((l) => l !== cb);
    if (listeners.length === 0) {
      removeEventListener('hashchange', notify);
      removeEventListener('popstate', notify);
    }
  };
}

/** The hash as [path, query]: "#/sessions?stream=cam1" is ["/sessions", "stream=cam1"]. */
export function splitHash(hash: string): [string, string] {
  const h = hash.replace(PREFIX, '');
  const at = h.indexOf('?');
  return at < 0 ? [`/${h}`, ''] : [`/${h.slice(0, at)}`, h.slice(at + 1)];
}

const pathNow = () => splitHash(location.hash)[0];
const queryNow = () => splitHash(location.hash)[1];

type NavOptions = { replace?: boolean; state?: unknown };

/**
 * What every navigateHash goes through: it calls go to navigate, now or
 * after asking (the leave guard, leaveGuard.tsx), or never. By default it
 * goes at once.
 */
export type LeaveGate = (to: string, go: () => void) => void;
let gate: LeaveGate = (_to, go) => go();

export function setLeaveGate(g: LeaveGate | null): void {
  gate = g ?? ((_to, go) => go());
}

/** Goes to "to" (a path with an optional ?query), keeping both in the hash, unless the leave gate holds it. */
export function navigateHash(to: string, o: NavOptions = {}) {
  gate(to, () => navigateNow(to, o));
}

/** navigateHash past the leave gate. */
export function navigateNow(to: string, { replace = false, state = null }: NavOptions = {}) {
  const oldURL = location.href;
  const url = new URL(oldURL);
  // An empty query leaves no bare '?' behind: "/new-stream?" is "/new-stream".
  url.hash = `/${to.replace(PREFIX, '').replace(/\?$/, '')}`;
  history[replace ? 'replaceState' : 'pushState'](state, '', url.href);
  dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: url.href }));
}

/** wouter's location hook: [path, navigate], with the hash query as its searchHook. */
export function useHashRoute(): [string, typeof navigateHash] {
  return [useSyncExternalStore(subscribe, pathNow, () => '/'), navigateHash];
}

useHashRoute.searchHook = function useHashQuery(): string {
  return useSyncExternalStore(subscribe, queryNow, () => '');
};

useHashRoute.hrefs = (href: string) => `#${href}`;
