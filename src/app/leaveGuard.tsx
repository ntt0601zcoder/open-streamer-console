import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { currentSession, onSession } from '../api/session';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { navigateNow, setLeaveGate, splitHash } from './hashLocation';

/**
 * The app's one leave guard (Task 19, carry 3). An editor with edits it
 * has not saved registers with useLeaveGuard; while one is registered,
 * every way out of the page asks first, with that editor's words:
 *
 * - a link or any navigate() inside the console (navigateHash's gate, and
 *   a click on a link for routers other than the hash one);
 * - Back and Forward (popstate and hashchange: the URL is put back, then
 *   the question is asked);
 * - Sign out and Switch server (requestLeave);
 * - a reload or a closed tab: the browser's own beforeunload prompt.
 *
 * A redirect while signed in (a route the role may not open) is a
 * navigate() and asks too. A redirect to sign-in because the session
 * ended (a 401, the idle timeout, another tab) cannot be held, since there is no
 * session to stay in: the guard keeps each editor's rescue() in this
 * tab's memory instead, and the editor takes it back after signing in
 * again as the same user on the same server (peekRescue). Sign out and
 * Switch server, which asked, keep nothing.
 *
 * A rescued draft may hold a typed secret, so it is kept no longer than
 * it can be of use (m9): RESCUE_TTL_MS, and only until the same user signs
 * in again and lands on a page other than the draft's (settleRescues).
 */

export interface LeaveAsk {
  title: string;
  body: string;
  /** The leave button's label; "Leave and lose my edits" by default. */
  confirm?: string;
}

interface Entry {
  key: string;
  ask(): LeaveAsk;
  rescue(): unknown;
}

interface Pending {
  ask: LeaveAsk;
  go(): void;
}

const guards = new Map<symbol, Entry>();
let asker: ((p: Pending) => void) | null = null;
let passing = false;
let lastHref = typeof location === 'undefined' ? '' : location.href;
let signedIn: { server: string; user: string } | null = (() => {
  const s = currentSession();
  return s === null ? null : { server: s.server.url, user: s.user };
})();
/** How long a rescued draft is kept: an hour. */
export const RESCUE_TTL_MS = 60 * 60_000;

interface Rescued {
  server: string;
  user: string;
  /** The hash path the editor was on; '' when not known. */
  page: string;
  /** Date.now() when the session ended. */
  at: number;
  value: unknown;
}

const rescued = new Map<string, Rescued>();
let purgeTimer: ReturnType<typeof setTimeout> | undefined;

/** Drops the drafts older than RESCUE_TTL_MS, and sets the timer for the next. */
function purge() {
  if (purgeTimer !== undefined) clearTimeout(purgeTimer);
  purgeTimer = undefined;
  const now = Date.now();
  let next = Number.POSITIVE_INFINITY;
  for (const [k, r] of rescued) {
    const left = r.at + RESCUE_TTL_MS - now;
    if (left <= 0 || left > RESCUE_TTL_MS) rescued.delete(k);
    else next = Math.min(next, left);
  }
  if (next !== Number.POSITIVE_INFINITY) purgeTimer = setTimeout(purge, next);
}

function forgetAll() {
  rescued.clear();
  purge();
}

/** The guard that holds a leave now: none without a host, while passing, or signed out. */
function holding(): Entry | undefined {
  if (passing || asker === null || currentSession() === null) return undefined;
  return guards.values().next().value;
}

/** Runs go past every guard: what the user chose to leave by. */
function pass(go: () => void) {
  passing = true;
  try {
    go();
  } finally {
    passing = false;
    if (typeof location !== 'undefined') lastHref = location.href;
  }
}

/** Runs go now, past every guard: a page leaving on its own after an action that ended the edit (a delete). */
export function leaveNow(go: () => void): void {
  pass(go);
}

/** Runs action now, or after the user chooses to leave when an editor has unsaved edits. */
export function requestLeave(action: () => void): void {
  const g = holding();
  if (g === undefined || asker === null) {
    action();
    return;
  }
  asker({ ask: g.ask(), go: action });
}

const pathOf = (to: string) => splitHash(`#${to}`)[0];

// Every navigateHash: a change of query on the same page goes; another page asks.
setLeaveGate((to, go) => {
  if (pathOf(to) === splitHash(location.hash)[0]) go();
  else requestLeave(go);
});

/**
 * Back, Forward, or a plain link that changed the hash: the change has
 * happened. When a guard holds, the router never hears of it (this
 * listener is added at load, before the router's, and stops the event),
 * the old URL is pushed back, and the question is asked.
 */
