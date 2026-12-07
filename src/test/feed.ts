import type { ChannelLike, HubEnv, LocksLike } from '../api/feedHub';
import { openFeed } from '../api/sse';

/** Lets every pending promise job run. */
export async function settle(rounds = 30): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}

type Waiter = {
  cb: (lock: unknown) => Promise<void>;
  signal?: AbortSignal;
  resolve(v: unknown): void;
  reject(e: unknown): void;
};

/** Web Locks for one lock name space, shared by the simulated tabs: exclusive, FIFO, abortable while waiting. */
export class FakeLocks implements LocksLike {
  readonly requests: { name: string; signal?: AbortSignal }[] = [];
  private held = new Map<string, boolean>();
  private queues = new Map<string, Waiter[]>();

  isHeld(name: string): boolean {
    return this.held.get(name) === true;
  }

  waiting(name: string): number {
    return this.queues.get(name)?.length ?? 0;
  }

  request(name: string, options: { signal?: AbortSignal }, cb: (lock: unknown) => Promise<void>): Promise<unknown> {
    this.requests.push({ name, ...(options.signal === undefined ? {} : { signal: options.signal }) });
    return new Promise((resolve, reject) => {
      const w: Waiter = { cb, resolve, reject, ...(options.signal === undefined ? {} : { signal: options.signal }) };
      const signal = options.signal;
      if (signal?.aborted) {
        reject(new DOMException('aborted', 'AbortError'));
        return;
      }
      signal?.addEventListener('abort', () => {
        const q = this.queues.get(name) ?? [];
        const i = q.indexOf(w);
        if (i >= 0) {
          q.splice(i, 1);
          reject(new DOMException('aborted', 'AbortError'));
        }
      });
      const q = this.queues.get(name) ?? [];
      q.push(w);
      this.queues.set(name, q);
      this.pump(name);
    });
  }

  /** Holds name for an outside holder until the returned function is called. */
  holdExternally(name: string): () => void {
    let free = () => {};
    void this.request(name, {}, () => new Promise<void>((r) => (free = r)));
    return () => free();
  }

  private pump(name: string) {
    if (this.isHeld(name)) return;
    const q = this.queues.get(name) ?? [];
    const w = q.shift();
    if (w === undefined) return;
    this.held.set(name, true);
    void Promise.resolve()
      .then(() => w.cb({ name }))
      .then(
        (v) => w.resolve(v),
        (e) => w.reject(e),
      )
      .finally(() => {
        this.held.set(name, false);
        this.pump(name);
      });
  }
}

/** BroadcastChannel among the simulated tabs: delivers a clone to every other open channel of the name. */
export class FakeChannels {
  private open = new Map<string, Set<FakeChannel>>();
  readonly posted: { name: string; data: unknown }[] = [];

  make(name: string): ChannelLike {
    const c = new FakeChannel(name, this);
    const set = this.open.get(name) ?? new Set();
    set.add(c);
    this.open.set(name, set);
    return c;
  }

  private held = new Map<ChannelLike, (() => void)[]>();

  /** Holds every delivery to target until the returned function lets them through, in order. */
  hold(target: ChannelLike): () => void {
    this.held.set(target, []);
    return () => {
      const q = this.held.get(target) ?? [];
      this.held.delete(target);
      for (const f of q) f();
    };
  }

  deliver(from: FakeChannel, data: unknown) {
    this.posted.push({ name: from.name, data });
    for (const c of this.open.get(from.name) ?? []) {
      if (c === from) continue;
      const copy = structuredClone(data);
      const send = () => {
        void Promise.resolve().then(() => {
          if (!c.closed) c.onmessage?.({ data: copy } as MessageEvent);
        });
      };
      const q = this.held.get(c);
      if (q !== undefined) q.push(send);
      else send();
    }
  }

  drop(c: FakeChannel) {
    this.open.get(c.name)?.delete(c);
  }
}

class FakeChannel implements ChannelLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  closed = false;
  constructor(
    readonly name: string,
    private hub: FakeChannels,
  ) {}
  postMessage(m: unknown) {
    if (this.closed) throw new DOMException('closed', 'InvalidStateError');
    this.hub.deliver(this, m);
  }
  close() {
    this.closed = true;
    this.hub.drop(this);
  }
}

/** A simulated tab: its own visibility, sharing locks and channels with its siblings. */
export function makeTab(world: { locks: FakeLocks | null; channels: FakeChannels }, hidden = false) {
  let isHidden = hidden;
  const subs = new Set<() => void>();
  const channels: ChannelLike[] = [];
  const env: HubEnv = {
    locks: world.locks,
    channel: (name) => {
      const c = world.channels.make(name);
      channels.push(c);
      return c;
    },
    hidden: () => isHidden,
    onVisibility: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    openFeed,
  };
  return {
    env,
    channels,
    setHidden(h: boolean) {
      isHidden = h;
      for (const cb of [...subs]) cb();
    },
  };
}

export interface Conn {
  url: string;
  signal: AbortSignal | undefined;
  push(text: string): void;
  end(): void;
  aborted(): boolean;
}

/** An event frame as the server writes it. */
export function frame(id: string, type: string, stream?: string): string {
  const doc = {
    version: 1,
    id,
    seq: Number(id.split('-').at(-1)),
    type,
    time: '2026-12-07T00:00:00Z',
    stream,
    data: {},
  };
  return `id: ${id}\nevent: ${type}\ndata: ${JSON.stringify(doc)}\n\n`;
}

export const RESET = 'event: reset\ndata: {}\n\n';

/** A text/event-stream answer whose frames the test pushes. */
export function streamResponse(init: RequestInit): { res: Response; conn: Omit<Conn, 'url'> } {
  const enc = new TextEncoder();
  let ctrl: ReadableStreamDefaultController<Uint8Array> | undefined;
  let done = false;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      ctrl = c;
    },
  });
  const signal = init.signal ?? undefined;
  signal?.addEventListener('abort', () => {
    if (done) return;
    done = true;
    try {
      ctrl?.error(signal.reason);
    } catch {
      // Already closed.
    }
  });
  return {
    res: new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    conn: {
      signal,
      push: (t) => {
        if (!done) ctrl?.enqueue(enc.encode(t));
      },
      end: () => {
        if (done) return;
        done = true;
        ctrl?.close();
      },
      aborted: () => signal?.aborted === true,
    },
  };
}
