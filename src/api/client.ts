import { holdActivity } from './activity';
import { anySignal } from './signals';

/**
 * The API client (R-CN7). Every request carries the session's
 * Authorization (a header, never the URL), credentials 'omit', cache 'no-store' and redirect
 * 'error' (a redirect is a network failure, so unreachable), and a timeout
 * from AbortSignal.timeout: 10 s for a read, 30 s for a write, none for an
 * upload. A timeout or a network failure is ApiError code 'unreachable'. A
 * 401 ends the session ('expired'). Nothing here logs.
 */

/** The error of a request: the server's error document, or one of ours. */
export class ApiError extends Error {
  readonly status: number;
  /** The server's code, or unreachable, signed-out or bad-response. */
  readonly code: string;
  readonly details: string[];
  readonly retryAfter?: number;

  constructor(status: number, code: string, message: string, details: string[] = [], retryAfter?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
  }
}

export interface ApiResult<T> {
  data: T;
  etag?: string;
  status: number;
}

export interface ApiInit {
  method?: 'GET' | 'PUT' | 'DELETE' | 'POST';
  json?: unknown;
  text?: string;
  body?: Blob;
  contentType?: string;
  ifMatch?: string;
  ifNoneMatch?: '*';
  signal?: AbortSignal;
}

export const READ_TIMEOUT_MS = 10_000;
export const WRITE_TIMEOUT_MS = 30_000;
/** The X-Requested-By value of every write: the server wants it present. */
export const REQUESTED_BY = 'open-streamer-console';

/** A sign-in's server and Authorization value: one object per sign-in. */
export interface Credential {
  /** scheme://host:port. */
  readonly base: string;
  readonly user: string;
  readonly authorization: string;
}

/**
 * What the client needs of the session. session.ts binds it once, at
 * load; the credential stays in session.ts's one `let` and is read
 * through current() for each request, never kept here.
 */
export interface SessionBinding {
  /** The signed-in credential, or null when signed out. */
  current(): Credential | null;
  /** Ends the session after a 401. */
  expired(): void;
  /**
   * After a 401 to cred: whether the same user has signed in again, in
   * another tab, so that current() is now a newer credential to try.
   */
  renewed(cred: Credential): boolean;
}

let binding: SessionBinding | null = null;

/** Called by session.ts at load. */
export function bindSession(b: SessionBinding): void {
  binding = b;
}

const signedOut = () => new ApiError(0, 'signed-out', 'You are not signed in.');
const unreachable = () => new ApiError(0, 'unreachable', "Can't reach the server.");

/** Retry-After in whole seconds, or undefined when absent or unreadable (not exposed, a date). */
export function retryAfterOf(h: string | null): number | undefined {
  return h !== null && /^\s*\d{1,9}\s*$/.test(h) ? Number(h) : undefined;
}

/** The signed-in credential, or the signed-out error. */
function credentials(): Credential {
  const cred = binding?.current() ?? null;
  if (cred === null) throw signedOut();
  return cred;
}

/**
 * A 401 to cred ends the session, unless the session has changed since
 * the request went: a late answer to an ended sign-in never ends the next.
 */
function expireIfCurrent(status: number, cred: Credential) {
  if (status !== 401 || binding === null || binding.renewed(cred)) return;
  if (binding.current() === cred) binding.expired();
}

/** The ApiError of a response that is not 2xx; a 401 to cred also ends the session. */
async function errorOf(res: Response, cred: Credential): Promise<ApiError> {
  expireIfCurrent(res.status, cred);
  const retryAfter = retryAfterOf(res.headers.get('Retry-After'));
  try {
    const doc = (await res.json()) as { error?: { code?: unknown; message?: unknown; errors?: unknown } };
    const e = doc.error;
    if (e !== undefined && typeof e.code === 'string' && typeof e.message === 'string') {
      const details = Array.isArray(e.errors) ? e.errors.filter((x): x is string => typeof x === 'string') : [];
      return new ApiError(res.status, e.code, e.message, details, retryAfter);
    }
  } catch {
    // Not the error document: described by its status below.
  }
  return new ApiError(res.status, `http_${res.status}`, `The server answered ${res.status}.`, [], retryAfter);
}

/**
 * One authorized fetch, sent once more when a 401 met a credential that
 * another tab had replaced (the server did nothing for it). A caller's
 * abort is passed on as it is; any other failure to get a response is
 * 'unreachable'.
 */
async function send(path: string, init: RequestInit, timeoutMs: number | null, caller?: AbortSignal) {
  const first = await sendOnce(path, init, timeoutMs, caller);
  if (first.res.status !== 401 || binding?.renewed(first.cred) !== true) return first;
  void first.res.body?.cancel().catch(() => {});
  return sendOnce(path, init, timeoutMs, caller);
}

