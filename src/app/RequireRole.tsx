import { type ReactNode, useLayoutEffect } from 'react';
import { useLocation, useSearch } from 'wouter';
import { useSession } from '../api/queries';
import type { Role } from '../api/session';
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

/** Signed out: keeps the current route, its hash query too, and goes to /login (R-CN7). */
export function ToLogin() {
  const [location, navigate] = useLocation();
  const search = useSearch();
  useLayoutEffect(() => {
    keepRoute(search === '' ? location : `${location}?${search}`);
    navigate('/login', { replace: true });
  }, [location, search, navigate]);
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
