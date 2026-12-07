import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hangUntilAborted, headerOf, json, mockFetch, SERVER, signInForTest } from '../test/http';
import { installXhr } from '../test/xhr';
import { activityHeld } from './activity';
import { ApiError, api, apiBlob, feedRequest, retryAfterOf, uploadWithProgress } from './client';
import { currentSession, onSession, signOut } from './session';

beforeEach(async () => {
  await signInForTest();
});

afterEach(() => {
  signOut('user');
});

async function apiError(p: Promise<unknown>): Promise<ApiError> {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(ApiError);
  return e as ApiError;
}

describe('api', () => {
  it('sends the session credential, omit, no-store, to the server base', async () => {
    const { calls } = mockFetch(() => json(200, { streams: [], runtime: [] }));
    const r = await api<{ streams: unknown[] }>('/api/v1/streams');
    expect(r).toEqual({ data: { streams: [], runtime: [] }, status: 200 });
    const c = calls[0];
    expect(c?.url).toBe('http://10.0.0.5:8081/api/v1/streams');
    expect(headerOf(c?.init ?? {}, 'Authorization')).toBe(`Basic ${btoa('alice:correct horse')}`);
    expect(c?.init.credentials).toBe('omit');
    expect(c?.init.cache).toBe('no-store');
    expect(c?.init.redirect).toBe('error');
    expect(c?.init.method).toBe('GET');
  });

  it('never follows a redirect: the browser fails it, and that is unreachable (m5)', async () => {
    // What fetch does with redirect 'error' when the server answers 30x.
    const { calls } = mockFetch((_url, init) => {
      if (init.redirect === 'error') throw new TypeError('Failed to fetch');
      return json(200, {});
    });
    await expect(api('/api/v1/streams', { method: 'PUT', json: {} })).rejects.toMatchObject({ code: 'unreachable' });
    expect(calls[0]?.init.redirect).toBe('error');
    await feedRequest('/api/v1/events', new AbortController().signal).catch(() => {});
    expect(calls[1]?.init.redirect).toBe('error');
  });

  it('parses errors of the form {error:{code,message,errors}}', async () => {
    mockFetch(() =>
      json(
        422,
        { error: { code: 'invalid', message: 'the document is not valid', errors: ['inputs[0].url: bad', 7] } },
        { 'Retry-After': '3' },
      ),
    );
    const e = await apiError(api('/api/v1/streams/a', { method: 'PUT', json: {} }));
    expect(e.status).toBe(422);
    expect(e.code).toBe('invalid');
    expect(e.message).toBe('the document is not valid');
    expect(e.details).toEqual(['inputs[0].url: bad']);
    expect(e.retryAfter).toBe(3);

    mockFetch(() => new Response('oops', { status: 502 }));
    const e2 = await apiError(api('/api/v1/streams'));
    expect(e2).toMatchObject({ status: 502, code: 'http_502', message: 'The server answered 502.', details: [] });
    expect(e2.retryAfter).toBeUndefined();
  });

  it('returns the ETag and sends If-Match and If-None-Match', async () => {
    const { calls } = mockFetch(() => json(200, { name: 'a' }, { ETag: '"abc"' }));
    const r = await api('/api/v1/streams/a');
    expect(r.etag).toBe('"abc"');
    await api('/api/v1/streams/a', { method: 'PUT', json: { name: 'a' }, ifMatch: '"abc"' });
    expect(headerOf(calls[1]?.init ?? {}, 'If-Match')).toBe('"abc"');
    expect(headerOf(calls[1]?.init ?? {}, 'Content-Type')).toBe('application/json');
    expect(calls[1]?.init.body).toBe('{"name":"a"}');
    await api('/api/v1/assets/x.png', {
      method: 'PUT',
      body: new Blob(['x'], { type: 'image/png' }),
      ifNoneMatch: '*',
    });
    expect(headerOf(calls[2]?.init ?? {}, 'If-None-Match')).toBe('*');
    expect(headerOf(calls[2]?.init ?? {}, 'Content-Type')).toBe('image/png');
    await api('/api/v1/config', { method: 'PUT', text: 'a: 1\n', contentType: 'application/yaml' });
    expect(headerOf(calls[3]?.init ?? {}, 'Content-Type')).toBe('application/yaml');
    expect(headerOf(calls[0]?.init ?? {}, 'If-Match')).toBeNull();
    expect(headerOf(calls[0]?.init ?? {}, 'Content-Type')).toBeNull();
  });

  it('reads text and 204 bodies', async () => {
    mockFetch((url) =>
      url.endsWith('/config')
        ? new Response('a: 1\n', { status: 200, headers: { 'Content-Type': 'application/yaml', ETag: '"c"' } })
        : new Response(null, { status: 204 }),
    );
    expect(await api('/api/v1/config')).toEqual({ data: 'a: 1\n', etag: '"c"', status: 200 });
    expect(await api('/api/v1/streams/a', { method: 'DELETE' })).toEqual({ data: undefined, status: 204 });
  });

  it('a 200 whose JSON is broken is bad-response', async () => {
    mockFetch(() => new Response('{', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    expect((await apiError(api('/api/v1/streams'))).code).toBe('bad-response');
  });

  it('sends X-Requested-By on PUT, DELETE and POST only', async () => {
    const { calls } = mockFetch(() => json(200, {}));
    for (const method of ['GET', 'PUT', 'DELETE', 'POST'] as const) await api('/api/v1/x', { method });
    expect(calls.map((c) => headerOf(c.init, 'X-Requested-By'))).toEqual([
      null,
      'open-streamer-console',
      'open-streamer-console',
      'open-streamer-console',
    ]);
  });

  it('a 401 mid-session signs out with expired', async () => {
    const reasons: unknown[] = [];
    const off = onSession((_s, r) => reasons.push(r));
    mockFetch(() => json(401, { error: { code: 'unauthorized', message: 'credentials required' } }));
    const e = await apiError(api('/api/v1/streams'));
    expect(e.status).toBe(401);
    expect(currentSession()).toBeNull();
    expect(reasons).toEqual(['expired']);
    off();
  });

  it('a late 401 from a session that has ended does not end the next one', async () => {
    let answer: (r: Response) => void = () => {};
    mockFetch(() => new Promise<Response>((r) => (answer = r)));
    const p = apiError(api('/api/v1/streams'));
    await Promise.resolve();
    signOut('switch');
    const next = await signInForTest({ ...SERVER, url: 'http://10.0.0.6:8081' });
    answer(json(401, {}));
    expect((await p).status).toBe(401);
    expect(currentSession()).toBe(next);
  });

  it('a read times out at 10 s, a write at 30 s, an upload never', async () => {
    const timeouts: AbortController[] = [];
    const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const c = new AbortController();
      timeouts.push(c);
      return c.signal;
    });
    mockFetch((_url, init) => hangUntilAborted(init));

    const read = apiError(api('/api/v1/streams'));
    await Promise.resolve();
    expect(spy).toHaveBeenLastCalledWith(10_000);
    timeouts[0]?.abort(new DOMException('t', 'TimeoutError'));
    expect((await read).code).toBe('unreachable');

    const write = apiError(api('/api/v1/streams/a', { method: 'PUT', json: {} }));
    await Promise.resolve();
    expect(spy).toHaveBeenLastCalledWith(30_000);
    timeouts[1]?.abort(new DOMException('t', 'TimeoutError'));
    const e = await write;
    expect(e).toMatchObject({ status: 0, code: 'unreachable', message: "Can't reach the server." });

    const blob = apiError(apiBlob('/api/v1/streams/a/thumbnail.jpg'));
    await Promise.resolve();
    expect(spy).toHaveBeenLastCalledWith(10_000);
    timeouts[2]?.abort(new DOMException('t', 'TimeoutError'));
    expect((await blob).code).toBe('unreachable');

    spy.mockClear();
    const xhr = installXhr();
    const up = uploadWithProgress('/api/v1/vod/m/files/a.ts', new Blob(['x']), { onProgress: () => {} });
    xhr.last().respond(201, '{"path":"a.ts"}', { 'Content-Type': 'application/json' });
    await up;
    expect(spy).not.toHaveBeenCalled();
    expect(xhr.last().timeout).toBe(0);
  });

  it('a caller abort is passed on as it is, combined with the timeout', async () => {
    mockFetch((_url, init) => hangUntilAborted(init));
    const ac = new AbortController();
    const p = api('/api/v1/streams', { signal: ac.signal }).catch((x: unknown) => x);
    await Promise.resolve();
    const reason = new DOMException('gone', 'AbortError');
    ac.abort(reason);
    expect(await p).toBe(reason);
  });

  it('no setTimeout aborts a request', async () => {
    const st = vi.spyOn(globalThis, 'setTimeout');
    const sw = vi.spyOn(window, 'setTimeout');
    mockFetch(() => json(200, {}));
    await api('/api/v1/streams');
    await api('/api/v1/streams/a', { method: 'PUT', json: {}, signal: new AbortController().signal });
    await apiBlob('/api/v1/x').catch(() => {});
    expect(st).not.toHaveBeenCalled();
    expect(sw).not.toHaveBeenCalled();
  });

  it('refuses to send when signed out', async () => {
    signOut('user');
    const { calls } = mockFetch(() => json(200, {}));
    expect((await apiError(api('/api/v1/streams'))).code).toBe('signed-out');
    expect((await apiError(apiBlob('/api/v1/x'))).code).toBe('signed-out');
    await expect(uploadWithProgress('/api/v1/x', new Blob(['x']), { onProgress: () => {} })).rejects.toMatchObject({
      code: 'signed-out',
    });
    expect(calls).toHaveLength(0);
  });
});

