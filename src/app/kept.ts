import { onSession, type SignOutReason } from '../api/session';

/**
 * What survives a sign-out within this tab, in memory only (R-CN7): the
 * route to return to after signing in again, and why the last session
 * ended, for the login page to say.
 *
 * - A sign-out the user chose (Sign out, Switch server) keeps no route.
 * - A kept route belongs to the server it was kept on: signing in to
 *   another server ignores it (keptRouteFor).
 * - Reads never consume, so an effect StrictMode runs twice reads the
 *   same value. The route is cleared when the shell mounts after sign-in
 *   (clearKeptRoute); the reason is cleared by the next sign-in.
 */
let kept: string | null = null;
// The server the route was kept on; null when unknown (a reload signs out with no session to name).
let keptServer: string | null = null;
// The server of the latest session, kept after it ends so a route kept then can name it.
let lastServer: string | null = null;
let reason: SignOutReason | null = null;

onSession((s, r) => {
  if (s !== null) {
    lastServer = s.server.url;
    reason = null;
    return;
  }
  reason = r ?? null;
  if (r === 'user' || r === 'switch') clearKeptRoute();
});

/** The page was opened with a session kept for the server at url: a route kept before it could be used is that server's. */
export function openedFor(url: string): void {
  lastServer = url;
}

/** Remembers path (with any ?query) to return to after sign-in, on the latest server; the login page itself is never kept. */
export function keepRoute(path: string): void {
  if (path === '/login' || path.startsWith('/login?')) return;
  kept = path;
  keptServer = lastServer;
}

/** The kept route, whatever the server. */
export function peekKeptRoute(): string | null {
  return kept;
}

/** The kept route if it may be opened on serverUrl: it was kept on that server, or on none known. */
export function keptRouteFor(serverUrl: string): string | null {
  if (kept === null) return null;
  return keptServer === null || keptServer === serverUrl ? kept : null;
}

export function clearKeptRoute(): void {
  kept = null;
  keptServer = null;
}

/** Why the last session ended, or null; cleared by the next sign-in. */
export function peekSignOutReason(): SignOutReason | null {
  return reason;
}
