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

export interface FakeEngine {
  kind: 'hls' | 'dash' | 'mpegts';
  url: string;
  destroyed: boolean;
}

/** Every engine made, in order. Reset with resetEngines() in beforeEach. */
export const engines: FakeEngine[] = [];

export function resetEngines(): void {
  engines.length = 0;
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
  constructor() {
    engines.push(this);
  }
  loadSource(url: string) {
    this.url = url;
  }
  attachMedia(media: HTMLMediaElement) {
    this.media = media;
    media.src = 'blob:http://localhost/hls';
  }
  on() {}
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
  updateSettings() {}
  on() {}
  initialize(view: HTMLMediaElement, url: string) {
    this.url = url;
    view.src = 'blob:http://localhost/dash';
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
  on() {}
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
    { events: { ERROR: 'error' } },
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
