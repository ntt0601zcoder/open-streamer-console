import { Fragment } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import type { Role } from '../api/session';
import { Icon, type IconName } from '../ui/icons';
import { Menu } from '../ui/Menu';
import { allowed } from './routes';

export interface NavLinkItem {
  href: string;
  label: string;
  icon: IconName;
  /** Whether the page at path, with the hash query search, is this link's. */
  here(path: string, search: URLSearchParams): boolean;
}

export interface NavAction {
  action: 'settings';
  label: 'Settings';
  icon: IconName;
}

export interface NavGroup {
  label: 'Live' | 'Library' | 'Admin';
  icon: IconName;
  items: readonly (NavLinkItem | NavAction)[];
}

const exact = (base: string) => (p: string) => p === base;
const under = (base: string) => (p: string) => p === base || p.startsWith(`${base}/`);

/**
 * The main navigation (R-CN15 as amended 2026-12-14): Dashboard and
 * Streams, then the Live, Library and Admin groups. A stream's page and New
 * stream belong to Streams, a policy's and New policy to Policies. Admin ›
 * Users is the config editor's Users panel, so Config is current only on
 * its other panels.
 */
export const NAV: readonly (NavLinkItem | NavGroup)[] = [
  { href: '/', label: 'Dashboard', icon: 'dashboard', here: exact('/') },
  {
    href: '/streams',
    label: 'Streams',
    icon: 'streams',
    here: (p) => under('/streams')(p) || p === '/new-stream',
  },
  {
    label: 'Live',
    icon: 'live',
    items: [
      { href: '/sessions', label: 'Sessions', icon: 'sessions', here: exact('/sessions') },
      { href: '/events', label: 'Events', icon: 'events', here: exact('/events') },
      { href: '/metrics', label: 'Metrics', icon: 'metrics', here: exact('/metrics') },
    ],
  },
  {
    label: 'Library',
    icon: 'library',
    items: [
      { href: '/vod', label: 'VOD', icon: 'vod', here: under('/vod') },
      { href: '/dvr', label: 'DVR', icon: 'dvr', here: under('/dvr') },
      { href: '/assets', label: 'Assets', icon: 'assets', here: exact('/assets') },
    ],
  },
  {
    label: 'Admin',
    icon: 'admin',
    items: [
      { href: '/config', label: 'Config', icon: 'config', here: (p, s) => p === '/config' && s.get('tab') !== 'users' },
      {
        href: '/config?tab=users',
        label: 'Users',
        icon: 'users',
        here: (p, s) => p === '/config' && s.get('tab') === 'users',
      },
      { href: '/tokens', label: 'Tokens', icon: 'tokens', here: exact('/tokens') },
      {
        href: '/policies',
        label: 'Policies',
        icon: 'policy',
        here: (p) => under('/policies')(p) || p === '/new-policy',
      },
      { href: '/webhooks', label: 'Webhooks', icon: 'webhooks', here: exact('/webhooks') },
      { action: 'settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

const isGroup = (e: NavLinkItem | NavGroup): e is NavGroup => 'items' in e;
const isLink = (i: NavLinkItem | NavAction): i is NavLinkItem => 'href' in i;

/**
 * The second row of the top bar: the links the role may open, grouped.
 * A group with no link the role may open is hidden. A click on any link,
 * the current page's included, closes its group and calls onNavigate, so
 * the collapsed nav closes too. Settings closes its group onto the group's
 * toggle first, so the dialog returns focus there.
 */
export function Nav({ role, onSettings, onNavigate }: { role: Role; onSettings(): void; onNavigate(): void }) {
  const [path] = useLocation();
  const search = new URLSearchParams(useSearch());
  const here = (i: NavLinkItem) => i.here(path, search);

  return (
    <nav aria-label="Main">
      <ul className="navbar-nav">
        {NAV.map((e) => {
          if (!isGroup(e)) {
            if (!allowed(e.href, role)) return null;
            const on = here(e);
            return (
              <li key={e.href} className={on ? 'nav-item active' : 'nav-item'}>
                <Link href={e.href} className="nav-link" aria-current={on ? 'page' : undefined} onClick={onNavigate}>
                  <span className="nav-link-icon">
                    <Icon name={e.icon} />
                  </span>
                  <span className="nav-link-title">{e.label}</span>
                </Link>
              </li>
            );
          }
          const links = e.items.filter(isLink).filter((i) => allowed(i.href, role));
          if (links.length === 0) return null;
          const items = e.items.filter((i) => !isLink(i) || links.includes(i));
          const current = e.items.filter(isLink).some(here);
          return (
            <li key={e.label} className={current ? 'nav-item dropdown active' : 'nav-item dropdown'}>
              <Menu
                current={current}
                toggleClassName="nav-link"
                label={
                  <>
                    <span className="nav-link-icon">
                      <Icon name={e.icon} />
                    </span>
                    <span className="nav-link-title">{e.label}</span>
                  </>
                }
              >
                {(close) =>
                  items.map((i) => {
                    if (!isLink(i))
                      return (
                        <Fragment key={i.action}>
                          <div className="dropdown-divider" />
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              close(true);
                              onSettings();
                            }}
                          >
                            <Icon name={i.icon} />
                            {i.label}
                          </button>
                        </Fragment>
                      );
                    const on = here(i);
                    return (
                      <Link
                        key={i.href}
                        href={i.href}
                        className={on ? 'dropdown-item active' : 'dropdown-item'}
                        aria-current={on ? 'page' : undefined}
                        onClick={() => {
                          close();
                          onNavigate();
                        }}
                      >
                        <Icon name={i.icon} />
                        {i.label}
                      </Link>
                    );
                  })
                }
              </Menu>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
