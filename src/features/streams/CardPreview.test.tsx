import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dash, engines, resetEngines, running } from '../../test/players';
import { CardPreview } from './CardPreview';

vi.mock('hls.js', async () => (await import('../../test/players')).hlsModule);
vi.mock('hls.js/dist/hls.worker.js?url', () => ({ default: '/assets/hls.worker.js' }));
vi.mock('dashjs', async () => (await import('../../test/players')).dashModule);
vi.mock('mpegts.js', async () => (await import('../../test/players')).mpegtsModule);

const URL_TS = 'http://10.0.0.5:8080/live/cam1/stream.ts';
const URL_DASH = 'http://10.0.0.5:8080/live/cam1/cmaf/index.mpd';
const URL_HLS = 'http://10.0.0.5:8080/live/cam1/cmaf/master.m3u8';
const preview = () => document.querySelector('.card-preview') as HTMLElement;
const video = () => screen.getByLabelText('Live preview of cam1') as HTMLVideoElement;

beforeEach(() => {
  resetEngines();
  vi.stubGlobal('MediaSource', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('CardPreview', () => {
  it('starts the engine muted, shows the video once it plays, and stops the engine when unmounted', async () => {
    const { unmount } = render(<CardPreview src={{ type: 'httpts', url: URL_TS }} label="Live preview of cam1" />);
    await waitFor(() => expect(running()).toHaveLength(1));
    expect(engines[0]).toMatchObject({ kind: 'mpegts', url: URL_TS });
    expect(video().muted).toBe(true);
    expect(video()).not.toHaveAttribute('controls');
    expect(preview()).toHaveAttribute('data-phase', 'connecting');
    act(() => {
      video().dispatchEvent(new Event('playing'));
    });
    expect(preview()).toHaveAttribute('data-phase', 'playing');
    unmount();
    expect(running()).toHaveLength(0);
  });

  it("an engine error stops it and says the preview couldn't play", async () => {
    render(<CardPreview src={{ type: 'hls', url: URL_HLS }} label="Live preview of cam1" />);
    await waitFor(() => expect(running()).toHaveLength(1));
    act(() => engines[0]?.failNetwork());
    expect(await screen.findByText("Couldn't play the preview")).toBeInTheDocument();
    expect(running()).toHaveLength(0);
  });

  it('dash.js that fails before its first stream is never told to play, and the card stays failed', async () => {
    dash.waits = true;
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const onFail = vi.fn();
    render(<CardPreview src={{ type: 'dash', url: URL_DASH }} label="Live preview of cam1" onFail={onFail} />);
    await waitFor(() => expect(running()).toHaveLength(1));
    act(() => engines[0]?.failNetwork());
    // startDash resolves once dash.js has failed: what follows that must not play.
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(play).not.toHaveBeenCalled();
    expect(preview()).toHaveAttribute('data-phase', 'failed');
    expect(running()).toHaveLength(0);
    expect(onFail).toHaveBeenCalledTimes(1);
  });

  it('Safari without MSE plays an open HLS stream natively, and lets go of it when unmounted', () => {
    vi.stubGlobal('MediaSource', undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
    const { unmount } = render(<CardPreview src={{ type: 'hls', url: URL_HLS }} label="Live preview of cam1" />);
    const v = video();
    expect(v.getAttribute('src')).toBe(URL_HLS);
    expect(engines).toHaveLength(0);
    act(() => {
      v.dispatchEvent(new Event('error'));
    });
    expect(screen.getByText("Couldn't play the preview")).toBeInTheDocument();
    expect(v.getAttribute('src')).toBeNull();
    unmount();
  });

  it('with no engine for the source it says so at once', () => {
    vi.stubGlobal('MediaSource', undefined);
    render(<CardPreview src={{ type: 'httpts', url: URL_TS }} label="Live preview of cam1" />);
    expect(screen.getByText("Couldn't play the preview")).toBeInTheDocument();
    expect(engines).toHaveLength(0);
  });
});
