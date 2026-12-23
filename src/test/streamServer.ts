import type { Policy } from '../api/contract';
import type { AssetList, Status, Stream } from '../api/queries';
import { MASK, redactTyped } from '../lib/redact';
import { headerOf, json, mockFetch } from './http';
import { status } from './streams';

/** cam1 as stored: it names template cams and writes only its inputs. */
export const RAW: Stream = { name: 'cam1', template: 'cams', inputs: [{ url: 'rtsp://cam.example/1' }] };

/** cam1 as it runs: cams gives it protected outputs, a DVR and a thumbnail. */
export const RESOLVED: Stream = {
  name: 'cam1',
  template: 'cams',
  inputs: [{ url: 'rtsp://cam.example/1' }],
  outputs: { hls: true, srt: true, play_auth: true, srt_passphrase: 'xxxxx' },
  dvr: { retention_hours: 24 },
  thumbnail: { interval_sec: 10 },
};

export interface Put {
  path: string;
  body: Stream;
  ifMatch: string | null;
}

export interface FakeServer {
  raw: Stream | null;
  resolved: Stream | null;
  status: Status | null;
  etag: string;
  /** Answers the next PUTs, in order; then 200 with applied 'outputs'. */
  putAnswers: Response[];
  /** The publish sessions of the stream. */
  publishers: string[];
  puts: Put[];
  calls: { method: string; path: string; ifMatch: string | null }[];
  /** Stores a saved body masked, as the server answers it (passphrase, header values, push keys), and resolves it. */
  maskOnSave?: boolean;
  /** true answers GET /api/v1/policies as a server older than v2.0.1: a plain-text 404. */
  old?: boolean;
  /** GET /api/v1/policies: the list, or the answer (a 500). */
  policies: Policy[] | (() => Response);
  /** GET /api/v1/assets: the list, or the answer (409 assets_off, a 500). An asset of the list is served as PNG bytes. */
  assets: Asset[] | (() => Response);
}

type Asset = AssetList['assets'][number];

/** An asset of the list, with only its name and kind of interest. */
export const asset = (name: string, kind: 'image' | 'font' = /\.(ttf|otf)$/.test(name) ? 'font' : 'image'): Asset => ({
  name,
  kind,
  etag: '"a1"',
  modified: '2026-12-01T00:00:00Z',
  size: 1024,
  type: kind === 'font' ? 'font/ttf' : 'image/png',
  used_by: [],
});

/** A body as the server stores and shows it: every secret masked (redact.URL, the header and passphrase masks). */
export function masked(s: Stream): Stream {
  const out = structuredClone(s);
  if (out.outputs?.srt_passphrase !== undefined && out.outputs.srt_passphrase !== '') out.outputs.srt_passphrase = MASK;
  if (out.outputs?.push !== undefined)
    out.outputs.push = out.outputs.push.map((p) => ({ ...p, url: redactTyped(p.url) }));
  for (const i of out.inputs ?? [])
    if (i.headers !== undefined) i.headers = Object.fromEntries(Object.keys(i.headers).map((k) => [k, MASK]));
  return out;
}

/** A fake API for one stream; mutate the returned state to change what it serves. */
export function fakeServer(o: Partial<Omit<FakeServer, 'puts' | 'calls'>> = {}): FakeServer {
  const st: FakeServer = {
    raw: RAW,
    resolved: RESOLVED,
    status: status('cam1', { template: 'cams' }),
    etag: '"e1"',
    putAnswers: [],
    publishers: [],
    puts: [],
    calls: [],
    policies: [],
    assets: [],
    ...o,
  };
  const notFound = () => json(404, { error: { code: 'not_found', message: 'no such stream' } });
  mockFetch((url, init) => {
    const u = new URL(url);
    const path = u.pathname;
    const method = init.method ?? 'GET';
    const ifMatch = headerOf(init, 'If-Match');
    st.calls.push({ method, path, ifMatch });
    if (method === 'PUT' && path.startsWith('/api/v1/streams/')) {
      const body = JSON.parse(String(init.body)) as Stream;
      st.puts.push({ path, body, ifMatch });
      const next = st.putAnswers.shift();
      if (next !== undefined) return next;
      st.raw = st.maskOnSave === true ? masked(body) : body;
      if (st.maskOnSave === true) st.resolved = { ...(st.resolved ?? {}), ...st.raw };
      st.etag = `"e${st.puts.length + 1}"`;
      return json(200, { stream: body, applied: 'outputs' }, { ETag: st.etag });
    }
    if (method === 'DELETE' && path.startsWith('/api/v1/sessions/')) return new Response(null, { status: 204 });
    if (method === 'DELETE') return new Response(null, { status: 204 });
    if (method === 'POST' && path === '/api/v1/reload') return json(200, { streams: [] });
    if (path === '/api/v1/sessions') {
      // Only publishers: a direction=play read lists none.
      const list = u.searchParams.get('direction') === 'play' ? [] : st.publishers;
      return json(200, {
        sessions: list.map((id, i) => ({
          id,
          direction: 'publish',
          stream: u.searchParams.get('stream'),
          served: u.searchParams.get('stream'),
          output: 'rtmp',
          remote: `192.0.2.${i + 1}:5000`,
          secure: false,
          authorized: false,
          started_at: '2026-12-07T09:00:00Z',
          last_seen_at: '2026-12-07T09:01:00Z',
          bytes: 1024,
        })),
        total: list.length,
      });
    }
    if (path === '/api/v1/policies') {
      if (st.old === true) return new Response('404 page not found\n', { status: 404 });
      return typeof st.policies === 'function' ? st.policies() : json(200, { policies: st.policies });
    }
    if (path === '/api/v1/assets')
      return typeof st.assets === 'function' ? st.assets() : json(200, { assets: st.assets });
    if (path.startsWith('/api/v1/assets/')) {
      const name = decodeURIComponent(path.slice('/api/v1/assets/'.length));
      return Array.isArray(st.assets) && st.assets.some((a) => a.name === name)
        ? new Response(new Blob(['png'], { type: 'image/png' }), { headers: { 'Content-Type': 'image/png' } })
        : notFound();
    }
    const m = /^\/api\/v1\/streams\/([^/]+)(\/resolved|\/status|\/thumbnail\.jpg)?$/.exec(path);
    if (m === null) return notFound();
    if (m[2] === '/resolved') return st.resolved === null ? notFound() : json(200, st.resolved);
    if (m[2] === '/status') return st.status === null ? notFound() : json(200, st.status);
    if (m[2] === '/thumbnail.jpg') return notFound();
    return st.raw === null ? notFound() : json(200, st.raw, { ETag: st.etag });
  });
  return st;
}