describe('apiBlob', () => {
  it('returns the body as a Blob, and errors as ApiError', async () => {
    mockFetch((url) =>
      url.endsWith('ok.jpg')
        ? new Response('jpg', { status: 200, headers: { 'Content-Type': 'image/jpeg' } })
        : json(404, { error: { code: 'not_found', message: 'not found' } }),
    );
    const b = await apiBlob('/api/v1/streams/a/ok.jpg');
    expect(await b.text()).toBe('jpg');
    expect((await apiError(apiBlob('/api/v1/streams/a/no.jpg'))).code).toBe('not_found');
  });
});

describe('feedRequest', () => {
  it('has no timeout, returns any status, and signs out on 401', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout');
    const { calls } = mockFetch(() => json(503, {}));
    const res = await feedRequest('/api/v1/events', new AbortController().signal);
    expect(res.status).toBe(503);
    expect(spy).not.toHaveBeenCalled();
    expect(headerOf(calls[0]?.init ?? {}, 'Accept')).toBe('text/event-stream');
    mockFetch(() => json(401, {}));
    await feedRequest('/api/v1/events', new AbortController().signal);
    expect(currentSession()).toBeNull();
  });
});

describe('retryAfterOf', () => {
  it('reads whole seconds only', () => {
    expect(retryAfterOf('5')).toBe(5);
    expect(retryAfterOf(null)).toBeUndefined();
    expect(retryAfterOf('soon')).toBeUndefined();
    expect(retryAfterOf('1.5')).toBeUndefined();
  });
});