function onMove(e: Event) {
  const href = location.href;
  if (href === lastHref) return;
  const g = holding();
  const [to, query] = splitHash(location.hash);
  const [from] = splitHash(new URL(lastHref).hash);
  if (g === undefined || asker === null || to === from) {
    lastHref = href;
    return;
  }
  e.stopImmediatePropagation();
  history.pushState(history.state, '', lastHref);
  const target = query === '' ? to : `${to}?${query}`;
  asker({ ask: g.ask(), go: () => navigateNow(target) });
}

const onBeforeUnload = (e: BeforeUnloadEvent) => {
  e.preventDefault();
  e.returnValue = '';
};

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', onMove, true);
  window.addEventListener('hashchange', onMove, true);
}

/** beforeunload is listened to only while a guard is registered, so the page stays in the back/forward cache otherwise. */
function syncUnload() {
  if (guards.size > 0) window.addEventListener('beforeunload', onBeforeUnload);
  else window.removeEventListener('beforeunload', onBeforeUnload);
}

onSession((s, reason) => {
  if (s !== null) {
    signedIn = { server: s.server.url, user: s.user };
    for (const [k, r] of rescued) if (r.server !== s.server.url || r.user !== s.user) rescued.delete(k);
    purge();
    return;
  }
  if ((reason === 'expired' || reason === 'idle' || reason === 'elsewhere') && signedIn !== null) {
    const page = typeof location === 'undefined' ? '' : splitHash(location.hash)[0];
    const at = Date.now();
    for (const g of guards.values()) {
      const value = g.rescue();
      if (value !== undefined) rescued.set(g.key, { ...signedIn, page, at, value });
    }
    purge();
  } else {
    forgetAll();
  }
  signedIn = null;
});

/** What the editor under key kept when the session ended, if this is the same server and user, within RESCUE_TTL_MS. */
export function peekRescue<T>(key: string): T | undefined {
  purge();
  const s = currentSession();
  const r = rescued.get(key);
  if (s === null || r === undefined || r.server !== s.server.url || r.user !== s.user) return undefined;
  return r.value as T;
}

/** Forgets what key kept, once its editor has taken it. */
export function dropRescue(key: string): void {
  rescued.delete(key);
  purge();
}

/**
 * The page the user landed on after signing in (the shell calls it as it
 * mounts): a draft kept on another page is dropped, since its editor is
 * not there to take it (m9).
 */
export function settleRescues(path: string): void {
  for (const [k, r] of rescued) if (r.page !== '' && r.page !== path) rescued.delete(k);
  purge();
}

/**
 * Registers an editor while dirty. key names the editor (and its rescued
 * edits); ask gives the question's words; rescue, if given, returns what
 * to keep should the session end, or undefined.
 */
export function useLeaveGuard(o: { key: string; dirty: boolean; ask(): LeaveAsk; rescue?(): unknown }): void {
  const ref = useRef(o);
  ref.current = o;
  const { key, dirty } = o;
  useEffect(() => {
    if (!dirty) return;
    const id = Symbol(key);
    guards.set(id, { key, ask: () => ref.current.ask(), rescue: () => ref.current.rescue?.() });
    lastHref = location.href;
    syncUnload();
    return () => {
      guards.delete(id);
      syncUnload();
    };
  }, [key, dirty]);
}

/**
 * The guard's host, mounted once by the app: it asks the question, and
 * catches a click on an in-app link before the router sees it.
 */
export function useLeaveGuardHost(): ReactNode {
  const [pending, setPending] = useState<Pending | null>(null);
  const [, navigate] = useLocation();

  useEffect(() => {
    asker = setPending;
    // A session that ends while the question is open leaves nothing to stay in.
    const off = onSession((s) => {
      if (s === null) setPending(null);
    });
    return () => {
      off();
      if (asker === setPending) asker = null;
    };
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const g = holding();
      if (g === undefined) return;
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      // A new window, or a download (a same-origin file such as a DVR clip), leaves no page.
      if (a === null || a.getAttribute('target') !== null || a.hasAttribute('download')) return;
      const href = a.getAttribute('href') ?? '';
      const path = href.startsWith('#/') ? href.slice(1) : href.startsWith('/') ? href : null;
      if (path === null) return;
      e.preventDefault();
      e.stopPropagation();
      setPending({ ask: g.ask(), go: () => navigate(path) });
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [navigate]);

  return (
    <ConfirmDialog
      open={pending !== null}
      title={pending?.ask.title ?? ''}
      confirmLabel={pending?.ask.confirm ?? 'Leave and lose my edits'}
      cancelLabel="Stay"
      danger
      onConfirm={() => {
        const p = pending;
        setPending(null);
        if (p !== null) pass(p.go);
      }}
      onCancel={() => setPending(null)}
    >
      <p>{pending?.ask.body}</p>
    </ConfirmDialog>
  );
}

/** useLeaveGuardHost as a component, for tests that render a page without the app. */
export function LeaveGuardHost() {
  return useLeaveGuardHost();
}
