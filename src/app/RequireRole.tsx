import { type ReactNode, useLayoutEffect } from 'react';
import { useLocation } from 'wouter';
import { useSession } from '../api/queries';
import type { Role } from '../api/session';
import { splitHash } from './hashLocation';
import { keepRoute, keptRouteFor } from './kept';
import { allowed, landingFor } from './routes';

/** Replaces the location with to (no history entry). */
export function Go({ to }: { to: string }) {
  const [, navigate] = useLocation();
  useLayoutEffect(() => {
    navigate(to, { replace: true });
  }, [to, navigate]);
  return null;
}

/**
 * Signed out: keeps the current route, its hash query too, and goes to
 * /login (R-CN7). It listens to the hash itself: on the first render the
 * router's hooks subscribe only after this effect, and an address that
 * changes back in between (a link right after a load) would look
 * unchanged to them and leave a blank page.
 */
export function ToLogin() {
  const [, navigate] = useLocation();
  useLayoutEffect(() => {
    const go = () => {
      const [path, query] = splitHash(location.hash);
      if (path === '/login') return;
      keepRoute(query === '' ? path : `${path}?${query}`);
      navigate('/login', { replace: true });
    };
    go();
    addEventListener('hashchange', go);
    return () => removeEventListener('hashchange', go);
  }, [navigate]);
  return null;
}

/**
 * After sign-in: the route kept on this server if this role may open it,
 * else the role's landing page. It only reads the kept route, so a second
 * run of the effect (StrictMode) goes to the same place; the shell clears
 * it when it mounts.
 */
export function GoAfterSignIn({ role, server }: { role: Role; server: string }) {
  const [, navigate] = useLocation();
  useLayoutEffect(() => {
    const kept = keptRouteFor(server);
    // allowed() judges the path alone (matchPath ignores ?…); the app's navigate
    // (navigateHash) keeps the query inside the hash, so a deep link's filter survives.
    navigate(kept !== null && allowed(kept, role) ? kept : landingFor(role), { replace: true });
  }, [role, server, navigate]);
  return null;
}

/**
 * Renders children for a signed-in user whose role is in roles (R-CN8).
 * Signed out goes to /login keeping the route; any other role goes to its
 * landing page.
 */
export function RequireRole({ roles, children }: { roles: readonly Role[]; children: ReactNode }) {
  const s = useSession();
  if (s === null) return <ToLogin />;
  if (!roles.includes(s.role)) return <Go to={landingFor(s.role)} />;
  return children;
}
