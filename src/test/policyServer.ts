import type { Policy, PolicyStatus } from '../api/contract';
import { headerOf, json, mockFetch } from './http';
import { policyStatus } from './v201';

export interface PolicyServer {
  policies: Policy[];
  /** The status of each code; policyStatus(code) for one it lacks. */
  status: Record<string, PolicyStatus>;
  etag: string;
  /** Answers the next DELETE; 204, and the policy gone, without one. */
  deleteAnswer: Response | null;
  /** Answers every status read, in place of status; the default without one. */
  statusAnswer: (() => Response) | null;
  calls: { method: string; path: string; ifMatch: string | null }[];
}

/** An error document, as the server writes one. */
export const refusal = (status: number, code: string, message: string, errors: string[] = []) =>
  json(status, { error: { code, message, errors } });

/** What a v2.0.0 server answers on a route it lacks: a plain-text 404. */
export const noRoute = () =>
  new Response('404 page not found\n', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/** A fake API of the policy routes; mutate the returned state to change what it serves. */
export function policyServer(o: Partial<Omit<PolicyServer, 'calls'>> = {}): PolicyServer {
  const st: PolicyServer = {
    policies: [],
    status: {},
    etag: '"p1"',
    deleteAnswer: null,
    statusAnswer: null,
    calls: [],
    ...o,
  };
  const notFound = () => refusal(404, 'not_found', 'no such policy');
  mockFetch((url, init) => {
    const path = new URL(url).pathname;
    const method = init.method ?? 'GET';
    st.calls.push({ method, path, ifMatch: headerOf(init, 'If-Match') });
    if (path === '/api/v1/policies') return json(200, { policies: st.policies });
    const m = /^\/api\/v1\/policies\/([^/]+)(\/status)?$/.exec(path);
    const code = decodeURIComponent(m?.[1] ?? '');
    if (method === 'DELETE' && st.deleteAnswer !== null) return st.deleteAnswer;
    const p = st.policies.find((x) => x.code === code);
    if (p === undefined) return notFound();
    if (m?.[2] !== undefined && st.statusAnswer !== null) return st.statusAnswer();
    if (m?.[2] !== undefined) return json(200, st.status[code] ?? policyStatus(code));
    if (method === 'DELETE') {
      st.policies = st.policies.filter((x) => x !== p);
      return new Response(null, { status: 204 });
    }
    return json(200, p, { ETag: st.etag });
  });
  return st;
}
