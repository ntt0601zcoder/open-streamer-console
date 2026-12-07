import { ApiError, feedRequest, retryAfterOf } from './client';

/**
 * One connection to GET /api/v1/events (R-CN12), read with fetch and a
 * stream reader because EventSource cannot send Authorization. It resumes
 * with the last_id query after a drop: 1 s, doubling to 30 s. A 503 (too
 * many feeds) is 'paused-full' and is tried again after Retry-After, or
 * 5 s when that is not readable.
 */

export interface FeedEvent {
  id: string;
  type: string;
  time: string;
  stream?: string;
  data: unknown;
}

/**
 * open: live. retrying: the connection dropped and is being opened again.
 * paused-full: the server has too many feeds open. follower: another tab
 * holds the feed and its state is not known yet. hidden: this tab is
 * hidden and holds no feed. closed: the feed will not be opened again.
 */
export type FeedState = 'open' | 'retrying' | 'paused-full' | 'follower' | 'hidden' | 'closed';

export const RETRY_MIN_MS = 1_000;
export const RETRY_MAX_MS = 30_000;
export const FULL_RETRY_MS = 5_000;
export const EVENTS_PATH = '/api/v1/events';

/** The feed's path and query: types=a,b (commas kept) and last_id. The server takes no other key. */
export function feedPath(types?: readonly string[], lastId?: string): string {
  const q: string[] = [];
  if (types !== undefined && types.length > 0) q.push(`types=${types.map(encodeURIComponent).join(',')}`);
  if (lastId !== undefined && lastId !== '') q.push(`last_id=${encodeURIComponent(lastId)}`);
  return q.length === 0 ? EVENTS_PATH : `${EVENTS_PATH}?${q.join('&')}`;
}

/** One text/event-stream frame. */
export interface Frame {
  id?: string;
  event?: string;
  data: string;
}

/** An incremental text/event-stream parser: push text as it arrives, get the whole frames. */
export class FrameParser {
  private buf = '';
  private frame: { id?: string; event?: string; data: string[] } = { data: [] };

  push(text: string): Frame[] {
    this.buf += text;
    const out: Frame[] = [];
    for (;;) {
      const m = /\r\n|\r|\n/.exec(this.buf);
      if (m === null) break;
      // A lone \r at the end may be the first half of \r\n: wait for more.
      if (m[0] === '\r' && m.index === this.buf.length - 1) break;
      const line = this.buf.slice(0, m.index);
      this.buf = this.buf.slice(m.index + m[0].length);
      const f = this.line(line);
      if (f !== null) out.push(f);
    }
    return out;
  }

  private line(line: string): Frame | null {
    if (line === '') {
      const f = this.frame;
      this.frame = { data: [] };
      if (f.data.length === 0 && f.event === undefined) return null;
      return {
        data: f.data.join('\n'),
        ...(f.id === undefined ? {} : { id: f.id }),
        ...(f.event === undefined ? {} : { event: f.event }),
      };
    }
    if (line.startsWith(':')) return null;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') this.frame.data.push(value);
    else if (field === 'event') this.frame.event = value;
    else if (field === 'id' && !value.includes('\0')) this.frame.id = value;
    return null;
  }
}

/** The FeedEvent of an event frame, or null when its data is not an event. */
export function eventOf(f: Frame): FeedEvent | null {
  let doc: unknown;
  try {
    doc = JSON.parse(f.data);
  } catch {
    return null;
  }
  if (typeof doc !== 'object' || doc === null) return null;
  const d = doc as Record<string, unknown>;
  const id = f.id ?? (typeof d.id === 'string' ? d.id : undefined);
  const type = f.event ?? (typeof d.type === 'string' ? d.type : undefined);
  if (id === undefined || id === '' || type === undefined) return null;
  const e: FeedEvent = { id, type, time: typeof d.time === 'string' ? d.time : '', data: d.data };
  if (typeof d.stream === 'string' && d.stream !== '') e.stream = d.stream;
  return e;
}

/** Statuses after which opening the feed again cannot help. */
const FINAL = new Set([400, 401, 403, 404]);

export function openFeed(o: {
  types?: string[];
  lastId?: string;
  onEvent(e: FeedEvent): void;
  onReset(): void;
  onState(s: FeedState): void;
}): () => void {
  let closed = false;
  let lastId = o.lastId;
  let delay = RETRY_MIN_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ac: AbortController | undefined;
  let state: FeedState | undefined;

  const setState = (s: FeedState) => {
    if (closed || s === state) return;
    state = s;
    o.onState(s);
  };
  const later = (ms: number) => {
    timer = setTimeout(() => {
      timer = undefined;
      void connect();
    }, ms);
  };
  const backoff = () => {
    setState('retrying');
    later(delay);
    delay = Math.min(delay * 2, RETRY_MAX_MS);
  };

  const handle = (f: Frame) => {
    if (closed) return;
    if (f.event === 'reset') {
      o.onReset();
      return;
    }
    const e = eventOf(f);
    if (e === null) return;
    lastId = e.id;
    o.onEvent(e);
  };

  async function read(body: ReadableStream<Uint8Array>) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    const parser = new FrameParser();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done || closed) break;
        for (const f of parser.push(decoder.decode(value, { stream: true }))) handle(f);
      }
    } finally {
      reader.releaseLock();
    }
  }

  async function connect() {
    if (closed) return;
    const mine = new AbortController();
    ac = mine;
    let res: Response;
    try {
      res = await feedRequest(feedPath(o.types, lastId), mine.signal);
    } catch (err) {
      if (closed) return;
      if (err instanceof ApiError && err.code === 'signed-out') setState('closed');
      else backoff();
      return;
    }
    if (closed) return;
    if (res.status === 503) {
      void res.body?.cancel().catch(() => {});
      setState('paused-full');
      const s = retryAfterOf(res.headers.get('Retry-After'));
      later(s === undefined ? FULL_RETRY_MS : s * 1000);
      return;
    }
    if (FINAL.has(res.status)) {
      void res.body?.cancel().catch(() => {});
      setState('closed');
      return;
    }
    if (!res.ok || res.body === null) {
      void res.body?.cancel().catch(() => {});
      backoff();
      return;
    }
    setState('open');
    delay = RETRY_MIN_MS;
    try {
      await read(res.body);
    } catch {
      // A drop: opened again below.
    }
    if (closed) return;
    mine.abort();
    backoff();
  }

  void connect();
  return () => {
    closed = true;
    if (timer !== undefined) clearTimeout(timer);
    ac?.abort();
  };
}
