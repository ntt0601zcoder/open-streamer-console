import { Fragment, useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { PER_TAB_FEED_WARNING, sharedFeed } from '../api/feedHub';
import { cleartext, type Role, type ServerChoice, type Session, signOut } from '../api/session';
import type { FeedState } from '../api/sse';
import animatedDark from '../assets/logo/mark-animated-dark-96.webp';
import animatedLight from '../assets/logo/mark-animated-light-96.webp';
import stillDark from '../assets/logo/mark-small-dark.svg';
import stillLight from '../assets/logo/mark-small-light.svg';
import { Icon } from '../ui/icons';
import { Menu } from '../ui/Menu';
import { REDUCED_MOTION, useMediaQuery } from '../ui/useMediaQuery';
import { requestLeave } from './leaveGuard';
import { ThemeToggle } from './ThemeToggle';
import { useTheme } from './theme';
import { CONSOLE_VERSION, listenerParts, versionNote } from './version';

/** R-CN7's cleartext warning, judged by the server the password goes to, and then the session's token with every call. */
export const CLEARTEXT_WARNING = 'Not encrypted: your password and your session cross the network in clear.';

/** The feed states the operator should see, with Task 6's texts; the rest say nothing. */
const FEED_NOTICE: Partial<Record<FeedState, string>> = {
  'paused-full': 'Live updates paused: too many open feeds',
  unavailable: 'Live updates unavailable on this server. Retrying.',
  retrying: 'Live updates lost. Reconnecting.',
};

const STRIPE: Record<ServerChoice['kind'], 'signal' | 'ink' | 'standby'> = {
  this: 'signal',
  listed: 'ink',
  typed: 'standby',
};

const ROLE_CHIP: Record<Role, string> = {
  viewer: 'viewer: read-only',
  editor: 'editor',
  token: 'token',
};

/** An address as the top bar writes it: http is the default scheme, so only https:// is shown. */
export function addressOf(url: string): string {
  return url.replace(/^http:\/\//, '');
}

/** The server's name in the title and the top bar: its listed name, else its address. */
export function serverLabel(server: ServerChoice): string {
  if (server.kind === 'this') return location.host;
  if (server.kind === 'listed' && server.name !== null) return server.name;
  return addressOf(server.url);
}

/** The mark's files: animated, and still for a system that asks for reduced motion. */
const MARK = {
  animated: { light: animatedLight, dark: animatedDark },
  still: { light: stillLight, dark: stillDark },
} as const;

/**
 * The brand's mark (the top bar, sign-in and the check of a kept session), in
 * the theme on screen, which need not be the system's. Only the file in use
 * loads. It is decorative: the name stands beside it.
 */
export function Mark() {
  const theme = useTheme();
  const still = useMediaQuery(REDUCED_MOTION);
  return <img className="slate-mark" src={MARK[still ? 'still' : 'animated'][theme]} alt="" />;
}

/**
 * The top bar (R-CN15 as amended 2026-12-14), the page's one banner, in
 * Tabler's horizontal layout: the Navigation toggler (below 768 px), the
 * brand, then at the right the current server, the theme switch and the
 * user menu. The server block keeps its 4 px stripe for the mode (primary
 * blue for "This server", ink for a listed server, standby amber for a
 * typed address). The user menu holds the versions (R-CN18), Settings,
 * Switch server and Sign out. The server and the user stay visible at
 * every width; a long name is cut with its full text in a title.
 */
export function Slate({
  session,
  page,
  onSettings,
  navId,
  navOpen,
  onNavToggle,
}: {
  session: Session;
  page: string;
  onSettings(): void;
  navId: string;
  navOpen: boolean;
  onNavToggle(): void;
}) {
  const { server } = session;
  const label = serverLabel(server);
  const twoLines = server.kind === 'listed' && server.name !== null;

  useEffect(() => {
    document.title = `${page} · ${label}`;
  }, [page, label]);

  return (
    <header className="navbar navbar-expand-md d-print-none slate">
      <div className="container-fluid">
        <button
          type="button"
          className="navbar-toggler"
          aria-expanded={navOpen}
          aria-controls={navId}
          onClick={onNavToggle}
        >
          <span className="navbar-toggler-icon" aria-hidden="true" />
          <span className="visually-hidden">Navigation</span>
        </button>
        <Link href="/" className="navbar-brand slate-brand">
          <Mark />
          <span className="navbar-brand-text">Open Streamer</span>
        </Link>
        <div className="navbar-nav flex-row order-md-last ms-auto slate-end">
          <div className="nav-item slate-server" data-stripe={STRIPE[server.kind]}>
            <span className="slate-name text-truncate" title={label}>
              {label}
            </span>
            {twoLines && <span className="slate-address">{addressOf(server.url)}</span>}
          </div>
          <div className="nav-item">
            <ThemeToggle />
          </div>
          <UserMenu session={session} onSettings={onSettings} />
        </div>
      </div>
    </header>
  );
}

/** The user menu: a disclosure whose toggle shows the user's initial, name and role. */
function UserMenu({ session, onSettings }: { session: Session; onSettings(): void }) {
  const [, navigate] = useLocation();
  const chip = ROLE_CHIP[session.role];
  // A server of another major version may serve an API this console doesn't know (inventory 19); a server
  // behind the console in the same major may lack what the console calls.
  const note = versionNote(session.version, CONSOLE_VERSION);
  const differ = note === 'differ';
  const listeners = listenerParts(session.endpoints);

  const leave = (close: () => void, reason: 'user' | 'switch') => {
    close();
    // An editor with unsaved edits asks first (the leave guard).
    requestLeave(() => {
      // Navigate first, so the protected page never re-renders signed out and keeps no route.
      navigate('/login');
      signOut(reason);
    });
  };

  return (
    <Menu
      className="nav-item slate-user"
      toggleClassName="nav-link slate-user-toggle"
      align="end"
      ariaLabel={`User menu: ${session.user}, ${chip}${differ ? ', versions differ' : ''}`}
      label={
        <>
          {/* The initial is drawn by CSS from data-initial, not text, and a space parts the name from the role: the name above holds the visible words in order. */}
          <span className="avatar avatar-sm" data-initial={session.user.slice(0, 1).toUpperCase()} aria-hidden="true" />
          <span className="slate-username text-truncate" title={session.user}>
            {session.user}
          </span>{' '}
          <span className="role-chip" data-role={session.role}>
            {chip}
          </span>
          {differ && (
            <span className="slate-mismatch" title="The console's and the server's versions differ">
              <Icon name="warn" />
            </span>
          )}
        </>
      }
    >
      {(close) => (
        <>
          <div className="dropdown-header menu-about">
            <span className="menu-version">Console {CONSOLE_VERSION}</span>
            <span className="menu-version">Server {session.version}</span>
            {differ && (
              <span className="menu-mismatch">
                <Icon name="warn" size={14} />
                {`Console ${CONSOLE_VERSION} / Server ${session.version}: versions differ`}
              </span>
            )}
            {note === 'newer' && (
              <span className="menu-newer">This console is newer than the server: some actions may not work.</span>
            )}
            <span className="menu-listeners">
              Media listeners:{' '}
              {listeners.length === 0
                ? 'none'
                : listeners.map((p, i) => (
                    <Fragment key={p.label}>
                      {i > 0 && ', '}
                      {p.label} <span className="mono">{p.value}</span>
                    </Fragment>
                  ))}
            </span>
          </div>
          {!sharedFeed() && <p className="menu-feed">{PER_TAB_FEED_WARNING}</p>}
          <div className="dropdown-divider" />
          <button
            type="button"
            className="dropdown-item"
            onClick={() => {
              close(true);
              onSettings();
            }}
          >
            <Icon name="settings" />
            Settings
          </button>
          <button type="button" className="dropdown-item" onClick={() => leave(close, 'switch')}>
            <Icon name="switch" />
            Switch server
          </button>
          <button type="button" className="dropdown-item" onClick={() => leave(close, 'user')}>
            <Icon name="signout" />
            Sign out
          </button>
        </>
      )}
    </Menu>
  );
}

/**
 * The notices under the top bar, as Tabler alerts: the cleartext warning
 * (R-CN7) and the live feed's state, with why the cap bites when this tab
 * feeds itself (P-9). Nothing when there is nothing to say.
 */
export function SlateNotices({ session, feed }: { session: Session; feed?: FeedState }) {
  const notice = feed === undefined ? undefined : FEED_NOTICE[feed];
  const clear = cleartext(session.server.url);
  if (!clear && notice === undefined) return null;
  return (
    <div className="slate-notices container-fluid">
      {clear && (
        <p className="alert alert-warning slate-notice" data-tone="warn">
          <Icon name="warn" />
          {CLEARTEXT_WARNING}
        </p>
      )}
      {notice !== undefined && (
        <p className="alert alert-info slate-notice" data-tone="info">
          <Icon name="info" />
          {notice}
        </p>
      )}
      {feed === 'paused-full' && !sharedFeed() && (
        <p className="alert alert-info slate-notice" data-tone="info">
          <Icon name="info" />
          {PER_TAB_FEED_WARNING}
        </p>
      )}
    </div>
  );
}
