import { QueryClientProvider } from '@tanstack/react-query';
import { type MouseEvent, useEffect, useRef } from 'react';
import { Link, Router, useLocation } from 'wouter';
import { queryClient, useSession } from '../api/queries';
import type { Session } from '../api/session';
import { useLiveFeed } from '../features/events/useLiveFeed';
import { Login } from '../pages/Login';
import { ToastProvider } from '../ui/Toasts';
import { splitHash, useHashRoute } from './hashLocation';
import { restartIdle, stopIdle } from './idleControl';
import { clearKeptRoute } from './kept';
import { settleRescues, useLeaveGuardHost } from './leaveGuard';
import { Nav } from './Nav';
import { Go, GoAfterSignIn, RequireRole, ToLogin } from './RequireRole';
import { landingFor, matchPath } from './routes';
import { Slate } from './Slate';

const APP_NAME = 'Open Streamer console';

/** The console: data, the toast region and hash routing (R-CN14) around the routes. */
export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Router hook={useHashRoute}>
          <Root />
        </Router>
      </ToastProvider>
    </QueryClientProvider>
  );
}

/**
 * Signed out, only /login; signed in, the shell. The idle timer runs while
 * a session does, and the leave guard's question is mounted here, once.
 */
function Root() {
  const leaveGuard = useLeaveGuardHost();
  return (
    <>
      <Screen />
      {leaveGuard}
    </>
  );
}

function Screen() {
  const session = useSession();
  const [location] = useLocation();

  // Keyed by who is signed in, not by the session object: refreshSession
  // replaces that object, and must not count as input for the idle timer.
  const who = session === null ? null : `${session.server.url}\n${session.user}`;
  useEffect(() => {
    if (who === null) stopIdle();
    else restartIdle();
  }, [who]);

  const onLogin = location === '/login';
  useEffect(() => {
    if (onLogin && session === null) document.title = `Sign in · ${APP_NAME}`;
  }, [onLogin, session]);

  if (onLogin) return session === null ? <Login /> : <GoAfterSignIn role={session.role} server={session.server.url} />;
  if (session === null) return <ToLogin />;
  return <Shell session={session} />;
}

/**
 * The slate across the top, the rail on the left, the page in main
 * (R-CN15). A viewer or an editor holds the live feed for the whole
 * session (Task 19): its events refresh what every page shows, and the
 * slate says when it is down.
 */
function Shell({ session }: { session: Session }) {
  const [location] = useLocation();
  const feed = useLiveFeed();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const m = matchPath(location);

  // Signed in and past GoAfterSignIn: the kept route has served its purpose, and a draft
  // kept on another page than this one has no editor to take it (m9).
  const landing = useRef(location);
  useEffect(() => {
    clearKeptRoute();
    settleRescues(splitHash(`#${landing.current}`)[0]);
  }, []);

  const title = m === null ? 'No page here' : m.route.title(m.params);

  // After a navigation, focus moves to the new page so a screen reader starts there (R-CN16).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each location change.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    main.current?.focus({ preventScroll: true });
    window.scrollTo?.(0, 0);
  }, [location]);

  const skip = (e: MouseEvent<HTMLAnchorElement>) => {
    // The hash routes, so the link must not change it: move focus instead.
    e.preventDefault();
    main.current?.focus();
  };

  return (
    <div className="shell">
      {/* biome-ignore lint/a11y/useValidAnchor: a skip link stays a link for screen readers; the hash routes, so the click moves focus instead of changing it. */}
      <a className="skip-link" href="#content" onClick={skip}>
        Skip to content
      </a>
      <Slate session={session} page={title} {...(session.role === 'token' ? {} : { feed: feed.state })} />
      <Nav role={session.role} />
      <main className="main" id="content" ref={main} tabIndex={-1}>
        {m === null ? (
          session.role === 'token' ? (
            <Go to={landingFor('token')} />
          ) : (
            <NotFound />
          )
        ) : (
          <RequireRole key={m.route.path} roles={m.route.roles}>
            {m.route.render(m.params)}
          </RequireRole>
        )}
      </main>
    </div>
  );
}

/** An address inside the shell that matches no route. A token user, with one page, goes there instead. */
function NotFound() {
  return (
    <section className="page">
      <h1>No page here</h1>
      <p>This address doesn't match a page of the console.</p>
      <p>
        <Link href="/">Go to the rundown</Link>
      </p>
    </section>
  );
}
