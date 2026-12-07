import { useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { PER_TAB_FEED_WARNING, sharedFeed } from '../api/feedHub';
import { cleartext, type Role, type ServerChoice, type Session, signOut } from '../api/session';
import type { FeedState } from '../api/sse';
import { Icon } from '../ui/icons';
import { requestLeave } from './leaveGuard';
import { Settings } from './Settings';
import { CONSOLE_VERSION } from './version';

/** R-CN7's cleartext warning, judged by the server the password goes to. */
export const CLEARTEXT_WARNING = 'Not encrypted: your password crosses the network in clear.';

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

/** An address as the slate writes it: http is the default scheme, so only https:// is shown. */
export function addressOf(url: string): string {
  return url.replace(/^http:\/\//, '');
}

/** The server's name in the title and the slate: its listed name, else its address. */
export function serverLabel(server: ServerChoice): string {
  if (server.kind === 'this') return location.host;
  if (server.kind === 'listed' && server.name !== null) return server.name;
  return addressOf(server.url);
}

/**
 * The slate (R-CN15): a ruled header like a clapperboard's fields. The
 * server block carries a 4 px stripe for the mode (signal blue for "This
 * server", ink for a listed server, standby amber for a typed address),
 * then the user and role chip, then the menu with Settings, Switch server,
 * Sign out and the versions (R-CN18). Under it, the notices that apply:
 * the cleartext warning (R-CN7) and the live feed's state.
 */
export function Slate({ session, page, feed }: { session: Session; page: string; feed?: FeedState }) {
  const { server } = session;
  const label = serverLabel(server);
  const twoLines = server.kind === 'listed' && server.name !== null;

  useEffect(() => {
    document.title = `${page} · ${label}`;
  }, [page, label]);

  const notice = feed === undefined ? undefined : FEED_NOTICE[feed];
  const clear = cleartext(server.url);

  return (
    <header className="slate">
      <div className="slate-bar">
        <div className="slate-server" data-stripe={STRIPE[server.kind]}>
          <span className="slate-name">{label}</span>
          {twoLines && <span className="slate-address">{addressOf(server.url)}</span>}
        </div>
        <div className="slate-user">
          <span className="slate-username">{session.user}</span>
          <span className="role-chip" data-role={session.role}>
            {ROLE_CHIP[session.role]}
          </span>
        </div>
        <SlateMenu session={session} />
      </div>
      {(clear || notice !== undefined) && (
        <div className="slate-notices">
          {clear && (
            <p className="slate-notice" data-tone="warn">
              <Icon name="warn" />
              {CLEARTEXT_WARNING}
            </p>
          )}
          {notice !== undefined && (
            <p className="slate-notice" data-tone="info">
              <Icon name="info" />
              {notice}
            </p>
          )}
          {feed === 'paused-full' && !sharedFeed() && (
            <p className="slate-notice" data-tone="info">
              <Icon name="info" />
              {PER_TAB_FEED_WARNING}
            </p>
          )}
        </div>
      )}
    </header>
  );
}

/**
 * The slate's menu: a disclosure (P-10: no popover attribute), so Tab
 * walks through it in order. Esc or a click outside closes it, and Esc
 * returns focus to its button.
 */
function SlateMenu({ session }: { session: Session }) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(false);
  const [, navigate] = useLocation();
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && box.current?.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const closeToButton = () => {
    setOpen(false);
    button.current?.focus();
  };

  const leave = (reason: 'user' | 'switch') => {
    setOpen(false);
    // An editor with unsaved edits asks first (the leave guard).
    requestLeave(() => {
      // Navigate first, so the protected page never re-renders signed out and keeps no route.
      navigate('/login');
      signOut(reason);
    });
  };

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the box only closes its own disclosure on Esc or when focus leaves it; its button and items are the controls. */}
      <div
        className="slate-menu"
        ref={box}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.preventDefault();
            closeToButton();
          }
        }}
        onBlur={(e) => {
          if (open && !(e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget))) {
            // Focus left the menu (Tab past the end); a click outside is handled above.
            if (e.relatedTarget !== null) setOpen(false);
          }
        }}
      >
        <button
          ref={button}
          type="button"
          className="btn btn--quiet slate-menu-button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name="menu" />
          <span className="slate-menu-label">Menu</span>
        </button>
        {open && (
          <div className="slate-menu-panel" id={panelId}>
            <div className="menu-about">
              <p className="menu-version">Console {CONSOLE_VERSION}</p>
              <p className="menu-version">Server {session.version}</p>
              {!sharedFeed() && <p className="menu-feed">{PER_TAB_FEED_WARNING}</p>}
            </div>
            <ul className="menu-actions">
              <li>
                <button
                  type="button"
                  className="btn btn--quiet menu-item"
                  onClick={() => {
                    closeToButton();
                    setSettings(true);
                  }}
                >
                  <Icon name="settings" />
                  Settings
                </button>
              </li>
              <li>
                <button type="button" className="btn btn--quiet menu-item" onClick={() => leave('switch')}>
                  <Icon name="switch" />
                  Switch server
                </button>
              </li>
              <li>
                <button type="button" className="btn btn--quiet menu-item" onClick={() => leave('user')}>
                  <Icon name="signout" />
                  Sign out
                </button>
              </li>
            </ul>
          </div>
        )}
      </div>
      <Settings open={settings} onClose={() => setSettings(false)} />
    </>
  );
}
