import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hlsMessage, httpTsMessage } from './engines';
import { EXTERNAL_ONLY, Player } from './Player';

type Handler = (event: string, data: unknown) => void;

const fakes = vi.hoisted(() => {
  const state = {
    hls: [] as FakeHls[],
    dash: [] as FakeDash[],
    mpegts: [] as FakeMpegtsPlayer[],
    /** dash.js waits for a test's streamInitialized, as for its manifest. */
    dashWaits: false,
    /** loadSource calls, across every hls.js instance. */
    hlsLoads: 0,
    /** Whether LoggingControl.enableAll was last set to false. */
    logOff: false,
    applyConfig: [] as unknown[],
  };
  class FakeHls {
    static Events = { ERROR: 'hlsError', MANIFEST_PARSED: 'hlsManifestParsed' };
    static ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError', OTHER_ERROR: 'otherError' };
    config: Record<string, unknown>;
    url = '';
    media: HTMLMediaElement | null = null;
    handlers = new Map<string, Handler[]>();
    destroyed = false;
    recovered = 0;
    playingDate: Date | null = null;
    levels: { height: number }[] = [];
    currentLevel = -1;
    autoLevelEnabled = true;
    targetLatency: number | null = null;
    liveSyncPosition: number | null = null;
    constructor(config: Record<string, unknown>) {
      this.config = config;
      state.hls.push(this);
    }
    loadSource(url: string) {
      this.url = url;
      state.hlsLoads++;
    }
    attachMedia(media: HTMLMediaElement) {
      this.media = media;
      // What hls.js does: a MediaSource object URL, never the playlist's.
      media.src = 'blob:http://localhost/3f1c';
    }
    on(event: string, h: Handler) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), h]);
    }
    emit(event: string, data: unknown) {
      for (const h of this.handlers.get(event) ?? []) h(event, data);
    }
    recoverMediaError() {
      this.recovered++;
    }
    destroy() {
      this.destroyed = true;
      this.media?.removeAttribute('src');
    }
  }
  class FakeDash {
    settings: unknown[] = [];
    handlers = new Map<string, ((e: unknown) => void)[]>();
    view: HTMLMediaElement | null = null;
    url = '';
    destroyed = false;
    /** The live delay, once the manifest is read. */
    liveDelay = 0;
    dynamic = true;
    /** How often it was asked to go to its own live position. */
    wentLive = 0;
    isDynamic() {
      if (this.view === null) throw new Error('not initialized');
      return this.dynamic;
    }
    getTargetLiveDelay() {
      return this.liveDelay;
    }
    seekToOriginalLive() {
      this.wentLive++;
    }
    updateSettings(s: unknown) {
      this.settings.push(s);
    }
    on(event: string, h: (e: unknown) => void) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), h]);
    }
    emit(event: string, data: unknown) {
      for (const h of this.handlers.get(event) ?? []) h(data);
    }
    initialize(view: HTMLMediaElement, url: string) {
      this.view = view;
      this.url = url;
      view.src = 'blob:http://localhost/9a2e';
      if (!state.dashWaits) this.emit('streamInitialized', {});
    }
    destroy() {
      this.destroyed = true;
    }
  }
  class FakeMpegtsPlayer {
    source: unknown;
    config: unknown;
    logOffAtCreate: boolean;
    media: HTMLMediaElement | null = null;
    handlers = new Map<string, ((...a: unknown[]) => void)[]>();
    calls: string[] = [];
    destroyed = false;
    constructor(source: unknown, config: unknown) {
      this.source = source;
      this.config = config;
      this.logOffAtCreate = state.logOff;
    }
    on(event: string, h: (...a: unknown[]) => void) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), h]);
    }
    emit(event: string, ...a: unknown[]) {
      for (const h of this.handlers.get(event) ?? []) h(...a);
    }
    attachMediaElement(media: HTMLMediaElement) {
      this.calls.push('attach');
      this.media = media;
      media.src = 'blob:http://localhost/77aa';
    }
    load() {
      this.calls.push('load');
    }
    unload() {
      this.calls.push('unload');
    }
    detachMediaElement() {
      this.calls.push('detach');
      this.media?.removeAttribute('src');
    }
    destroy() {
      this.calls.push('destroy');
      this.destroyed = true;
    }
  }
  const FakeMpegts = {
    Events: { ERROR: 'error' },
    ErrorTypes: { NETWORK_ERROR: 'NetworkError', MEDIA_ERROR: 'MediaError', OTHER_ERROR: 'OtherError' },
    LoggingControl: {
      set enableAll(on: boolean) {
        state.logOff = !on;
      },
      applyConfig(c: unknown) {
        state.applyConfig.push(c);
      },
    },
    createPlayer(source: unknown, config: unknown) {
      const p = new FakeMpegtsPlayer(source, config);
      state.mpegts.push(p);
      return p;
    },
  };
  return { state, FakeHls, FakeDash, FakeMpegts };
});
type FakeHls = InstanceType<typeof fakes.FakeHls>;
type FakeDash = InstanceType<typeof fakes.FakeDash>;
type FakeMpegtsPlayer = ReturnType<typeof fakes.FakeMpegts.createPlayer>;

vi.mock('hls.js', () => ({ default: fakes.FakeHls }));
vi.mock('hls.js/dist/hls.worker.js?url', () => ({ default: '/assets/hls.worker-abc.js' }));
vi.mock('dashjs', () => ({
  MediaPlayer: Object.assign(
    () => ({
      create: () => {
        const d = new fakes.FakeDash();
        fakes.state.dash.push(d);
        return d;
      },
    }),
    { events: { ERROR: 'error', STREAM_INITIALIZED: 'streamInitialized' } },
  ),
  Debug: { LOG_LEVEL_NONE: 0 },
}));
vi.mock('mpegts.js', () => ({ default: fakes.FakeMpegts }));

const TOKEN_URL = 'http://h:8080/live/cam1/cmaf/master.m3u8?token=1796119200.console.SECRETSIG';

function withMse(on: boolean) {
  vi.stubGlobal('MediaSource', on ? { isTypeSupported: () => true } : undefined);
  vi.stubGlobal('ManagedMediaSource', undefined);
}

let visibility: DocumentVisibilityState = 'visible';

