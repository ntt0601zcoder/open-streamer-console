import { onSession, type SignOutReason } from '../api/session';

/**
 * What survives a sign-out within this tab, in memory only (R-CN7): the
 * route to return to after signing in again, and why the last session
 * ended, for the login page to say once. A sign-out the user chose (Sign
 * out, Switch server) keeps no route.
 */
let kept: string | null = null;
let reason: SignOutReason | null = null;

onSession((s, r) => {
  if (s !== null) {
    reason = null;
    return;
  }
  reason = r ?? null;
  if (r === 'user' || r === 'switch') kept = null;
});

/** Remembers path to return to after sign-in; the login page itself is never kept. */
export function keepRoute(path: string): void {
  if (path !== '/login') kept = path;
}

export function peekKeptRoute(): string | null {
  return kept;
}

/** The kept route, once: it is forgotten as it is read. */
export function takeKeptRoute(): string | null {
  const k = kept;
  kept = null;
  return k;
}

/** Why the last session ended, once (expired, idle, user, switch), or null. */
export function takeSignOutReason(): SignOutReason | null {
  const r = reason;
  reason = null;
  return r;
}
