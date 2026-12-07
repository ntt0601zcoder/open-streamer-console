import { vi } from 'vitest';

type ProgressHandler = ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null;

/** A scriptable XMLHttpRequest for uploadWithProgress: it records the request and answers on demand. */
export class FakeXhr {
  static all: FakeXhr[] = [];
  method = '';
  url = '';
  headers: Record<string, string> = {};
  withCredentials = true;
  timeout = 0;
  status = 0;
  responseText = '';
  body: unknown;
  aborted = false;
  private resHeaders: Record<string, string> = {};
  upload: { onprogress: ProgressHandler } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  constructor() {
    FakeXhr.all.push(this);
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v;
  }
  getResponseHeader(k: string) {
    return this.resHeaders[k] ?? null;
  }
  send(body: unknown) {
    this.body = body;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total });
  }
  respond(status: number, body: unknown, headers: Record<string, string> = {}) {
    this.status = status;
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body);
    this.resHeaders = typeof body === 'string' ? headers : { 'Content-Type': 'application/json', ...headers };
    this.onload?.();
  }
}

/** Stubs XMLHttpRequest with FakeXhr; vi.unstubAllGlobals() puts it back. */
export function installXhr() {
  FakeXhr.all = [];
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  return {
    last: () => {
      const x = FakeXhr.all.at(-1);
      if (x === undefined) throw new Error('no XHR');
      return x;
    },
    count: () => FakeXhr.all.length,
  };
}
