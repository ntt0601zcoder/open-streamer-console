import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXTERNAL_ONLY, Player } from './Player';

type Handler = (event: string, data: unknown) => void;

const fakes = vi.hoisted(() => {
  const state = {
    hls: [] as FakeHls[],
    dash: [] as FakeDash[],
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
    constructor(config: Record<string, unknown>) {
      this.config = config;
      state.hls.push(this);
    }
    loadSource(url: string) {
      this.url = url;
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
  return { state, FakeHls, FakeDash };
});
type FakeHls = InstanceType<typeof fakes.FakeHls>;
type FakeDash = InstanceType<typeof fakes.FakeDash>;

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

const TOKEN_URL = 'http://h:8080/live/cam1/cmaf/master.m3u8?token=1796119200.console.SECRETSIG';

function withMse(on: boolean) {
  vi.stubGlobal('MediaSource', on ? { isTypeSupported: () => true } : undefined);
  vi.stubGlobal('ManagedMediaSource', undefined);
}

beforeEach(() => {
  fakes.state.hls.length = 0;
  fakes.state.dash.length = 0;
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
});

afterEach(() => {
  vi.unstubAllGlobals();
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
});
