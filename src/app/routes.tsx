import type { ReactNode } from 'react';
import type { Role } from '../api/session';
import { Assets } from '../pages/Assets';
import { Config } from '../pages/Config';
import { Dashboard } from '../pages/Dashboard';
import { Dvr } from '../pages/Dvr';
import { DvrIndex } from '../pages/DvrIndex';
import { Events } from '../pages/Events';
import { Metrics } from '../pages/Metrics';
import { Policies } from '../pages/Policies';
import { PolicyDetail } from '../pages/PolicyDetail';
import { PolicyEdit } from '../pages/PolicyEdit';
import { Sessions } from '../pages/Sessions';
import { StreamDetail } from '../pages/StreamDetail';
import { StreamEdit } from '../pages/StreamEdit';
import { StreamNew } from '../pages/StreamNew';
import { Streams } from '../pages/Streams';
import { Tokens } from '../pages/Tokens';
import { Vod } from '../pages/Vod';
import { Webhooks } from '../pages/Webhooks';

/**
 * The route table (R-CN8, R-CN14): hash paths, the roles that may open
 * each, the page title and the page. `new` is a valid stream name and a
 * valid policy code, hence /new-stream and /new-policy. /login is outside the table: it is the one page with no
 * session. Anyone whose role a route does not list goes to their landing
 * page (RequireRole).
 */
export type Params = Record<string, string | undefined>;

export interface RouteDef {
  path: string;
  roles: readonly Role[];
  title(p: Params): string;
  render(p: Params): ReactNode;
}

const VE: readonly Role[] = ['viewer', 'editor'];
const req = (p: Params, k: string) => p[k] ?? '';

export const ROUTES: readonly RouteDef[] = [
  { path: '/', roles: VE, title: () => 'Dashboard', render: () => <Dashboard /> },
  { path: '/streams', roles: VE, title: () => 'Streams', render: () => <Streams /> },
  {
    path: '/streams/:name',
    roles: VE,
    title: (p) => req(p, 'name'),
    render: (p) => <StreamDetail key={req(p, 'name')} name={req(p, 'name')} />,
  },
  {
    path: '/streams/:name/edit',
    roles: ['editor'],
    title: (p) => `Edit ${req(p, 'name')}`,
    render: (p) => <StreamEdit key={req(p, 'name')} name={req(p, 'name')} />,
  },
  { path: '/new-stream', roles: ['editor'], title: () => 'New stream', render: () => <StreamNew /> },
  { path: '/sessions', roles: VE, title: () => 'Sessions', render: () => <Sessions /> },
  { path: '/dvr', roles: VE, title: () => 'DVR', render: () => <DvrIndex /> },
  {
    path: '/dvr/:name',
    roles: VE,
    title: (p) => `${req(p, 'name')} DVR`,
    render: (p) => <Dvr key={req(p, 'name')} name={req(p, 'name')} />,
  },
  { path: '/tokens', roles: ['editor', 'token'], title: () => 'Tokens', render: () => <Tokens /> },
  { path: '/policies', roles: VE, title: () => 'Playback policies', render: () => <Policies /> },
  {
    path: '/policies/:code',
    roles: VE,
    title: (p) => req(p, 'code'),
    render: (p) => <PolicyDetail key={req(p, 'code')} code={req(p, 'code')} />,
  },
  {
    path: '/policies/:code/edit',
    roles: ['editor'],
    title: (p) => `Edit ${req(p, 'code')}`,
    render: (p) => <PolicyEdit key={req(p, 'code')} code={req(p, 'code')} />,
  },
  { path: '/new-policy', roles: ['editor'], title: () => 'New policy', render: () => <PolicyEdit /> },
  { path: '/assets', roles: VE, title: () => 'Assets', render: () => <Assets /> },
  {
    path: '/vod/:mount?/*?',
    roles: VE,
    title: () => 'VOD',
    render: (p) => {
      const props: { mount?: string; path?: string } = {};
      if (p.mount !== undefined) props.mount = p.mount;
      if (p['*'] !== undefined) props.path = p['*'];
      return <Vod {...props} />;
    },
  },
  { path: '/config', roles: ['editor'], title: () => 'Config', render: () => <Config /> },
  { path: '/events', roles: VE, title: () => 'Events', render: () => <Events /> },
  { path: '/webhooks', roles: VE, title: () => 'Webhooks', render: () => <Webhooks /> },
  { path: '/metrics', roles: VE, title: () => 'Metrics', render: () => <Metrics /> },
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A route pattern as a regular expression: literal segments, `:name`,
 * `:name?`, `*` and `*?`, the subset of wouter's syntax the table uses.
 */
function compile(pattern: string): { re: RegExp; keys: string[] } {
  const keys: string[] = [];
  let src = '';
  for (const seg of pattern.split('/').filter((s) => s !== '')) {
    if (seg === '*' || seg === '*?') {
      keys.push('*');
      src += seg === '*?' ? '(?:/(.*))?' : '/(.*)';
    } else if (seg.startsWith(':')) {
      const optional = seg.endsWith('?');
      keys.push(seg.slice(1, optional ? -1 : undefined));
      src += optional ? '(?:/([^/]+))?' : '/([^/]+)';
    } else {
      src += `/${escapeRe(seg)}`;
    }
  }
  return { re: new RegExp(`^${src}/?$`), keys };
}

const COMPILED = ROUTES.map((r) => ({ route: r, ...compile(r.path) }));

/** The route that path opens and its parameters, or null for no route. A ?query is ignored. */
export function matchPath(path: string): { route: RouteDef; params: Params } | null {
  const at = path.indexOf('?');
  const bare = at < 0 ? path : path.slice(0, at);
  for (const c of COMPILED) {
    const m = c.re.exec(bare);
    if (m === null) continue;
    const params: Params = {};
    c.keys.forEach((k, i) => {
      const v = m[i + 1];
      if (v !== undefined) params[k] = v;
    });
    return { route: c.route, params };
  }
  return null;
}

/** Whether role may open path. */
export function allowed(path: string, role: Role): boolean {
  return matchPath(path)?.route.roles.includes(role) ?? false;
}

/** Where a role lands after sign-in and when a route refuses it: / for viewers and editors, /tokens for token users. */
export function landingFor(role: Role): string {
  return role === 'token' ? '/tokens' : '/';
}
