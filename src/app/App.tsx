import { QueryClientProvider } from '@tanstack/react-query';
import { type MouseEvent, useEffect, useId, useRef, useState } from 'react';
import { Link, Router, useLocation, useSearch } from 'wouter';
import { queryClient, useSession } from '../api/queries';
import type { Session } from '../api/session';
import { useLiveFeed } from '../features/events/useLiveFeed';
import { Login } from '../pages/Login';
import { Icon } from '../ui/icons';
import { ToastProvider } from '../ui/Toasts';
import { splitHash, useHashRoute } from './hashLocation';
import { startIdle, stopIdle } from './idleControl';
import { clearKeptRoute } from './kept';
import { settleRescues, useLeaveGuardHost } from './leaveGuard';
import { Nav } from './Nav';
import { PageBoundary } from './PageBoundary';
import { Go, GoAfterSignIn, RequireRole, ToLogin } from './RequireRole';
import { useRestoring } from './restore';
import { landingFor, matchPath } from './routes';
import { Settings } from './Settings';
import { addressOf, Mark, Slate, SlateNotices } from './Slate';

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
  const restoring = useRestoring();
  const [location] = useLocation();

  // Keyed by who is signed in, not by the session object: refreshSession
  // replaces that object, and must not count as input for the idle timer.
  const who = session === null ? null : `${session.server.url}\n${session.user}`;
  useEffect(() => {
    if (who === null) stopIdle();
    else startIdle();
  }, [who]);

  const onLogin = location === '/login';
  useEffect(() => {
    if (onLogin && session === null) document.title = `Sign in · ${APP_NAME}`;
  }, [onLogin, session]);

  if (session === null && restoring !== null) return <Restoring server={restoring} />;
  if (onLogin) return session === null ? <Login /> : <GoAfterSignIn role={session.role} server={session.server.url} />;
  if (session === null) return <ToLogin />;
  return <Shell session={session} />;
}

/** While a kept session is checked: the sign-in page's brand and one line, which shows only when it takes a moment. */
function Restoring({ server }: { server: string }) {
  return (
    <main className="login page page-center" id="content">
      <div className="container container-tight py-4 text-center">
        <span className="navbar-brand login-brand">
          <Mark />
          <span>Open Streamer</span>
        </span>
        <p className="login-restoring" role="status">
          Signing in to {addressOf(server)}…
        </p>
      </div>
    </main>
  );
}

/**
 * Tabler's horizontal layout (R-CN15 as amended 2026-12-14): the top bar
 * (the one banner), the main navigation on a second row that collapses
 * behind the Navigation toggler below 768 px, the notices, then the page
 * in main. A viewer or an editor holds the live feed for the whole session
 * (Task 19): its events refresh what every page shows, and the notices say
 * when it is down. Settings is a dialog, opened from Admin or the user menu.
 */
function Shell({ session }: { session: Session }) {
  const [location] = useLocation();
  const search = useSearch();
  const feed = useLiveFeed();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const navId = useId();
  const [navOpen, setNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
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

  // The collapsed nav closes on any change of page or query.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each location or query change.
  useEffect(() => {
    setNavOpen(false);
  }, [location, search]);

  const skip = (e: MouseEvent<HTMLAnchorElement>) => {
    // The hash routes, so the link must not change it: move focus instead.
    e.preventDefault();
    main.current?.focus();
  };

  return (
    <div className="page">
      {/* biome-ignore lint/a11y/useValidAnchor: a skip link stays a link for screen readers; the hash routes, so the click moves focus instead of changing it. */}
      <a className="skip-link visually-hidden-focusable" href="#content" onClick={skip}>
        Skip to content
      </a>
      <Slate
        session={session}
        page={title}
        onSettings={() => setSettingsOpen(true)}
        navId={navId}
        navOpen={navOpen}
        onNavToggle={() => setNavOpen((o) => !o)}
      />
      <div className="navbar-expand-md">
        <div className={navOpen ? 'collapse navbar-collapse show' : 'collapse navbar-collapse'} id={navId}>
          <div className="navbar os-nav">
            <div className="container-fluid">
              <Nav role={session.role} onSettings={() => setSettingsOpen(true)} onNavigate={() => setNavOpen(false)} />
            </div>
          </div>
        </div>
      </div>
      <SlateNotices session={session} {...(session.role === 'token' ? {} : { feed: feed.state })} />
      <div className="page-wrapper">
        <main className="page-body" id="content" ref={main} tabIndex={-1}>
          <div className="container-fluid">
            {m === null ? (
              session.role === 'token' ? (
                <Go to={landingFor('token')} />
              ) : (
                <NotFound />
              )
            ) : (
              <RequireRole key={m.route.path} roles={m.route.roles}>
                <PageBoundary at={location}>{m.route.render(m.params)}</PageBoundary>
              </RequireRole>
            )}
          </div>
        </main>
      </div>
      <Settings open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

/**
 * An address inside the shell that matches no route, as Tabler's empty
 * state: the 404, the page's h1, what happened, and the way back. A token
 * user, with one page, is sent to it instead.
 */
function NotFound() {
  return (
    <section className="os-page">
      <div className="empty not-found">
        <div className="empty-header" aria-hidden="true">
          404
        </div>
        <h1 className="empty-title">No page here</h1>
        <p className="empty-subtitle text-secondary">This address doesn't match a page of the console.</p>
        <div className="empty-action">
          <Link href="/" className="btn btn-primary">
            <Icon name="dashboard" />
            Go to the dashboard
          </Link>
        </div>
      </div>
    </section>
  );
}