function setVisibility(v: DocumentVisibilityState) {
  visibility = v;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/**
 * Advances the fake clock and lets what it set off settle: an engine is
 * created after an async import, so a synchronous advance can't see a
 * wrongful retry. Every "no new engine" check goes through this.
 */
async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Lets a test set what jsdom's media element can't: its clock and its ranges. */
function setProp(el: HTMLElement, name: string, value: unknown) {
  Object.defineProperty(el, name, { configurable: true, writable: true, value });
}

function ranges(...r: [number, number][]): TimeRanges {
  return {
    length: r.length,
    start: (i: number) => (r[i] as [number, number])[0],
    end: (i: number) => (r[i] as [number, number])[1],
  };
}

const OPEN_URL = 'http://h:8080/live/cam1/cmaf/master.m3u8';
const TS_URL = 'http://h:8080/live/cam1/stream.ts';

beforeEach(() => {
  fakes.state.hls.length = 0;
  fakes.state.dash.length = 0;
  fakes.state.mpegts.length = 0;
  fakes.state.hlsLoads = 0;
  fakes.state.dashWaits = false;
  fakes.state.logOff = false;
  fakes.state.applyConfig.length = 0;
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (document as { visibilityState?: unknown }).visibilityState;
});

describe('Player', () => {
  it('hls.js with debug false, destroyed on unmount', async () => {
    withMse(true);
    const { unmount } = render(
      <Player src={{ type: 'hls', url: TOKEN_URL }} needsToken={true} label="Preview of cam1" />,
    );
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const h = fakes.state.hls[0] as FakeHls;
    expect(h.config).toMatchObject({ debug: false, enableWorker: true, workerPath: '/assets/hls.worker-abc.js' });
    expect(h.url).toBe(TOKEN_URL);
    expect(h.media).toBe(screen.getByLabelText('Preview of cam1'));
    unmount();
    expect(h.destroyed).toBe(true);
  });

  it('dash.js with LOG_LEVEL_NONE, and nothing kept in localStorage', async () => {
    withMse(true);
    const url = 'http://h:8080/live/cam1/cmaf/index.mpd';
    const { unmount } = render(<Player src={{ type: 'dash', url }} needsToken={false} label="Preview of cam1" />);
    await waitFor(() => expect(fakes.state.dash).toHaveLength(1));
    const d = fakes.state.dash[0] as FakeDash;
    expect(d.settings[0]).toEqual({
      debug: { logLevel: 0 },
      streaming: { lastBitrateCachingInfo: { enabled: false }, lastMediaSettingsCachingInfo: { enabled: false } },
    });
    expect(d.url).toBe(url);
    unmount();
    expect(d.destroyed).toBe(true);
  });

  it('dash.js is told to play only once it hears the video: a play it missed leaves it paused, and it never reads the manifest again', async () => {
    withMse(true);
    fakes.state.dashWaits = true;
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    render(<Player src={{ type: 'dash', url: 'http://h/x.mpd' }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.dash).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(play).not.toHaveBeenCalled();
    act(() => fakes.state.dash[0]?.emit('streamInitialized', {}));
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
  });

  it('dash.js that fails before its manifest never plays, and one left before it is destroyed', async () => {
    withMse(true);
    fakes.state.dashWaits = true;
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    const ui = <Player src={{ type: 'dash', url: 'http://h/x.mpd' }} needsToken={false} label="P" bar="live" />;
    const { unmount } = render(ui);
    await waitFor(() => expect(fakes.state.dash).toHaveLength(1));
    act(() => fakes.state.dash[0]?.emit('error', { error: { message: 'no manifest' } }));
    expect(await screen.findByText('DASH playback failed: no manifest')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 20));
    expect(play).not.toHaveBeenCalled();
    unmount();
    render(ui).unmount();
    const second = render(ui);
    await waitFor(() => expect(fakes.state.dash.length).toBeGreaterThan(1));
    const last = fakes.state.dash.at(-1);
    expect(last?.destroyed).toBe(false);
    second.unmount();
    expect(last?.destroyed).toBe(true);
    expect(play).not.toHaveBeenCalled();
  });

  it('player errors are redacted', async () => {
    withMse(true);
    const onError = vi.fn();
    render(
      <Player src={{ type: 'dash', url: TOKEN_URL }} needsToken={true} label="Preview of cam1" onError={onError} />,
    );
    await waitFor(() => expect(fakes.state.dash).toHaveLength(1));
    (fakes.state.dash[0] as FakeDash).emit('error', {
      error: { code: 25, message: `Failed loading manifest: ${TOKEN_URL}` },
    });
    // A load failure is retried: the reason shows under Reconnecting…, redacted.
    const note = await screen.findByText(/Reconnecting…/);
    const box = note.closest('[role="status"]') as HTMLElement;
    expect(box.textContent).toContain('token=xxxxx');
    expect(box.textContent).not.toContain('SECRETSIG');
    expect(document.body.innerHTML).not.toContain('SECRETSIG');
    expect(onError).toHaveBeenCalledTimes(1);
    expect(String(onError.mock.calls[0]?.[0])).not.toContain('SECRETSIG');
    expect(fakes.state.dash[0]?.destroyed).toBe(true);
  });

  it('a fatal hls.js error is redacted and stops the player; a media error is recovered once', async () => {
    withMse(true);
    const onError = vi.fn();
    render(
      <Player src={{ type: 'hls', url: TOKEN_URL }} needsToken={true} label="Preview of cam1" onError={onError} />,
    );
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const h = fakes.state.hls[0] as FakeHls;
    h.emit('hlsError', { fatal: false, type: 'networkError', details: 'fragLoadError' });
    h.emit('hlsError', { fatal: true, type: 'mediaError', details: 'bufferStalledError' });
    expect(h.recovered).toBe(1);
    expect(onError).not.toHaveBeenCalled();
    h.emit('hlsError', {
      fatal: true,
      type: 'networkError',
      details: 'manifestLoadError',
      response: { code: 403, text: 'forbidden' },
      url: TOKEN_URL,
      error: new Error(`HTTP 403 for ${TOKEN_URL}`),
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('HTTP 403');
    expect(document.body.innerHTML).not.toContain('SECRETSIG');
    expect(h.destroyed).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('a protected stream never sets video.src to a token URL: with MSE the src is blob:', async () => {
    withMse(true);
    render(<Player src={{ type: 'hls', url: TOKEN_URL }} needsToken={true} label="Preview of cam1" />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const video = screen.getByLabelText('Preview of cam1') as HTMLVideoElement;
    expect(video.src.startsWith('blob:')).toBe(true);
    expect(document.body.innerHTML).not.toContain('token=');
    expect(video.disableRemotePlayback).toBe(true);
  });

  it('a protected stream without MSE: no <video>, the external-player text', () => {
    withMse(false);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
    const { container } = render(
      <Player src={{ type: 'hls', url: TOKEN_URL }} needsToken={true} label="Preview of cam1" />,
    );
    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByText(EXTERNAL_ONLY)).toBeInTheDocument();
    expect(EXTERNAL_ONLY).toBe('This browser can only play this stream in an external player.');
    expect(document.body.innerHTML).not.toContain('token=');
  });

  it('an open stream without MSE plays natively from its URL', async () => {
    withMse(false);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
    const url = 'http://h:8080/live/cam1/hls/index.m3u8';
    const onError = vi.fn();
    const { unmount } = render(
      <Player src={{ type: 'hls', url }} needsToken={false} label="Preview of cam1" onError={onError} />,
    );
    const video = screen.getByLabelText('Preview of cam1') as HTMLVideoElement;
    await waitFor(() => expect(video.src).toBe(url));
    expect(fakes.state.hls).toHaveLength(0);
    video.dispatchEvent(new Event('error'));
    expect(await screen.findByText("The browser couldn't play this stream.")).toBeInTheDocument();
    expect(screen.getByText(/Reconnecting…/)).toBeInTheDocument();
    expect(onError).toHaveBeenCalledWith("The browser couldn't play this stream.");
    unmount();
    expect(video.hasAttribute('src')).toBe(false);
  });

  it('DASH without MSE says so, with no <video>', () => {
    withMse(false);
    const { container } = render(
      <Player src={{ type: 'dash', url: 'http://h/x.mpd' }} needsToken={false} label="Preview of cam1" />,
    );
    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByText(/can't play DASH/)).toBeInTheDocument();
  });

  it('an unmount before the engine loads creates no player', async () => {
    withMse(true);
    const { unmount } = render(<Player src={{ type: 'hls', url: TOKEN_URL }} needsToken={true} label="P" />);
    unmount();
    // A second player loads through the same imports, after the first's
    // would have: once it exists, the first has had its chance.
    render(<Player src={{ type: 'hls', url: TOKEN_URL }} needsToken={true} label="Q" />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    expect(fakes.state.hls[0]?.media).toBe(screen.getByLabelText('Q'));
  });

  it('HTTP-TS with mpegts.js: isLive, no worker, logging off before createPlayer, destroyed on unmount', async () => {
    withMse(true);
    const { unmount } = render(
      <Player src={{ type: 'httpts', url: TS_URL }} needsToken={false} label="Preview of cam1" />,
    );
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    const m = fakes.state.mpegts[0] as FakeMpegtsPlayer;
    expect(m.source).toEqual({ type: 'mpegts', isLive: true, url: TS_URL });
    expect(m.config).toEqual({
      enableWorker: false,
      enableWorkerForMSE: false,
      lazyLoad: false,
      liveBufferLatencyChasing: true,
      liveBufferLatencyMaxLatency: 3,
      liveBufferLatencyMinRemain: 0.5,
    });
    expect(m.logOffAtCreate).toBe(true);
    expect(fakes.state.applyConfig).toEqual([]);
    const video = screen.getByLabelText('Preview of cam1') as HTMLVideoElement;
    expect(m.media).toBe(video);
    expect(m.calls).toEqual(['attach', 'load']);
    expect(video.src.startsWith('blob:')).toBe(true);
    unmount();
    expect(m.calls).toEqual(['attach', 'load', 'unload', 'detach', 'destroy']);
  });

  it('an mpegts.js error is redacted, stops the player and calls onError', async () => {
    withMse(true);
    const onError = vi.fn();
    const { unmount } = render(
      <Player src={{ type: 'httpts', url: TS_URL }} needsToken={false} label="Preview of cam1" onError={onError} />,
    );
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    const m = fakes.state.mpegts[0] as FakeMpegtsPlayer;
    act(() => {
      m.emit('error', 'NetworkError', 'fetch failed for ?token=abc', {});
    });
    const box = (await screen.findByText(/Reconnecting…/)).closest('[role="status"]') as HTMLElement;
    expect(box.textContent).toContain('token=xxxxx');
    expect(box.textContent).not.toContain('abc');
    expect(m.destroyed).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(String(onError.mock.calls[0]?.[0])).toContain('token=xxxxx');
    unmount();
    // Stop is idempotent: the unmount does not tear it down twice.
    expect(m.calls.filter((c) => c === 'destroy')).toHaveLength(1);
  });

  it('HTTP-TS without MSE says so, with no <video>', () => {
    withMse(false);
    const { container } = render(
      <Player src={{ type: 'httpts', url: TS_URL }} needsToken={false} label="Preview of cam1" />,
    );
    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByText(/can't play HTTP-TS in the page/)).toBeInTheDocument();
  });

  it('muted, autoPlay and playsInline; controls only with bar native', async () => {
    withMse(true);
    const atPlay: [boolean, boolean][] = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      atPlay.push([this.muted, this.defaultMuted]);
      return Promise.resolve();
    });
    for (const bar of ['native', 'live', 'dvr'] as const) {
      atPlay.length = 0;
      const { unmount } = render(
        <Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar={bar} />,
      );
      const video = screen.getByLabelText('P') as HTMLVideoElement;
      await waitFor(() => expect(atPlay.length).toBeGreaterThan(0));
      expect(atPlay[0]).toEqual([true, true]);
      expect(video.hasAttribute('autoplay')).toBe(true);
      expect(video.hasAttribute('playsinline')).toBe(true);
      expect(video.hasAttribute('controls')).toBe(bar === 'native');
      expect(video.closest('.player-stage')).not.toBeNull();
      unmount();
    }
  });

  it('no context menu on a live or DVR video; the native bar keeps it', () => {
    withMse(true);
    for (const bar of ['native', 'live', 'dvr'] as const) {
      const { unmount } = render(
        <Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar={bar} />,
      );
      const video = screen.getByLabelText('P');
      const e = createEvent.contextMenu(video);
      fireEvent(video, e);
      expect(e.defaultPrevented).toBe(bar !== 'native');
      unmount();
    }
  });

  it('a new restartKey restarts the engine on the same URL', async () => {
    withMse(true);
    const src = { type: 'hls' as const, url: OPEN_URL };
    const { rerender } = render(<Player src={src} needsToken={false} label="P" />);
    await waitFor(() => expect(fakes.state.hlsLoads).toBe(1));
    rerender(<Player src={src} needsToken={false} label="P" restartKey={1} />);
    await waitFor(() => expect(fakes.state.hlsLoads).toBe(2));
    expect(fakes.state.hls[0]?.destroyed).toBe(true);
    rerender(<Player src={src} needsToken={false} label="P" restartKey={2} />);
    await waitFor(() => expect(fakes.state.hlsLoads).toBe(3));
    expect(fakes.state.hls[1]?.destroyed).toBe(true);
    expect(fakes.state.hls[2]?.destroyed).toBe(false);
    expect(fakes.state.hls.map((h) => h.url)).toEqual([OPEN_URL, OPEN_URL, OPEN_URL]);
  });

  it('a hidden tab starts nothing until it is visible', async () => {
    withMse(true);
    visibility = 'hidden';
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" />);
    // Give a would-be engine time to load.
    render(<Player src={{ type: 'dash', url: 'http://h/x.mpd' }} needsToken={false} label="Q" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(fakes.state.hls).toHaveLength(0);
    expect(fakes.state.dash).toHaveLength(0);
    setVisibility('visible');
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    await waitFor(() => expect(fakes.state.dash).toHaveLength(1));
  });

  it('after 60 s hidden the engine is destroyed and the note shows; visible again starts a new one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    setVisibility('hidden');
    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(fakes.state.hls[0]?.destroyed).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(fakes.state.hls[0]?.destroyed).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('Paused while this tab was hidden.');
    setVisibility('visible');
    await waitFor(() => expect(fakes.state.hls).toHaveLength(2));
    expect(fakes.state.hls[1]?.url).toBe(OPEN_URL);
    expect(screen.queryByText('Paused while this tab was hidden.')).toBeNull();
  });

  it('autoplay refused: a Play overlay, whose click plays', async () => {
    withMse(true);
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(new DOMException('x', 'NotAllowedError'))
      .mockResolvedValue(undefined);
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" />);
    const overlay = await screen.findByRole('button', { name: 'Play' });
    expect(overlay).toHaveClass('player-overlay');
    expect(play).toHaveBeenCalledTimes(1);
    fireEvent.click(overlay);
    expect(play).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Play' })).toBeNull());
    expect(fakes.state.hls).toHaveLength(1);
  });

  it('another play() rejection shows no overlay', async () => {
    withMse(true);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValueOnce(new DOMException('x', 'AbortError'));
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
  });

  it("autoStart false: no engine before the overlay's Play, one after", async () => {
    withMse(true);
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" autoStart={false} />);
    const overlay = screen.getByRole('button', { name: 'Play' });
    expect(overlay).toHaveClass('player-overlay');
    await new Promise((r) => setTimeout(r, 20));
    expect(fakes.state.hls).toHaveLength(0);
    fireEvent.click(overlay);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('the live bar: Live badge, Mute toggles muted, no slider, and arrow keys change nothing', async () => {
    withMse(true);
    const { container } = render(
      <Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" />,
    );
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const video = screen.getByLabelText('P') as HTMLVideoElement;
    const badge = container.querySelector('span.badge.player-live');
    expect(badge).toHaveTextContent('Live');
    fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
    expect(video.muted).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(video.muted).toBe(true);
    expect(screen.queryByRole('slider')).toBeNull();
    expect(container.querySelector('progress, input[type="range"]')).toBeNull();
    setProp(video, 'currentTime', 50);
    const stage = container.querySelector('.player-stage') as HTMLElement;
    for (const el of [stage, video]) {
      for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) fireEvent.keyDown(el, { key });
    }
    expect(video.currentTime).toBe(50);
    // Pause and Play drive the video.
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause');
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));
    expect(pause).toHaveBeenCalledTimes(1);
    fireEvent(video, new Event('pause'));
    fireEvent.click(await screen.findByRole('button', { name: 'Play' }));
    fireEvent(video, new Event('play'));
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  /** The live player of url playing at current of a source seekable to edge; at moves it and says whether Go live shows. */
  async function livePlayer(type: 'hls' | 'dash' | 'httpts', url: string, edge = 300) {
    withMse(true);
    render(<Player src={{ type, url }} needsToken={false} label="P" bar="live" />);
    const made = { hls: fakes.state.hls, dash: fakes.state.dash, httpts: fakes.state.mpegts }[type];
    await waitFor(() => expect(made).toHaveLength(1));
    const video = screen.getByLabelText('P') as HTMLVideoElement;
    setProp(video, 'seekable', ranges([0, edge]));
    // The engine is the player's once its start resolves.
    await screen.findByRole('button', { name: 'Pause' });
    const goLive = () => screen.queryByRole('button', { name: 'Go live' });
    const at = (current: number) => {
      setProp(video, 'currentTime', current);
      fireEvent(video, new Event('timeupdate'));
      return goLive() !== null;
    };
    return { video, at, goLive };
  }

  it.each([
    // segment, hidden at (the most a healthy hls.js trails the edge), shown at
    [2, 10, 10.5],
    [4, 12, 16.5],
    [6, 18, 24.5],
    [10, 30, 40.5],
  ])(
    'hls.js, segments of %i s: no Go live where the player keeps itself, and past it Go live goes back there',
    async (segment, healthy, behind) => {
      const { video, at, goLive } = await livePlayer('hls', OPEN_URL);
      const h = fakes.state.hls[0] as FakeHls;
      h.targetLatency = 3 * segment;
      h.liveSyncPosition = 300 - 3 * segment;
      expect(at(300 - healthy)).toBe(false);
      expect(at(300 - behind)).toBe(true);
      fireEvent.click(goLive() as HTMLElement);
      // Three segments of media are ahead of it, not one second.
      expect(video.currentTime).toBe(300 - 3 * segment);
      expect(goLive()).toBeNull();
      expect(at(300 - 3 * segment)).toBe(false);
    },
  );

  it('dash.js, segments of 10 s: the same, by its own live delay and its own seek', async () => {
    const { video, at, goLive } = await livePlayer('dash', 'http://h:8080/live/cam1/cmaf/index.mpd');
    const d = fakes.state.dash[0] as FakeDash;
    // No manifest yet: nothing to go back to.
    expect(at(100)).toBe(false);
    d.liveDelay = 30;
    expect(at(269)).toBe(false);
    expect(at(259)).toBe(true);
    fireEvent.click(goLive() as HTMLElement);
    expect(d.wentLive).toBe(1);
    expect(video.currentTime).toBe(259);
    expect(goLive()).toBeNull();
    d.dynamic = false;
    expect(at(100)).toBe(false);
  });

  it('mpegts.js has no live position: past 10 s Go live plays the end of what it holds', async () => {
    const { video, at, goLive } = await livePlayer('httpts', TS_URL, 100);
    expect(at(80)).toBe(false);
    setProp(video, 'buffered', ranges([0, 50], [60, 100]));
    expect(at(90)).toBe(false);
    expect(at(80)).toBe(true);
    fireEvent.click(goLive() as HTMLElement);
    expect(video.currentTime).toBe(99);
  });

  it("a browser's own HLS player keeps the delay it started with, and Go live goes back to it", async () => {
    withMse(false);
    vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('maybe');
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" />);
    const video = screen.getByLabelText('P') as HTMLVideoElement;
    await screen.findByRole('button', { name: 'Pause' });
    const at = (edge: number, current: number) => {
      setProp(video, 'seekable', ranges([0, edge]));
      setProp(video, 'currentTime', current);
      fireEvent(video, new Event('timeupdate'));
      return screen.queryByRole('button', { name: 'Go live' });
    };
    expect(at(60, 30)).toBeNull();
    expect(at(70, 32)).toBeNull();
    fireEvent.click(at(100, 50) as HTMLElement);
    expect(video.currentTime).toBe(70);
  });

  it.each([
    // what the video knows once its metadata is read (null: no live edge yet), then where Go live lands at 160
    ['the delay of its metadata, read while paused', 60, 130],
    ['three segments of the longest setting and one more, when nothing told it before', null, 120],
  ])(
    "a browser's own HLS player that waited for Play a long time does not take the wait for its delay: %s",
    async (_, edge, lands) => {
      withMse(false);
      vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('maybe');
      vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
      render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" />);
      const video = screen.getByLabelText('P') as HTMLVideoElement;
      const play = await screen.findByRole('button', { name: 'Play' });
      setProp(video, 'currentTime', 30);
      if (edge !== null) setProp(video, 'seekable', ranges([0, edge]));
      fireEvent(video, new Event('loadedmetadata'));
      // Play, 100 s later: the picture goes on from where it stood.
      fireEvent.click(play);
      setProp(video, 'seekable', ranges([0, 160]));
      // The bar may read the engine before the engine reads the first of them.
      for (let i = 0; i < 2; i++) fireEvent(video, new Event('timeupdate'));
      fireEvent.click(await screen.findByRole('button', { name: 'Go live' }));
      expect(video.currentTime).toBe(lands);
    },
  );

  it("a browser's own HLS player that jumps to its live position after its metadata keeps the delay it has there", async () => {
    withMse(false);
    vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('maybe');
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" />);
    const video = screen.getByLabelText('P') as HTMLVideoElement;
    await screen.findByRole('button', { name: 'Pause' });
    const at = (edge: number, current: number, event: string) => {
      setProp(video, 'seekable', ranges([0, edge]));
      setProp(video, 'currentTime', current);
      fireEvent(video, new Event(event));
    };
    at(36, 0, 'loadedmetadata');
    at(36, 30, 'timeupdate');
    // Nearer the edge later: the delay is no longer measured, or it would shrink to 1 s.
    at(60, 59, 'timeupdate');
    at(100, 50, 'timeupdate');
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    expect(video.currentTime).toBe(94);
  });

  it('no Go live before the engine knows its live position, nor once it has stopped', async () => {
    const { at } = await livePlayer('hls', OPEN_URL);
    const h = fakes.state.hls[0] as FakeHls;
    expect(at(100)).toBe(false);
    h.targetLatency = 6;
    h.liveSyncPosition = 294;
    expect(at(100)).toBe(true);
    act(() => h.emit('hlsError', { fatal: true, type: 'networkError', details: 'levelLoadError' }));
    expect(at(100)).toBe(false);
  });

  it('Go live is checked every 2 s as well', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { video, goLive } = await livePlayer('hls', OPEN_URL, 100);
    Object.assign(fakes.state.hls[0] as FakeHls, { targetLatency: 6, liveSyncPosition: 94 });
    setProp(video, 'currentTime', 60);
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(goLive()).toBeInTheDocument();
  });

  it('onTime reports hls.playingDate when there is one, else startMs + currentTime', async () => {
    withMse(true);
    const onTime = vi.fn();
    const onEnded = vi.fn();
    render(
      <Player
        src={{ type: 'hls', url: OPEN_URL }}
        needsToken={false}
        label="P"
        bar="dvr"
        startMs={1_000_000}
        onTime={onTime}
        onEnded={onEnded}
      />,
    );
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const h = fakes.state.hls[0] as FakeHls;
    const video = screen.getByLabelText('P') as HTMLVideoElement;
    setProp(video, 'currentTime', 3);
    fireEvent(video, new Event('timeupdate'));
    expect(onTime).toHaveBeenLastCalledWith(1_003_000);
    h.playingDate = new Date(5_000_000);
    fireEvent(video, new Event('timeupdate'));
    expect(onTime).toHaveBeenLastCalledWith(5_000_000);
    fireEvent(video, new Event('ended'));
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('a recording that stalls just short of its end reports the end once; a live or paused one does not', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    const url = 'http://h:8080/dvr/cam1/index.m3u8?from=100&dur=12';
    for (const c of [
      { recorded: true, paused: false, ends: 1 },
      { recorded: false, paused: false, ends: 0 },
      { recorded: true, paused: true, ends: 0 },
    ]) {
      fakes.state.hls.length = 0;
      const onEnded = vi.fn();
      const { unmount } = render(
        <Player
          src={{ type: 'hls', url }}
          needsToken={false}
          label="P"
          bar="dvr"
          recorded={c.recorded}
          onEnded={onEnded}
        />,
      );
      await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
      const video = screen.getByLabelText('P') as HTMLVideoElement;
      // Audio and video end 50 ms apart: playback stops at 12.196 of 12.246, and the browser fires no ended.
      setProp(video, 'duration', 12.246);
      setProp(video, 'currentTime', 12.196);
      setProp(video, 'paused', c.paused);
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
      expect(onEnded).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(5_000);
      });
      expect(onEnded, JSON.stringify(c)).toHaveBeenCalledTimes(c.ends);
      unmount();
    }
  });

  it('a stall far from the end is not the end, and a real ended is reported once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    const onEnded = vi.fn();
    render(
      <Player
        src={{ type: 'hls', url: 'http://h:8080/dvr/cam1/index.m3u8?from=100&dur=60' }}
        needsToken={false}
        label="P"
        bar="dvr"
        recorded
        onEnded={onEnded}
      />,
    );
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const video = screen.getByLabelText('P') as HTMLVideoElement;
    setProp(video, 'duration', 60);
    setProp(video, 'currentTime', 30);
    setProp(video, 'paused', false);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onEnded).not.toHaveBeenCalled();
    setProp(video, 'currentTime', 60);
    fireEvent(video, new Event('ended'));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('after 60 s hidden a recorded source resumes at its saved position; a live one does not seek', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    const url = 'http://h:8080/dvr/cam1/index.m3u8?from=100&dur=600';
    const cases = [
      { bar: 'dvr' as const, recorded: true, expected: 42 },
      { bar: 'live' as const, recorded: false, expected: 0 },
      { bar: 'native' as const, recorded: false, expected: 0 },
    ];
    for (const c of cases) {
      fakes.state.hls.length = 0;
      const { unmount } = render(
        <Player src={{ type: 'hls', url }} needsToken={false} label="P" bar={c.bar} recorded={c.recorded} />,
      );
      await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
      const video = screen.getByLabelText('P') as HTMLVideoElement;
      setProp(video, 'currentTime', 42);
      setVisibility('hidden');
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(fakes.state.hls[0]?.destroyed).toBe(true);
      // The new engine starts from scratch.
      setProp(video, 'currentTime', 0);
      setVisibility('visible');
      await waitFor(() => expect(fakes.state.hls).toHaveLength(2));
      expect(fakes.state.hls[1]?.url).toBe(url);
      fireEvent(video, new Event('loadedmetadata'));
      expect(video.currentTime, c.bar).toBe(c.expected);
      // Once only: a later loadedmetadata does not seek again.
      setProp(video, 'currentTime', 7);
      fireEvent(video, new Event('loadedmetadata'));
      expect(video.currentTime).toBe(7);
      unmount();
    }
  });

  it('a src given while hidden is the one started on return, from its start', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    const a = 'http://h:8080/dvr/cam1/index.m3u8?from=100&dur=600';
    const b = 'http://h:8080/dvr/cam1/index.m3u8?from=900&dur=600';
    for (const change of ['url', 'restartKey'] as const) {
      fakes.state.hls.length = 0;
      const { rerender, unmount } = render(
        <Player src={{ type: 'hls', url: a }} needsToken={false} label="P" bar="dvr" recorded restartKey={1} />,
      );
      await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
      const video = screen.getByLabelText('P') as HTMLVideoElement;
      setProp(video, 'currentTime', 42);
      setVisibility('hidden');
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(fakes.state.hls[0]?.destroyed).toBe(true);
      rerender(
        <Player
          src={{ type: 'hls', url: change === 'url' ? b : a }}
          needsToken={false}
          label="P"
          bar="dvr"
          recorded
          restartKey={change === 'url' ? 1 : 2}
        />,
      );
      await new Promise((r) => setTimeout(r, 20));
      expect(fakes.state.hls).toHaveLength(1);
      setProp(video, 'currentTime', 0);
      setVisibility('visible');
      await waitFor(() => expect(fakes.state.hls).toHaveLength(2));
      expect(fakes.state.hls[1]?.url).toBe(change === 'url' ? b : a);
      fireEvent(video, new Event('loadedmetadata'));
      expect(video.currentTime, change).toBe(0);
      unmount();
    }
  });

  it('a new onTime, onEnded or startMs does not restart the engine', async () => {
    withMse(true);
    const src = { type: 'hls' as const, url: OPEN_URL };
    const { rerender } = render(
      <Player src={src} needsToken={false} label="P" startMs={1} onTime={() => {}} onEnded={() => {}} />,
    );
    await waitFor(() => expect(fakes.state.hlsLoads).toBe(1));
    rerender(
      <Player
        src={{ ...src }}
        needsToken={false}
        label="P"
        startMs={2}
        onTime={() => {}}
        onEnded={() => {}}
        onError={() => {}}
      />,
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(fakes.state.hlsLoads).toBe(1);
    expect(fakes.state.hls[0]?.destroyed).toBe(false);
  });

  it('Connecting… shows until the video plays', async () => {
    withMse(true);
    let resolve: () => void = () => {};
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(
      () =>
        new Promise<void>((r) => {
          resolve = r;
        }),
    );
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const note = screen.getByText('Connecting…').closest('p') as HTMLElement;
    expect(note).toHaveClass('player-note');
    expect(note).toHaveAttribute('role', 'status');
    await act(async () => {
      resolve();
    });
    expect(screen.queryByText('Connecting…')).toBeNull();
  });

  it('Connecting… also ends on the playing event, and never shows over the Play overlay', async () => {
    withMse(true);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise<void>(() => {}));
    const { unmount } = render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    expect(screen.getByText('Connecting…')).toBeInTheDocument();
    fireEvent(screen.getByLabelText('P'), new Event('playing'));
    expect(screen.queryByText('Connecting…')).toBeNull();
    unmount();
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="Q" bar="live" autoStart={false} />);
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.queryByText('Connecting…')).toBeNull();
  });

  it('a fatal network error retries after 3 s, and Retry restarts at once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    const onError = vi.fn();
    render(<Player src={{ type: 'hls', url: TOKEN_URL }} needsToken={true} label="P" bar="live" onError={onError} />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const fail = (h: FakeHls) =>
      act(() => {
        h.emit('hlsError', {
          fatal: true,
          type: 'networkError',
          details: 'manifestLoadError',
          response: { code: 404 },
          url: TOKEN_URL,
        });
      });
    fail(fakes.state.hls[0] as FakeHls);
    expect(fakes.state.hls[0]?.destroyed).toBe(true);
    const status = screen.getByText(/Reconnecting…/).closest('[role="status"]') as HTMLElement;
    expect(status).toHaveTextContent("The stream couldn't be loaded (HTTP 404).");
    // Retry is the action now: the bar offers no Pause or Play.
    expect(screen.queryByRole('button', { name: /^(Pause|Play)$/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
    await tick(2_900);
    expect(fakes.state.hls).toHaveLength(1);
    await tick(100);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(2));
    expect(fakes.state.hls[1]?.url).toBe(TOKEN_URL);
    // The second wait is 5 s; Retry does not wait for it.
    fail(fakes.state.hls[1] as FakeHls);
    await tick(1_000);
    expect(fakes.state.hls).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(fakes.state.hls).toHaveLength(3));
    // The 5 s timer is gone with it.
    await tick(10_000);
    expect(fakes.state.hls).toHaveLength(3);
    expect(document.body.innerHTML).not.toContain('SECRETSIG');
  });

  it("after a minute of failures it says it couldn't play, with Retry, and stops retrying", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    // Nothing ever plays: play() stays pending, as it does while no media arrives.
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise<void>(() => {}));
    render(<Player src={{ type: 'httpts', url: TS_URL }} needsToken={false} label="P" bar="live" />);
    const waits = [3000, 5000, 10_000, 10_000, 10_000, 10_000, 10_000];
    for (const [i, w] of waits.entries()) {
      await waitFor(() => expect(fakes.state.mpegts).toHaveLength(i + 1));
      act(() => {
        fakes.state.mpegts[i]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 404 });
      });
      expect(screen.getByText(/Reconnecting…/)).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(w);
      });
    }
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(8));
    act(() => {
      fakes.state.mpegts[7]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 404 });
    });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("Couldn't play");
    expect(alert).toHaveTextContent("The stream couldn't be loaded (HTTP 404).");
    expect(screen.queryByText(/Reconnecting…/)).toBeNull();
    await tick(120_000);
    expect(fakes.state.mpegts).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(9));
    expect(screen.queryByRole('alert')).toBeNull();
    // Retry goes away with the box: focus lands in the bar, not on the page.
    expect(screen.getByRole('button', { name: 'Unmute' })).toHaveFocus();
  });

  it('a refusal (HTTP 403) is not retried: it says so at once, with Retry', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    render(<Player src={{ type: 'httpts', url: TS_URL }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    act(() => {
      fakes.state.mpegts[0]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
    });
    expect(screen.getByRole('alert')).toHaveTextContent('The media server refused this stream (HTTP 403).');
    await tick(30_000);
    expect(fakes.state.mpegts).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('a refusal calls onRefused once with its status; refusal says it in place of the player', async () => {
    withMse(true);
    const onRefused = vi.fn();
    const player = (refusal?: string) => (
      <Player
        src={{ type: 'httpts', url: TS_URL }}
        needsToken={false}
        label="P"
        bar="live"
        onRefused={onRefused}
        refusal={refusal}
      />
    );
    const { rerender } = render(player());
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    act(() => {
      fakes.state.mpegts[0]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
      fakes.state.mpegts[0]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
    });
    expect(onRefused.mock.calls).toEqual([[403]]);
    rerender(player('Its policy refused it.'));
    expect(screen.getByRole('alert')).toHaveTextContent('Its policy refused it.');
    expect(screen.getByRole('alert')).not.toHaveTextContent('HTTP 403');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();

    // A later failure that is no refusal says its own reason.
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(2));
    act(() => {
      fakes.state.mpegts[1]?.emit('error', 'NetworkError', 'Exception', {});
    });
    expect(screen.getByText(/the connection failed/)).toBeInTheDocument();
    expect(screen.queryByText('Its policy refused it.')).toBeNull();
    expect(onRefused).toHaveBeenCalledTimes(1);
  });

  it('a refusal, then failures that are none until it gives up: the failed state says their reason', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise<void>(() => {}));
    const player = (
      <Player
        src={{ type: 'httpts', url: TS_URL }}
        needsToken={false}
        label="P"
        bar="live"
        refusal="Its policy refused it."
      />
    );
    render(player);
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    act(() => {
      fakes.state.mpegts[0]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Its policy refused it.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    // Each engine fails on the connection, which is retried until the budget is spent.
    for (let i = 1; i < 12 && screen.queryByRole('alert') === null; i++) {
      await waitFor(() => expect(fakes.state.mpegts).toHaveLength(i + 1));
      act(() => {
        fakes.state.mpegts[i]?.emit('error', 'NetworkError', 'Exception', {});
      });
      await tick(10_000);
    }
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/the connection failed/);
    expect(alert).not.toHaveTextContent('Its policy refused it.');
  });

  it('a playing engine starts the retry waits afresh', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise<void>(() => {}));
    render(<Player src={{ type: 'httpts', url: TS_URL }} needsToken={false} label="P" bar="live" />);
    const failAndWait = async (i: number, ms: number) => {
      act(() => {
        fakes.state.mpegts[i]?.emit('error', 'NetworkError', 'Exception', {});
      });
      await tick(ms);
    };
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    await failAndWait(0, 3000);
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(2));
    // Without playing, the next wait is 5 s.
    await failAndWait(1, 3000);
    expect(fakes.state.mpegts).toHaveLength(2);
    await tick(2000);
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(3));
    // Once it plays, the next wait is 3 s again.
    fireEvent(screen.getByLabelText('P'), new Event('playing'));
    await failAndWait(2, 3000);
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(4));
  });

  it('a retry waits while the tab is hidden, and goes on return', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    render(<Player src={{ type: 'httpts', url: TS_URL }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    setVisibility('hidden');
    act(() => {
      fakes.state.mpegts[0]?.emit('error', 'NetworkError', 'Exception', {});
    });
    await tick(20_000);
    expect(fakes.state.mpegts).toHaveLength(1);
    setVisibility('visible');
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(2));
  });

  it('a retried recording resumes where it was', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    const url = 'http://h:8080/dvr/cam1/index.m3u8?from=100&dur=600';
    render(<Player src={{ type: 'hls', url }} needsToken={false} label="P" bar="dvr" recorded />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const video = screen.getByLabelText('P') as HTMLVideoElement;
    setProp(video, 'currentTime', 42);
    fireEvent(video, new Event('timeupdate'));
    act(() => {
      fakes.state.hls[0]?.emit('hlsError', { fatal: true, type: 'networkError', details: 'fragLoadError' });
    });
    setProp(video, 'currentTime', 0);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    await waitFor(() => expect(fakes.state.hls).toHaveLength(2));
    expect(fakes.state.hls[1]?.url).toBe(url);
    fireEvent(video, new Event('loadedmetadata'));
    expect(video.currentTime).toBe(42);
  });

  it('onFailed only when it gives up, and onPlaying once the picture plays again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    const onError = vi.fn();
    const onFailed = vi.fn();
    const onPlaying = vi.fn();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise<void>(() => {}));
    render(
      <Player
        src={{ type: 'httpts', url: TS_URL }}
        needsToken={false}
        label="P"
        bar="live"
        onError={onError}
        onFailed={onFailed}
        onPlaying={onPlaying}
      />,
    );
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    act(() => {
      fakes.state.mpegts[0]?.emit('error', 'NetworkError', 'Exception', {});
    });
    // A retried error is reported, but it is not the end.
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onFailed).not.toHaveBeenCalled();
    await tick(3000);
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(2));
    fireEvent(screen.getByLabelText('P'), new Event('playing'));
    expect(onPlaying).toHaveBeenCalledTimes(1);
    act(() => {
      fakes.state.mpegts[1]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
    });
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(onFailed).toHaveBeenCalledWith('The media server refused this stream (HTTP 403).');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(3));
    fireEvent(screen.getByLabelText('P'), new Event('playing'));
    expect(onPlaying).toHaveBeenCalledTimes(2);
  });

  it('a DASH refusal (HTTP 403) is not retried; another HTTP status is, and says its code', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    const url = 'http://h:8080/live/cam1/cmaf/index.mpd';
    render(<Player src={{ type: 'dash', url }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.dash).toHaveLength(1));
    act(() => {
      fakes.state.dash[0]?.emit('error', {
        error: { code: 25, message: `${url} is not available`, data: { response: { status: 404 } } },
      });
    });
    const status = screen.getByText(/Reconnecting…/).closest('[role="status"]') as HTMLElement;
    expect(status).toHaveTextContent("The stream couldn't be loaded (HTTP 404).");
    await tick(3000);
    await waitFor(() => expect(fakes.state.dash).toHaveLength(2));
    act(() => {
      fakes.state.dash[1]?.emit('error', {
        error: { code: 25, message: `${url} is not available`, data: { response: { status: 403 } } },
      });
    });
    expect(screen.getByRole('alert')).toHaveTextContent('The media server refused this stream (HTTP 403).');
    await tick(30_000);
    expect(fakes.state.dash).toHaveLength(2);
  });

  it('the Live badge goes while it reconnects or has given up, and comes back when it plays', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    const { container } = render(
      <Player src={{ type: 'httpts', url: TS_URL }} needsToken={false} label="P" bar="live" />,
    );
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    const badge = () => container.querySelector('.player-live');
    expect(badge()).toHaveTextContent('Live');
    act(() => {
      fakes.state.mpegts[0]?.emit('error', 'NetworkError', 'Exception', {});
    });
    expect(badge()).toBeNull();
    await tick(3000);
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(2));
    fireEvent(screen.getByLabelText('P'), new Event('playing'));
    expect(badge()).toHaveTextContent('Live');
    act(() => {
      fakes.state.mpegts[1]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(badge()).toBeNull();
  });

  it('Retry that fails again at once keeps focus on Retry, not on the bar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    // Nothing plays until the test says so.
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise<void>(() => {}));
    render(<Player src={{ type: 'httpts', url: TS_URL }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    act(() => {
      fakes.state.mpegts[0]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
    });
    const retry = screen.getByRole('button', { name: 'Retry' });
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(2));
    act(() => {
      fakes.state.mpegts[1]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toHaveFocus());
    // A failure long after the user moved on takes nothing from where they are.
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(3));
    fireEvent(screen.getByLabelText('P'), new Event('playing'));
    const unmute = screen.getByRole('button', { name: 'Unmute' });
    expect(unmute).toHaveFocus();
    act(() => {
      fakes.state.mpegts[2]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
    });
    expect(unmute).toHaveFocus();
  });

  it('a Retry that fails again leaves focus alone once the user has moved it elsewhere', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise<void>(() => {}));
    render(
      <>
        <Player src={{ type: 'httpts', url: TS_URL }} needsToken={false} label="P" bar="live" />
        <button type="button">Elsewhere</button>
      </>,
    );
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(1));
    act(() => {
      fakes.state.mpegts[0]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(fakes.state.mpegts).toHaveLength(2));
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    elsewhere.focus();
    act(() => {
      fakes.state.mpegts[1]?.emit('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 403 });
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(elsewhere).toHaveFocus();
  });

  it('the live bar shows "Auto · 720p" while hls.js picks the level of a master, and nothing otherwise', async () => {
    withMse(true);
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const h = fakes.state.hls[0] as FakeHls;
    const video = screen.getByLabelText('P');
    const level = () => document.querySelector('.player-level');
    fireEvent(video, new Event('timeupdate'));
    expect(level()).toBeNull();
    h.levels = [{ height: 360 }, { height: 720 }];
    h.currentLevel = 1;
    fireEvent(video, new Event('timeupdate'));
    expect(level()).toHaveTextContent('Auto · 720p');
    h.currentLevel = 0;
    fireEvent(video, new Event('timeupdate'));
    expect(level()).toHaveTextContent('Auto · 360p');
    // A level chosen by hand, or a single-level playlist (Play as a rendition), is not "Auto".
    h.autoLevelEnabled = false;
    fireEvent(video, new Event('timeupdate'));
    expect(level()).toBeNull();
    h.autoLevelEnabled = true;
    h.levels = [{ height: 720 }];
    h.currentLevel = 0;
    fireEvent(video, new Event('timeupdate'));
    expect(level()).toBeNull();
  });

  it('the DVR bar has a Full screen button', async () => {
    withMse(true);
    // jsdom has no Fullscreen API: the stage's requestFullscreen is stubbed.
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    const full = vi.fn(() => Promise.resolve());
    Object.defineProperty(HTMLDivElement.prototype, 'requestFullscreen', { configurable: true, value: full });
    try {
      render(
        <Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="dvr">
          <span data-testid="dvr-child" />
        </Player>,
      );
      await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
      const button = await screen.findByRole('button', { name: 'Full screen' });
      expect(button).toHaveAttribute('title', 'Full screen');
      const bar = button.closest('.player-bar') as HTMLElement;
      const child = screen.getByTestId('dvr-child');
      expect(bar).toContainElement(child);
      // After the children: the DVR bar's slider, then full screen.
      expect(child.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // At the bar's right edge, as on the live bar: a fill pushes it there.
      expect(button.previousElementSibling).toHaveClass('player-bar-fill');
      expect(bar.lastElementChild).toBe(button);
      fireEvent.click(button);
      expect(full).toHaveBeenCalledTimes(1);
    } finally {
      delete (HTMLDivElement.prototype as { requestFullscreen?: unknown }).requestFullscreen;
      delete (document as { fullscreenEnabled?: unknown }).fullscreenEnabled;
    }
  });

  it('an overlay is drawn inside the stage, the element full screen shows', async () => {
    withMse(true);
    render(
      <Player
        src={{ type: 'hls', url: OPEN_URL }}
        needsToken={false}
        label="P"
        bar="dvr"
        overlay={<p data-testid="over">Caught up</p>}
      />,
    );
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const over = screen.getByTestId('over');
    const stage = document.querySelector('.player-stage') as HTMLElement;
    expect(stage).toContainElement(over);
    expect(stage.querySelector('.player-bar')).not.toContainElement(over);
  });

  it("the bar's icon buttons carry a visible title as well as their name", async () => {
    withMse(true);
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    for (const name of ['Pause', 'Unmute']) {
      expect(await screen.findByRole('button', { name })).toHaveAttribute('title', name);
    }
  });
});

describe('httpTsMessage', () => {
  it('mirrors hlsMessage', () => {
    expect(httpTsMessage('NetworkError', 'HttpStatusCodeInvalid', { code: 403 })).toBe(
      'The media server refused this stream (HTTP 403).',
    );
    expect(httpTsMessage('NetworkError', 'HttpStatusCodeInvalid', { code: 404 })).toBe(
      "The stream couldn't be loaded (HTTP 404).",
    );
    expect(httpTsMessage('MediaError', 'MediaMSEError')).toBe("The browser couldn't decode this stream.");
    expect(httpTsMessage('NetworkError', 'Exception', { code: -1 })).toBe(
      "The stream couldn't be loaded: the connection failed.",
    );
    expect(httpTsMessage('NetworkError', 'ConnectingTimeout')).toBe(
      "The stream couldn't be loaded: the connection timed out.",
    );
    expect(httpTsMessage('NetworkError', 'EarlyEof')).toBe(
      "The stream couldn't be loaded: the connection closed early.",
    );
    // A detail it has no words for stays as it is.
    expect(httpTsMessage('OtherError', 'Unheard')).toBe("The stream couldn't be loaded (Unheard).");
  });
});

describe('hlsMessage', () => {
  it("says in words what hls.js's detail codes mean", () => {
    const m = (details: string, type = 'networkError') => hlsMessage({ fatal: true, type, details }, 'mediaError');
    expect(m('manifestLoadError')).toBe("The stream couldn't be loaded: its playlist didn't arrive.");
    expect(m('manifestLoadTimeOut')).toBe("The stream couldn't be loaded: its playlist didn't arrive.");
    expect(m('manifestParsingError')).toBe("The stream couldn't be loaded: its playlist couldn't be read.");
    expect(m('levelLoadError')).toBe("The stream couldn't be loaded: a rendition's playlist didn't arrive.");
    expect(m('fragLoadError')).toBe("The stream couldn't be loaded: a segment didn't arrive.");
    expect(m('fragLoadTimeOut')).toBe("The stream couldn't be loaded: a segment didn't arrive.");
    expect(m('somethingNew')).toBe("The stream couldn't be loaded (somethingNew).");
    expect(m('bufferAppendError', 'mediaError')).toBe("The browser couldn't decode this stream.");
    expect(m('fragParsingError', 'mediaError')).toBe("The browser couldn't decode this stream.");
  });
});
