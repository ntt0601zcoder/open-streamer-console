import type { Policy, PolicyStatus } from '../api/contract';
import { MASK } from '../lib/redact';
import { headerOf, json, mockFetch } from './http';
import { policyStatus } from './v201';

export interface PolicyServer {
  policies: Policy[];
  /** The status of each code; policyStatus(code) for one it lacks. */
  status: Record<string, PolicyStatus>;
  etag: string;
  /** Answers the next DELETE; 204, and the policy gone, without one. */
  deleteAnswer: Response | null;
  /** Answers each PUT in turn, before one is stored (a promise holds it open); a stored PUT moves etag on, as a write elsewhere does. */
  putAnswers: (Response | Promise<Response>)[];
  /** Answers each read of one policy in turn (a promise holds it open), before the stored one does. */
  getAnswers: (Response | Promise<Response>)[];
  /** Answers every status read, in place of status; the default without one. */
  statusAnswer: (() => Response) | null;
  /** body is a PUT's JSON. */
  calls: { method: string; path: string; ifMatch: string | null; body?: Policy }[];
}

/** An error document, as the server writes one. */
export const refusal = (status: number, code: string, message: string, errors: string[] = []) =>
  json(status, { error: { code, message, errors } });

/** What a v2.0.0 server answers on a route it lacks: a plain-text 404. */
export const noRoute = () =>
  new Response('404 page not found\n', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/** A fake API of the policy routes (and the config's reload); mutate the returned state to change what it serves. */
export function policyServer(o: Partial<Omit<PolicyServer, 'calls'>> = {}): PolicyServer {
  const st: PolicyServer = {
    policies: [],
    status: {},
    etag: '"p1"',
    deleteAnswer: null,
    putAnswers: [],
    getAnswers: [],
    statusAnswer: null,
    calls: [],
    ...o,
  };
  let writes = 1;
  const notFound = () => refusal(404, 'not_found', 'no such policy');
  mockFetch((url, init) => {
    const path = new URL(url).pathname;
    const method = init.method ?? 'GET';
    const body = method === 'PUT' ? { body: JSON.parse(String(init.body)) as Policy } : {};
    st.calls.push({ method, path, ifMatch: headerOf(init, 'If-Match'), ...body });
    if (path === '/api/v1/reload' && method === 'POST') return json(200, {});
    if (path === '/api/v1/policies') return json(200, { policies: st.policies });
    const m = /^\/api\/v1\/policies\/([^/]+)(\/status)?$/.exec(path);
    const code = decodeURIComponent(m?.[1] ?? '');
    if (method === 'DELETE' && st.deleteAnswer !== null) return st.deleteAnswer;
    const p = st.policies.find((x) => x.code === code);
    if (method === 'PUT') {
      const next = st.putAnswers.shift();
      if (next !== undefined) return next;
      const sent = JSON.parse(String(init.body)) as Policy;
      // The secret is write-only: every answer has the mask.
      const kept = sent.token_secret === undefined ? sent : { ...sent, token_secret: MASK };
      st.policies = [...st.policies.filter((x) => x !== p), kept];
      st.etag = `"p${++writes}"`;
      const applied = p === undefined ? 'created' : 'updated';
      return json(p === undefined ? 201 : 200, { policy: kept, applied }, { ETag: st.etag });
    }
    const read = method === 'GET' && m !== null && m[2] === undefined ? st.getAnswers.shift() : undefined;
    if (read !== undefined) return read;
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
