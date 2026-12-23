import { type FormEvent, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { ADDRESS_ERROR, parseAddress } from '../api/address';
import {
  cleartext,
  forgetSession,
  resumeSession,
  type ServerChoice,
  SignInError,
  type SignOutReason,
  signIn,
} from '../api/session';
import { peekSignOutReason } from '../app/kept';
import { restoreFailure } from '../app/restore';
import { addressMessage, choiceValue, OTHER, ServerPicker } from '../app/ServerPicker';
import { addressOf, CLEARTEXT_WARNING, Mark, serverLabel } from '../app/Slate';
import { tabServer } from '../app/tabServer';
import { type Servers, typedServer, useServers } from '../app/useServers';
import { CONSOLE_VERSION } from '../app/version';
import { type Prefs, readPrefs, withRecent, writePrefs } from '../lib/prefs';
import { endOf, readSession, subscribeSessions } from '../lib/sessionStore';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';

/**
 * Sign in (R-CN7) and the server picker (R-CN6), in Tabler's sign-in
 * layout: the brand, one card holding the server the password goes to
 * (with the top bar's mode stripe) and the form, then the console's version.
 * The password lives in this component's state only while it is typed:
 * it is cleared after every attempt, whatever the outcome. A server this
 * browser is still signed in to asks for none: its session is offered by its
 * user's name, and Use another account shows the form. On success the
 * app's router leaves this page (to the kept route or the role's landing
 * page) and the app restarts the idle timer; this page only stores the
 * server and the user name.
 */
export const SIGN_IN_FALLBACK = "Sign-in didn't finish. Try again.";
export const CANCELLED = 'Sign-in cancelled.';
export const USER_REQUIRED = 'Enter your user name.';
export const PASSWORD_REQUIRED = 'Enter your password.';
export const LIST_LOADING = 'The server list is still loading. Try again in a moment.';

/** What the login page says about the session that just ended; nothing for a sign-out the user chose. */
export function reasonText(reason: SignOutReason | null, idleMinutes: number): string | null {
  switch (reason) {
    case 'expired':
      return 'You were signed out: the server no longer accepts your sign-in.';
    case 'elsewhere':
      return 'You were signed out in another tab.';
    case 'idle':
      return idleMinutes > 0
        ? `You were signed out after ${idleMinutes} minutes without activity.`
        : 'You were signed out after a time without activity.';
    case 'user':
    case 'switch':
    case null:
      return null;
  }
}

/** The pick to start with: the last server if still offered, else the first choice, a recent address, or Other. */
export function initialPick(servers: Servers, recent: readonly string[], last: string | undefined): string {
  const listed = servers.choices.map((c) => c.url);
  if (last !== undefined && listed.includes(last)) return choiceValue(last);
  if (last !== undefined && recent.includes(last)) return `r:${last}`;
  const first = servers.choices[0];
  if (first !== undefined) return choiceValue(first.url);
  const firstRecent = recent[0];
  if (firstRecent !== undefined) return `r:${firstRecent}`;
  return OTHER;
}

type Target = { server: ServerChoice } | { error: string } | { empty: true };

/** The server a pick names; a typed address that is a listed server is that server. */
function targetOf(servers: Servers, value: string | null, typed: string): Target | null {
  if (value === null) return null;
  const known = (url: string) => servers.choices.find((c) => c.url === url);
  if (value.startsWith('c:')) {
    const c = known(value.slice(2));
    return c === undefined ? null : { server: c };
  }
  if (value.startsWith('r:')) {
    const url = value.slice(2);
    return { server: known(url) ?? typedServer(url) };
  }
  if (typed.trim() === '') return { empty: true };
  const p = parseAddress(typed);
  if ('error' in p) return { error: p.error };
  return { server: known(p.url) ?? typedServer(p.url) };
}

/** The ids that describe a control, or undefined for none. */
function describedBy(...ids: (string | false)[]): string | undefined {
  const s = ids.filter((id): id is string => id !== false).join(' ');
  return s === '' ? undefined : s;
}

/** The user this browser is still signed in as on the server at url, or null. */
function useKeptUser(url: string | null): string | null {
  return useSyncExternalStore(subscribeSessions, () => {
    const s = url === null ? null : readSession(url);
    return s !== null && endOf(s, Date.now(), readPrefs().idleMinutes) === null ? s.user : null;
  });
}

const STRIPE: Record<ServerChoice['kind'], string> = { this: 'signal', listed: 'ink', typed: 'standby' };

export function Login() {
  const servers = useServers();
  const [recent, setRecent] = useState(() => readPrefs().recent);
  const [lastServer] = useState(tabServer);
  const [pick, setPick] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [addressError, setAddressError] = useState<string>();
  const [user, setUser] = useState(() => readPrefs().lastUser ?? '');
  const [userError, setUserError] = useState<string>();
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string>();
  const [error, setError] = useState<string | null>(restoreFailure);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  // Where focus goes next. It moves in an effect, so the field's error and
  // aria-describedby are rendered before it lands, and only once an attempt
  // has ended (the picker is disabled while one runs).
  const [focusNext, setFocusNext] = useState<'picker' | 'address' | 'user' | 'password' | null>(null);
  // Read once: the reason stays until the next sign-in clears it, and is hidden once the user tries again.
  const [reason, setReason] = useState(() => reasonText(peekSignOutReason(), readPrefs().idleMinutes));
  const [switching] = useState(() => peekSignOutReason() === 'switch');

  const controller = useRef<AbortController | null>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const userRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const focusedOnce = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const userId = useId();
  const passwordId = useId();
  const warningId = useId();

  const value = pick ?? (servers.loading ? null : initialPick(servers, recent, lastServer));
  const target = targetOf(servers, value, typed);
  const server = target !== null && 'server' in target ? target.server : null;
  const clear = server !== null && cleartext(server.url);
  const keptUser = useKeptUser(server?.url ?? null);
  // The server whose kept session the user passed over for another account.
  const [passed, setPassed] = useState<string | null>(null);
  const resuming = keptUser !== null && passed !== server?.url;

  // Leaving the page cancels a sign-in still waiting.
  useEffect(() => () => controller.current?.abort(), []);

  // Once the list has loaded, focus goes where the user starts: the
  // picker after Switch server or when an address must be typed, the
  // password when the user name is known, else the user name, or the button
  // where a kept session needs neither. Never when
  // the user is already in the form: a slow list must not pull focus away
  // mid-word (WCAG 3.2.2).
  useEffect(() => {
    if (value === null || focusedOnce.current) return;
    focusedOnce.current = true;
    if (formRef.current?.contains(document.activeElement)) return;
    if (switching) selectRef.current?.focus();
    else if (value === OTHER) addressRef.current?.focus();
    else if (user !== '') (passwordRef.current ?? submitRef.current)?.focus();
    else (userRef.current ?? submitRef.current)?.focus();
  }, [value, switching, user]);

  useEffect(() => {
    if (busy || focusNext === null) return;
    setFocusNext(null);
    if (focusNext === 'password') (passwordRef.current ?? submitRef.current)?.focus();
    else if (focusNext === 'user') userRef.current?.focus();
    else if (focusNext === 'address' || value === OTHER) addressRef.current?.focus();
    else selectRef.current?.focus();
  }, [busy, focusNext, value]);

  const choose = (v: string) => {
    setPick(v);
    setAddressError(undefined);
    setError(null);
  };

  const forget = (url: string) => {
    forgetSession(url);
    const next = readPrefs();
    next.recent = next.recent.filter((r) => r !== url);
    writePrefs(next);
    setRecent(next.recent);
    setPick(initialPick(servers, next.recent, undefined));
    selectRef.current?.focus();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (target === null) {
      setStatus(LIST_LOADING);
      return;
    }
    setStatus('');
    setReason(null);
    if (!('server' in target)) {
      setAddressError(addressMessage('error' in target ? target.error : ADDRESS_ERROR));
      setFocusNext('address');
      return;
    }
    if (!resuming && user === '') {
      setUserError(USER_REQUIRED);
      setFocusNext('user');
      return;
    }
    if (!resuming && password === '') {
      setPasswordError(PASSWORD_REQUIRED);
      setFocusNext('password');
      return;
    }
    const to = target.server;
    const ac = new AbortController();
    controller.current = ac;
    setError(null);
    setBusy(true);
    setStatus(`Signing in to ${serverLabel(to)}…`);
    try {
      const s = await (resuming ? resumeSession(to, ac.signal) : signIn(to, user, password, ac.signal));
      let prefs: Prefs = { ...readPrefs(), lastServerUrl: to.url, lastUser: s.user };
      if (to.kind === 'typed') prefs = withRecent(prefs, to.url);
      writePrefs(prefs);
      setStatus('');
    } catch (err) {
      if (ac.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        setStatus(ac.signal.aborted ? CANCELLED : '');
      } else {
        setStatus('');
        const kind = err instanceof SignInError ? err.kind : null;
        setError(err instanceof SignInError ? err.message : SIGN_IN_FALLBACK);
        setFocusNext(kind === 'credentials' || kind === 'throttled' || kind === 'ended' ? 'password' : 'picker');
      }
    } finally {
      setPassword('');
      if (controller.current === ac) controller.current = null;
      setBusy(false);
    }
  };

  const cancel = () => {
    controller.current?.abort();
    setFocusNext('password');
  };

  return (
    <main className="login page page-center" id="content">
      <div className="container container-tight py-4">
        <div className="text-center mb-4">
          <span className="navbar-brand login-brand">
            <Mark />
            <span>Open Streamer</span>
          </span>
        </div>
        <div className="card card-md">
          <div className="card-body">
            <h1 className="h2 text-center mb-4">Sign in</h1>
            <div className="login-target" data-stripe={server === null ? 'standby' : STRIPE[server.kind]}>
              <span className="login-target-name">
                {server === null ? (value === null ? 'Loading servers' : 'Type a server address') : serverLabel(server)}
              </span>
              {server !== null && server.kind === 'listed' && server.name !== null && (
                <span className="login-target-address">{addressOf(server.url)}</span>
              )}
            </div>
            <form
              ref={formRef}
              className="login-form"
              noValidate
              onSubmit={submit}
              onInput={() => {
                // The user has started: no first focus may move them now.
                focusedOnce.current = true;
              }}
            >
              {reason !== null && (
                <p className="login-notice" data-tone="info">
                  <Icon name="info" />
                  <span>{reason}</span>
                </p>
              )}
              <ServerPicker
                servers={servers}
                recent={recent}
                value={value}
                onChange={choose}
                typed={typed}
                onTyped={(t) => {
                  setTyped(t);
                  setAddressError(undefined);
                }}
                onForget={forget}
                addressError={addressError}
                disabled={busy}
                selectRef={selectRef}
                addressRef={addressRef}
              />
              {resuming ? (
                <p className="login-notice" data-tone="info">
                  <Icon name="info" />
                  <span>This browser is still signed in to this server.</span>
                </p>
              ) : (
                <>
                  <div className="field" data-invalid={userError !== undefined || undefined}>
                    <label className="field-label" htmlFor={userId}>
                      User name
                    </label>
                    <input
                      ref={userRef}
                      id={userId}
                      className="input"
                      type="text"
                      name="username"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={user}
                      readOnly={busy}
                      aria-invalid={userError !== undefined || undefined}
                      aria-describedby={userError === undefined ? undefined : `${userId}-err`}
                      onChange={(e) => {
                        setUser(e.target.value);
                        setUserError(undefined);
                      }}
                    />
                    {userError !== undefined && (
                      <p className="field-error" id={`${userId}-err`} role="alert">
                        <Icon name="warn" size={14} />
                        {userError}
                      </p>
                    )}
                  </div>
                  <div className="field" data-invalid={passwordError !== undefined || undefined}>
                    <label className="field-label" htmlFor={passwordId}>
                      Password
                    </label>
                    <input
                      ref={passwordRef}
                      id={passwordId}
                      className="input"
                      type="password"
                      name="password"
                      autoComplete="current-password"
                      value={password}
                      readOnly={busy}
                      aria-invalid={passwordError !== undefined || undefined}
                      aria-describedby={describedBy(
                        passwordError !== undefined && `${passwordId}-err`,
                        clear && warningId,
                      )}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setPasswordError(undefined);
                      }}
                    />
                    {passwordError !== undefined && (
                      <p className="field-error" id={`${passwordId}-err`} role="alert">
                        <Icon name="warn" size={14} />
                        {passwordError}
                      </p>
                    )}
                  </div>
                </>
              )}
              {clear && (
                <p className="login-notice" data-tone="warn" id={warningId}>
                  <Icon name="warn" />
                  <span>{CLEARTEXT_WARNING}</span>
                </p>
              )}
              {error !== null && (
                <div className="banner" data-tone="error" role="alert">
                  <Icon name="warn" />
                  <div className="banner-body">
                    <p>{error}</p>
                  </div>
                </div>
              )}
              <div className="login-actions">
                <Button ref={submitRef} type="submit" variant="primary" busy={busy} className="w-100">
                  {resuming ? <span className="text-truncate">Continue as {keptUser}</span> : 'Sign in'}
                </Button>
                {resuming && !busy && (
                  <Button
                    variant="quiet"
                    onClick={() => {
                      setPassed(server?.url ?? null);
                      setError(null);
                      setFocusNext('user');
                    }}
                  >
                    Use another account
                  </Button>
                )}
                {busy && (
                  <Button variant="quiet" onClick={cancel}>
                    Cancel
                  </Button>
                )}
                <p className="login-status" role="status">
                  {status === LIST_LOADING && value !== null ? '' : status}
                </p>
              </div>
            </form>
          </div>
        </div>
        <div className="text-center text-secondary mt-3 login-version">Open Streamer console {CONSOLE_VERSION}</div>
      </div>
    </main>
  );
}
