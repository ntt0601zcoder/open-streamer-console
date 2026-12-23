import type { QueryClient } from '@tanstack/react-query';
import { ApiError, api } from '../../api/client';
import type { Policy, PolicyPut } from '../../api/contract';
import { invalidate, keyOf, type QueryKeyTail, queryClient } from '../../api/queries';
import { currentSession } from '../../api/session';

/**
 * A playback policy's writes (contract C): PUT and DELETE with If-Match.
 * Each marks the policy reads stale, so the pages show what the server now
 * holds. The token secret is only ever sent, never kept here or logged.
 */

/** The API path of the policy named code. */
export const policyPath = (code: string) => `/api/v1/policies/${encodeURIComponent(code)}`;

const ownReads = (code: string): QueryKeyTail[] => [
  ['policy', code],
  ['policy-status', code],
];

/** Marks the list and code's own reads stale, and reads again those on the page. */
export async function refreshPolicy(code: string, client: QueryClient = queryClient): Promise<void> {
  await Promise.all([['policies'], ...ownReads(code)].map((t) => invalidate(t, client)));
}

/**
 * After a policy is gone: reads the list again and marks code's own reads
 * stale without a refetch, as its page is about to leave for the list.
 */
export async function forgetPolicy(code: string, client: QueryClient = queryClient): Promise<void> {
  const s = currentSession();
  if (s === null) return;
  await Promise.all([
    invalidate(['policies'], client),
    ...ownReads(code).map((t) => client.invalidateQueries({ queryKey: keyOf(s, t), refetchType: 'none' })),
  ]);
}

/** PUT p with If-Match etag when given (none for a create); invalidates the policy reads. */
export async function putPolicy(
  p: Policy,
  etag: string | undefined,
  client: QueryClient = queryClient,
): Promise<{ result: PolicyPut; etag?: string }> {
  const r = await api<PolicyPut>(policyPath(p.code), {
    method: 'PUT',
    json: p,
    ...(etag === undefined ? {} : { ifMatch: etag }),
  });
  await refreshPolicy(p.code, client);
  return { result: r.data, ...(r.etag === undefined ? {} : { etag: r.etag }) };
}

/** DELETE with If-Match etag; invalidates the policy reads. */
export async function deletePolicy(
  code: string,
  etag: string | undefined,
  client: QueryClient = queryClient,
): Promise<void> {
  await api(policyPath(code), { method: 'DELETE', ...(etag === undefined ? {} : { ifMatch: etag }) });
  await forgetPolicy(code, client);
}

/** Whether a and b hold the same fields, whatever their order. */
function samePolicy(a: Policy, b: Policy): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Policy)[]);
  return [...keys].every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

/**
 * The ETag of the policy shown as seen, for a caller that has none: the
 * list carries no ETags. It reads the policy and throws the server's own
 * 412 when it is no longer what was shown.
 */
export async function tagOf(seen: Policy): Promise<string | undefined> {
  const r = await api<Policy>(policyPath(seen.code));
  if (!samePolicy(seen, r.data))
    throw new ApiError(412, 'precondition_failed', 'The policy changed since it was read.');
  return r.etag;
}

/**
 * The streams and templates a 409 policy_in_use names ("stream cam1",
 * "template cams"), or null for any other error. The server names at most
 * 100, streams first, and counts the rest in a last line ("and 52 more").
 */
export function inUseOf(err: unknown): { streams: string[]; templates: string[]; more: number } | null {
  if (!(err instanceof ApiError) || err.code !== 'policy_in_use') return null;
  const named = (kind: string) => err.details.filter((d) => d.startsWith(kind)).map((d) => d.slice(kind.length));
  const more = Number(/^and (\d+) more$/.exec(err.details.at(-1) ?? '')?.[1] ?? 0);
  return { streams: named('stream '), templates: named('template '), more };
}

/** The toast of each applied value of a save. */
export const APPLIED_TEXT: Record<PolicyPut['applied'], (code: string) => string> = {
  created: (code) => `Created policy ${code}.`,
  updated: (code) => `Saved policy ${code}.`,
  unchanged: (code) => `Nothing changed in policy ${code}.`,
};
