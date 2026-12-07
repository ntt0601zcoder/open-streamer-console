import { type ReactNode, useLayoutEffect } from 'react';
import { useLocation } from 'wouter';
import { useSession } from '../api/queries';
import type { Role } from '../api/session';
import { keepRoute, takeKeptRoute } from './kept';
import { allowed, landingFor } from './routes';

/** Replaces the location with to (no history entry). */
export function Go({ to }: { to: string }) {
  const [, navigate] = useLocation();
  useLayoutEffect(() => {
    navigate(to, { replace: true });
  }, [to, navigate]);
  return null;
}

/** Signed out: keeps the current route and goes to /login (R-CN7). */
export function ToLogin() {
  const [location, navigate] = useLocation();
  useLayoutEffect(() => {
    keepRoute(location);
    navigate('/login', { replace: true });
  }, [location, navigate]);
  return null;
}

/** After sign-in: the kept route if this role may open it, else the role's landing page. */
export function GoAfterSignIn({ role }: { role: Role }) {
  const [, navigate] = useLocation();
  useLayoutEffect(() => {
    const kept = takeKeptRoute();
    navigate(kept !== null && allowed(kept, role) ? kept : landingFor(role), { replace: true });
  }, [role, navigate]);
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
