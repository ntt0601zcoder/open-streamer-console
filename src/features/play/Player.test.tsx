import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { httpTsMessage } from './engines';
import { EXTERNAL_ONLY, Player } from './Player';

type Handler = (event: string, data: unknown) => void;

const fakes = vi.hoisted(() => {
  const state = {
    hls: [] as FakeHls[],
    dash: [] as FakeDash[],
    mpegts: [] as FakeMpegtsPlayer[],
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
    { events: { ERROR: 'error' } },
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

  it('dash.js with LOG_LEVEL_NONE', async () => {
    withMse(true);
    const url = 'http://h:8080/live/cam1/cmaf/index.mpd';
    const { unmount } = render(<Player src={{ type: 'dash', url }} needsToken={false} label="Preview of cam1" />);
    await waitFor(() => expect(fakes.state.dash).toHaveLength(1));
    const d = fakes.state.dash[0] as FakeDash;
    expect(d.settings[0]).toEqual({ debug: { logLevel: 0 } });
    expect(d.url).toBe(url);
    unmount();
    expect(d.destroyed).toBe(true);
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
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('token=xxxxx');
    expect(alert.textContent).not.toContain('SECRETSIG');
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
    expect(await screen.findByRole('alert')).toHaveTextContent("The browser couldn't play this stream.");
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
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('token=xxxxx');
    expect(alert.textContent).not.toContain('abc');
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

  it('Go live shows only past 10 s behind, and jumps to the edge', async () => {
    withMse(true);
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const video = screen.getByLabelText('P') as HTMLVideoElement;
    setProp(video, 'seekable', ranges([0, 100]));
    setProp(video, 'currentTime', 80);
    fireEvent(video, new Event('timeupdate'));
    fireEvent.click(await screen.findByRole('button', { name: 'Go live' }));
    expect(video.currentTime).toBe(99);
    setProp(video, 'currentTime', 95);
    fireEvent(video, new Event('timeupdate'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Go live' })).toBeNull());
  });

  it('Go live is checked every 2 s as well', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    withMse(true);
    render(<Player src={{ type: 'hls', url: OPEN_URL }} needsToken={false} label="P" bar="live" />);
    await waitFor(() => expect(fakes.state.hls).toHaveLength(1));
    const video = screen.getByLabelText('P') as HTMLVideoElement;
    setProp(video, 'buffered', ranges([0, 100]));
    setProp(video, 'currentTime', 60);
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(screen.getByRole('button', { name: 'Go live' })).toBeInTheDocument();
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
});

describe('httpTsMessage', () => {
  it('mirrors hlsMessage', () => {
    expect(httpTsMessage('NetworkError', 'HttpStatusCodeInvalid', { code: 403 })).toBe(
      'The media server refused this stream (HTTP 403).',
    );
    expect(httpTsMessage('NetworkError', 'HttpStatusCodeInvalid', { code: 404 })).toBe(
      "The stream couldn't be loaded (HTTP 404).",
    );
    expect(httpTsMessage('MediaError', 'MediaMSEError')).toBe(
      "The browser couldn't decode this stream (MediaMSEError).",
    );
    expect(httpTsMessage('NetworkError', 'Exception', { code: -1 })).toBe("The stream couldn't be loaded (Exception).");
  });
});