describe('uploadWithProgress', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('PUTs with the credential, X-Requested-By and application/octet-stream whatever the Blob says, reports progress and returns the ETag', async () => {
    const xhr = installXhr();
    const seen: number[] = [];
    const file = new Blob(['abc'], { type: 'video/mp2t' });
    const p = uploadWithProgress('/api/v1/vod/m/files/a.ts', file, {
      ifNoneMatch: '*',
      onProgress: (f) => seen.push(f),
    });
    const x = xhr.last();
    expect(x.method).toBe('PUT');
    expect(x.url).toBe('http://10.0.0.5:8081/api/v1/vod/m/files/a.ts');
    expect(x.withCredentials).toBe(false);
    expect(x.headers).toEqual({
      Authorization: `Basic ${btoa('alice:correct horse')}`,
      'X-Requested-By': 'open-streamer-console',
      // The server's upload routes take only octet-stream: a picked file's own type would be a 415.
      'Content-Type': 'application/octet-stream',
      'If-None-Match': '*',
    });
    expect(x.body).toBe(file);
    x.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 });
    x.upload.onprogress?.({ lengthComputable: false, loaded: 2, total: 0 });
    x.respond(201, '{"path":"a.ts"}', { 'Content-Type': 'application/json', ETag: '"e1"' });
    expect(await p).toEqual({ data: { path: 'a.ts' }, status: 201, etag: '"e1"' });
    expect(seen).toEqual([0.25, 1]);
  });

  it('sends If-Match, and maps errors, 401 and network failure', async () => {
    const xhr = installXhr();
    const p = uploadWithProgress('/api/v1/assets/a.png', new Blob(['x']), { ifMatch: '"e"', onProgress: () => {} });
    expect(xhr.last().headers['If-Match']).toBe('"e"');
    expect(xhr.last().headers['Content-Type']).toBe('application/octet-stream');
    xhr.last().respond(412, '{"error":{"code":"precondition_failed","message":"changed"}}', {
      'Content-Type': 'application/json',
    });
    expect(await apiError(p)).toMatchObject({ status: 412, code: 'precondition_failed' });

    const p2 = uploadWithProgress('/api/v1/assets/a.png', new Blob(['x']), { onProgress: () => {} });
    xhr.last().onerror?.();
    expect((await apiError(p2)).code).toBe('unreachable');

    const p3 = uploadWithProgress('/api/v1/assets/a.png', new Blob(['x']), { onProgress: () => {} });
    xhr.last().respond(401, '');
    expect((await apiError(p3)).status).toBe(401);
    expect(currentSession()).toBeNull();
  });

  it('is cancelled by its signal', async () => {
    const xhr = installXhr();
    const ac = new AbortController();
    const p = uploadWithProgress('/api/v1/assets/a.png', new Blob(['x']), { signal: ac.signal, onProgress: () => {} });
    const reason = new DOMException('cancel', 'AbortError');
    ac.abort(reason);
    expect(xhr.last().aborted).toBe(true);
    await expect(p).rejects.toBe(reason);

    const done = new AbortController();
    done.abort('already');
    await expect(
      uploadWithProgress('/api/v1/assets/a.png', new Blob(['x']), { signal: done.signal, onProgress: () => {} }),
    ).rejects.toBe('already');
    expect(SERVER.url).toBe('http://10.0.0.5:8081');
  });

  it('holds activity while it runs, whatever way it ends (m8)', async () => {
    const xhr = installXhr();
    expect(activityHeld()).toBe(false);
    const ok = uploadWithProgress('/api/v1/assets/a.png', new Blob(['x']), { onProgress: () => {} });
    expect(activityHeld()).toBe(true);
    xhr.last().respond(201, '{}', { 'Content-Type': 'application/json' });
    await ok;
    expect(activityHeld()).toBe(false);

    const failed = uploadWithProgress('/api/v1/assets/a.png', new Blob(['x']), { onProgress: () => {} });
    expect(activityHeld()).toBe(true);
    xhr.last().onerror?.();
    await expect(failed).rejects.toMatchObject({ code: 'unreachable' });
    expect(activityHeld()).toBe(false);

    const ac = new AbortController();
    const cut = uploadWithProgress('/api/v1/assets/a.png', new Blob(['x']), {
      signal: ac.signal,
      onProgress: () => {},
    });
    expect(activityHeld()).toBe(true);
    ac.abort(new DOMException('cancel', 'AbortError'));
    await expect(cut).rejects.toMatchObject({ name: 'AbortError' });
    expect(activityHeld()).toBe(false);
  });
});