async function sendOnce(path: string, init: RequestInit, timeoutMs: number | null, caller?: AbortSignal) {
  const cred = credentials();
  const headers = new Headers(init.headers);
  headers.set('Authorization', cred.authorization);
  const parts = [caller, timeoutMs === null ? undefined : AbortSignal.timeout(timeoutMs)].filter(
    (s): s is AbortSignal => s !== undefined,
  );
  const signal = parts.length === 0 ? undefined : parts.length === 1 ? parts[0] : anySignal(parts);
  let res: Response;
  try {
    res = await fetch(cred.base + path, {
      ...init,
      headers,
      credentials: 'omit',
      cache: 'no-store',
      // The API never redirects; following one could hand the Authorization to another origin (m5).
      redirect: 'error',
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (err) {
    if (caller?.aborted) throw caller.reason ?? err;
    throw unreachable();
  }
  return { res, cred };
}

function requestInit(init: ApiInit): { method: string; init: RequestInit; write: boolean } {
  const method = init.method ?? 'GET';
  const write = method !== 'GET';
  const headers = new Headers();
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    body = JSON.stringify(init.json);
    headers.set('Content-Type', init.contentType ?? 'application/json');
  } else if (init.text !== undefined) {
    body = init.text;
    headers.set('Content-Type', init.contentType ?? 'text/plain; charset=utf-8');
  } else if (init.body !== undefined) {
    body = init.body;
    headers.set('Content-Type', init.contentType ?? (init.body.type || 'application/octet-stream'));
  }
  if (init.ifMatch !== undefined) headers.set('If-Match', init.ifMatch);
  if (init.ifNoneMatch !== undefined) headers.set('If-None-Match', init.ifNoneMatch);
  if (write) headers.set('X-Requested-By', REQUESTED_BY);
  return { method, write, init: { method, headers, ...(body === undefined ? {} : { body }) } };
}

/** Reads the body of a 2xx: nothing for 204, JSON when it says so, else text. */
async function bodyOf(res: Response, caller?: AbortSignal): Promise<unknown> {
  if (res.status === 204) return undefined;
  try {
    const type = res.headers.get('Content-Type') ?? '';
    if (/[/+]json\b/.test(type)) return await res.json();
    return await res.text();
  } catch (err) {
    if (caller?.aborted) throw caller.reason ?? err;
    if (err instanceof SyntaxError)
      throw new ApiError(res.status, 'bad-response', 'The server sent a reply the console cannot read.');
    throw unreachable();
  }
}

/** A request to the signed-in server; path starts with /. */
export async function api<T>(path: string, init: ApiInit = {}): Promise<ApiResult<T>> {
  const r = requestInit(init);
  const { res, cred } = await send(path, r.init, r.write ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS, init.signal);
  if (!res.ok) throw await errorOf(res, cred);
  const data = (await bodyOf(res, init.signal)) as T;
  const etag = res.headers.get('ETag');
  return { data, status: res.status, ...(etag === null ? {} : { etag }) };
}

/** A GET whose body is binary (a thumbnail, an asset), with the read timeout. */
export async function apiBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const { res, cred } = await send(path, { method: 'GET' }, READ_TIMEOUT_MS, signal);
  if (!res.ok) throw await errorOf(res, cred);
  try {
    return await res.blob();
  } catch (err) {
    if (signal?.aborted) throw signal.reason ?? err;
    throw unreachable();
  }
}

/**
 * The live feed's request (sse.ts): no timeout, since the stream stays
 * open; the caller's signal ends it. Not 2xx is returned, not thrown, so
 * the feed can read the status; a 401 still ends the session.
 */
export async function feedRequest(path: string, signal: AbortSignal): Promise<Response> {
  const { res, cred } = await send(path, { method: 'GET', headers: { Accept: 'text/event-stream' } }, null, signal);
  expireIfCurrent(res.status, cred);
  return res;
}

/**
 * A PUT of file by XMLHttpRequest, for its upload progress (f from 0 to
 * 1), always as application/octet-stream. The browser streams the Blob
 * from disk; it is never read into memory. It has no timeout: Cancel is
 * the signal.
 */
export function uploadWithProgress(
  path: string,
  file: Blob,
  opts: { ifMatch?: string; ifNoneMatch?: '*'; onProgress(f: number): void; signal?: AbortSignal },
): Promise<ApiResult<unknown>> {
  return new Promise((resolve, reject) => {
    let cred: Credential;
    try {
      cred = credentials();
    } catch (err) {
      reject(err);
      return;
    }
    const { signal } = opts;
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    // An upload in flight counts as activity: the idle sign-out never cuts it (m8).
    let release = () => {};
    const done = () => {
      signal?.removeEventListener('abort', onAbort);
      release();
    };
    xhr.open('PUT', cred.base + path);
    xhr.withCredentials = false;
    xhr.setRequestHeader('Authorization', cred.authorization);
    xhr.setRequestHeader('X-Requested-By', REQUESTED_BY);
    // Both upload routes (assets, VOD files) take raw bytes as
    // application/octet-stream and answer 415 to anything else, so a picked
    // file's own type (image/png, video/mp4) is never sent.
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    if (opts.ifMatch !== undefined) xhr.setRequestHeader('If-Match', opts.ifMatch);
    if (opts.ifNoneMatch !== undefined) xhr.setRequestHeader('If-None-Match', opts.ifNoneMatch);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) opts.onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      done();
      const headers = new Headers();
      for (const name of ['Content-Type', 'Retry-After', 'ETag']) {
        const v = xhr.getResponseHeader(name);
        if (v !== null) headers.set(name, v);
      }
      const status = xhr.status;
      const res = new Response(status === 204 ? null : xhr.responseText, { status, headers });
      if (!res.ok) {
        errorOf(res, cred).then(reject, reject);
        return;
      }
      opts.onProgress(1);
      bodyOf(res).then((data) => {
        const etag = headers.get('ETag');
        resolve({ data, status, ...(etag === null ? {} : { etag }) });
      }, reject);
    };
    xhr.onerror = () => {
      done();
      reject(unreachable());
    };
    xhr.onabort = () => {
      done();
      reject(signal?.reason ?? new DOMException('The upload was cancelled.', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort);
    release = holdActivity();
    xhr.send(file);
  });
}
