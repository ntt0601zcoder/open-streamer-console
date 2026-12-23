import { useSyncExternalStore } from 'react';
import {
  currentSession,
  onSession,
  reportEnded,
  resumeSession,
  type ServerChoice,
  SignInError,
  sweepSessions,
} from '../api/session';
import { readSession } from '../lib/sessionStore';
import { openedFor } from './kept';
import { tabServer } from './tabServer';
import { loadServers, typedServer } from './useServers';

/**
 * What a page does with a kept session before it shows anything (R-CN7 as
 * amended 2026-12-23): it checks the session with GET /api/v1/me, and the
 * address the user opened stays as it is meanwhile. When the session has
 * ended the login page says so. When the server gives no answer, the session
 * stays kept and the login page offers it again, with what went wrong.
 */
let checking: string | null = null;
let failure: string | null = null;
const listeners = new Set<() => void>();

function set(server: string | null) {
  checking = server;
  for (const l of [...listeners]) l();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** The address of the server whose kept session is being checked, or null. */
export function useRestoring(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => checking,
    () => null,
  );
}

// Any session or sign-out after it makes it old news.
onSession(() => {
  failure = null;
});

/** Why the last check got no answer it could use, for the login page to say, or null. */
export function restoreFailure(): string | null {
  return failure;
}

/** Checks the session kept for this page's server, if there is one. Called once, before the first render. */
export async function restoreSession(): Promise<void> {
  const ended = sweepSessions();
  const url = tabServer() ?? location.origin;
  if (currentSession() !== null) return;
  if (readSession(url) === null) {
    const why = ended.get(url);
    if (why !== undefined) reportEnded(why);
    return;
  }
  failure = null;
  openedFor(url);
  set(url);
  try {
    // Its name comes from the server list; a server not in it is a typed one.
    const server: ServerChoice = (await loadServers()).choices.find((c) => c.url === url) ?? typedServer(url);
    await resumeSession(server);
  } catch (err) {
    if (err instanceof SignInError && err.kind === 'ended') reportEnded('expired');
    else if (err instanceof SignInError) failure = err.message;
  } finally {
    set(null);
  }
}
