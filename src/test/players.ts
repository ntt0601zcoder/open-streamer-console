/**
 * Fakes of hls.js, dash.js and mpegts.js for tests that render the real
 * Player inside a bigger component (PlayPanel). Each records the URL it
 * was given and whether it was destroyed, and attaches a blob: src as the
 * real engines do. Use with:
 *
 *   vi.mock('hls.js', async () => (await import('../../test/players')).hlsModule);
 *   vi.mock('hls.js/dist/hls.worker.js?url', () => ({ default: '/assets/hls.worker.js' }));
 *   vi.mock('dashjs', async () => (await import('../../test/players')).dashModule);
 *   vi.mock('mpegts.js', async () => (await import('../../test/players')).mpegtsModule);
 */

import { vi } from 'vitest';
import type { Support } from '../features/play/choose';

/** A canPlay that refuses every codecs string holding an entry that starts with one of prefixes; with none, it plays everything. */
export function lacking(...prefixes: string[]): (codecs: string) => boolean {
  return (codecs) => !codecs.split(',').some((c) => prefixes.some((p) => c.trim().startsWith(p)));
}

/** A browser with MSE that plays every codec, overridden by o. */
export function support(o: Partial<Support> = {}): Support {
  return { mse: true, managedMse: false, nativeHls: false, canPlay: () => true, canPlayNative: () => false, ...o };
}

/** Gives the page a MediaSource whose isTypeSupported answers with canPlay (default: everything). */
export function stubMse(canPlay: (codecs: string) => boolean = () => true): void {
  vi.stubGlobal('MediaSource', {
    isTypeSupported: (type: string) => canPlay(/codecs="([^"]*)"/.exec(type)?.[1] ?? ''),
  });
}

export interface FakeEngine {
  kind: 'hls' | 'dash' | 'mpegts';
  url: string;
  destroyed: boolean;
  /** Makes the engine fail as the real one does on a lost connection. */
  failNetwork(): void;
  /** Makes the engine fail as the real one does when the server refuses its playlist, manifest or stream. */
  refuse(status: 401 | 403): void;
}

type Listener = (...a: unknown[]) => void;

/** The handlers an engine was given with on(), by event. */
class Handlers {
  map = new Map<string, Listener[]>();
  on(event: string, h: Listener) {
    this.map.set(event, [...(this.map.get(event) ?? []), h]);
  }
  emit(event: string, ...a: unknown[]) {
    for (const h of this.map.get(event) ?? []) h(...a);
  }
}

/** Every engine made, in order. Reset with resetEngines() in beforeEach. */
export const engines: FakeEngine[] = [];

/** What a test may set before an engine starts: waits holds dash.js before its first stream, as for a slow manifest. */
export const dash = { waits: false };

export function resetEngines(): void {
  engines.length = 0;
  dash.waits = false;
}

/** The engines not destroyed yet. */
export const running = () => engines.filter((e) => !e.destroyed);

class FakeHls implements FakeEngine {
  static Events = { ERROR: 'hlsError', MANIFEST_PARSED: 'hlsManifestParsed' };
  static ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError', OTHER_ERROR: 'otherError' };
  kind = 'hls' as const;
  url = '';
  destroyed = false;
  playingDate: Date | null = null;
  media: HTMLMediaElement | null = null;
  levels: { height: number }[] = [];
  currentLevel = -1;
  autoLevelEnabled = true;
  targetLatency: number | null = null;
  liveSyncPosition: number | null = null;
  handlers = new Handlers();
  constructor() {
    engines.push(this);
  }
  failNetwork() {
    this.handlers.emit('hlsError', 'hlsError', { fatal: true, type: 'networkError', details: 'manifestLoadError' });
  }
  refuse(status: 401 | 403) {
    this.handlers.emit('hlsError', 'hlsError', {
      fatal: true,
      type: 'networkError',
      details: 'manifestLoadError',
      response: { url: this.url, code: status, text: 'Forbidden' },
    });
  }
  loadSource(url: string) {
    this.url = url;
  }
  attachMedia(media: HTMLMediaElement) {
    this.media = media;
    media.src = 'blob:http://localhost/hls';
  }
  on(event: string, h: Listener) {
    this.handlers.on(event, h);
  }
  recoverMediaError() {}
  destroy() {
    this.destroyed = true;
    this.media?.removeAttribute('src');
  }
}

class FakeDash implements FakeEngine {
  kind = 'dash' as const;
  url = '';
  destroyed = false;
  handlers = new Handlers();
  failNetwork() {
    this.handlers.emit('error', { error: { message: 'manifest load failed' } });
  }
  refuse(status: 401 | 403) {
    this.handlers.emit('error', {
      error: { code: 25, message: `${this.url} is not available`, data: { response: { status } } },
    });
  }
  updateSettings() {}
  isDynamic() {
    return true;
  }
  getTargetLiveDelay() {
    return 0;
  }
  seekToOriginalLive() {}
  on(event: string, h: Listener) {
    this.handlers.on(event, h);
  }
  /** It has read its manifest at once, unless dash.waits. */
  initialize(view: HTMLMediaElement, url: string) {
    this.url = url;
    view.src = 'blob:http://localhost/dash';
    if (!dash.waits) this.handlers.emit('streamInitialized', {});
  }
  destroy() {
    this.destroyed = true;
  }
}

class FakeMpegtsPlayer implements FakeEngine {
  kind = 'mpegts' as const;
  url: string;
  destroyed = false;
  constructor(source: { url: string }) {
    this.url = source.url;
    engines.push(this);
  }
  handlers = new Handlers();
  failNetwork() {
    this.handlers.emit('error', 'NetworkError', 'Exception', {});
  }
  refuse(status: 401 | 403) {
    this.handlers.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: status, msg: 'Forbidden' });
  }
  on(event: string, h: Listener) {
    this.handlers.on(event, h);
  }
  attachMediaElement(media: HTMLMediaElement) {
    media.src = 'blob:http://localhost/mpegts';
  }
  load() {}
  unload() {}
  detachMediaElement() {}
  destroy() {
    this.destroyed = true;
  }
}

export const hlsModule = { default: FakeHls };

export const dashModule = {
  MediaPlayer: Object.assign(
    () => ({
      create: () => {
        const d = new FakeDash();
        engines.push(d);
        return d;
      },
    }),
    { events: { ERROR: 'error', STREAM_INITIALIZED: 'streamInitialized' } },
  ),
  Debug: { LOG_LEVEL_NONE: 0 },
};

export const mpegtsModule = {
  default: {
    Events: { ERROR: 'error' },
    ErrorTypes: { NETWORK_ERROR: 'NetworkError', MEDIA_ERROR: 'MediaError', OTHER_ERROR: 'OtherError' },
    LoggingControl: { enableAll: true },
    createPlayer: (source: { url: string }) => new FakeMpegtsPlayer(source),
  },
};
