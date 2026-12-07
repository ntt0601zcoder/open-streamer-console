import { Link, useLocation } from 'wouter';
import type { Role } from '../api/session';
import { Icon, type IconName } from '../ui/icons';
import { allowed } from './routes';

interface Item {
  href: string;
  label: string;
  icon: IconName;
  /** Whether location belongs to this section. */
  here(location: string): boolean;
}

const under = (base: string) => (l: string) => l === base || l.startsWith(`${base}/`);

// A stream's DVR and New stream belong to Streams. The DVR has no page of
// its own without a stream, so it is reached from the DVR link on a
// stream's page, not from here.
const ITEMS: readonly Item[] = [
  { href: '/', label: 'Rundown', icon: 'rundown', here: (l) => l === '/' },
  {
    href: '/streams',
    label: 'Streams',
    icon: 'streams',
    here: (l) => under('/streams')(l) || l === '/new-stream' || l.startsWith('/dvr/'),
  },
  { href: '/sessions', label: 'Sessions', icon: 'sessions', here: under('/sessions') },
  { href: '/tokens', label: 'Tokens', icon: 'tokens', here: under('/tokens') },
  { href: '/assets', label: 'Assets', icon: 'assets', here: under('/assets') },
  { href: '/vod', label: 'VOD', icon: 'vod', here: under('/vod') },
  { href: '/events', label: 'Events', icon: 'events', here: under('/events') },
  { href: '/webhooks', label: 'Webhooks', icon: 'webhooks', here: under('/webhooks') },
  { href: '/metrics', label: 'Metrics', icon: 'metrics', here: under('/metrics') },
  { href: '/config', label: 'Config', icon: 'config', here: under('/config') },
];

/** The left rail (R-CN15): icon and label, icons only below 1024 px; only the pages the role may open. */
export function Nav({ role }: { role: Role }) {
  const [location] = useLocation();
  return (
    <nav className="rail" aria-label="Main">
      <ul>
        {ITEMS.filter((i) => allowed(i.href, role)).map((i) => {
          const here = i.here(location);
          return (
            <li key={i.href}>
              <Link href={i.href} className="rail-link" aria-current={here ? 'page' : undefined} title={i.label}>
                <Icon name={i.icon} />
                <span className="rail-label">{i.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
