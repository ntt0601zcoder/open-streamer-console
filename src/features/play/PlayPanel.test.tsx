import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Status, Stream } from '../../api/queries';
import { refreshSession, signOut } from '../../api/session';
import { json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { EXTERNAL_ONLY } from './choose';
import { NEEDS_TOKEN, PlayPanel, PREVIEW_ENDED } from './PlayPanel';

type PlayerProps = { src: { type: 'hls' | 'dash'; url: string }; needsToken: boolean; label: string };

const players = vi.hoisted(() => ({ props: [] as PlayerProps[], unmounted: 0 }));

// The real Player is tested on its own; this one records what it was given
// and puts nothing of the URL in the DOM.
vi.mock('./Player', async () => {
  const { useEffect } = await import('react');
  return {
    Player: (p: PlayerProps) => {
      players.props.push(p);
      useEffect(
        () => () => {
          players.unmounted++;
        },
        [],
      );
      return <div data-testid="player" data-engine-type={p.src.type} data-label={p.label} />;
    },
  };
});

const TOKEN = '1796120100.console.SECRETSIGNATUREvalue';
const ENDPOINTS = { http: 8080, rtmp: 19350, rtmp_app: 'live', srt: 9999, srt_app: 'live' };

function stream(outputs: Stream['outputs']): Stream {
  return { name: 'cam1', outputs };
}

function status(over: Partial<Status> = {}): Status {
  return {
    name: 'cam1',
    state: 'running',
    served: ['cam1', 'cam1_720'],
    outputs: {},
    active_input: 0,
    generation: 1,
    input_switches: 0,
    inputs: [],
    rebuilds: 0,
    restarts: 0,
    sessions: {},
    since: null,
    tracks: [],
    ...over,
  };
}

const lastPlayer = () => players.props[players.props.length - 1];
const mints = (calls: { url: string; init: RequestInit }[]) => calls.filter((c) => c.url.endsWith('/token'));

beforeEach(() => {
  players.props.length = 0;
  players.unmounted = 0;
  // A browser with MSE, as the pinned Chromium (Task 0's P1); jsdom has none.
  vi.stubGlobal('MediaSource', vi.fn());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  signOut('user');
});

describe('PlayPanel', () => {
  it('an open stream plays without minting', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, dash: true, srt: true })} status={status()} />);
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(lastPlayer()).toEqual({
      src: { type: 'hls', url: 'http://10.0.0.5:8080/live/cam1/cmaf/master.m3u8' },
      needsToken: false,
      label: 'Preview of cam1',
      onError: expect.any(Function),
    });
    expect(calls).toHaveLength(0);
    // The URLs: hls (2), dash and srt; rtmp is off for this stream.
    expect(screen.getByText('srt://10.0.0.5:9999?streamid=live/cam1')).toBeInTheDocument();
    expect(screen.queryByText(/rtmp:\/\//)).toBeNull();
  });

  it('changed endpoints, read again by refreshSession, update the play URLs (I3)', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, srt: true })} status={status()} />);
    expect(screen.getByText('srt://10.0.0.5:9999?streamid=live/cam1')).toBeInTheDocument();
    // The server restarted with other ports; the live feed reads /me again.
    mockFetch(() =>
      json(200, {
        name: 'alice',
        role: 'editor',
        streams: ['cam1'],
        version: '2.0.0',
        endpoints: { ...ENDPOINTS, http: 8180, srt: 9998 },
      }),
    );
    await act(() => refreshSession());
    expect(screen.getByText('srt://10.0.0.5:9998?streamid=live/cam1')).toBeInTheDocument();
    expect(screen.getByText('http://10.0.0.5:8180/live/cam1/hls/index.m3u8')).toBeInTheDocument();
    expect(screen.queryByText(/:9999\?/)).toBeNull();
  });

  it('switches the format and the served name', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, dash: true })} status={status()} />);
    await user.click(screen.getByRole('radio', { name: 'DASH' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Play as' }), 'cam1_720');
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(lastPlayer()?.src).toEqual({ type: 'dash', url: 'http://10.0.0.5:8080/live/cam1_720/cmaf/index.mpd' });
    expect(screen.getByText('http://10.0.0.5:8080/live/cam1_720/hls/index.m3u8')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.queryByTestId('player')).toBeNull();
  });

  it('play_auth + editor mints {ttl_sec:900,id:"console"} once, the shown URL redacted', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(200, { token: TOKEN, expires_at: new Date(Date.now() + 900_000) }));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    expect(mints(calls)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(screen.getByTestId('player')).toBeInTheDocument());
    expect(mints(calls)).toHaveLength(1);
    const call = mints(calls)[0];
    expect(call?.url).toBe('http://10.0.0.5:8081/api/v1/streams/cam1/token');
    expect(call?.init.method).toBe('POST');
    expect(JSON.parse(String(call?.init.body))).toEqual({ ttl_sec: 900, id: 'console' });
    expect(lastPlayer()?.src.url).toBe(`http://10.0.0.5:8080/live/cam1/cmaf/master.m3u8?token=${TOKEN}`);
    expect(lastPlayer()?.needsToken).toBe(true);
    // The page shows the URL playing redacted (R-CN9).
    expect(document.querySelector('.play-now')).toHaveTextContent(
      'Playing http://10.0.0.5:8080/live/cam1/cmaf/master.m3u8?token=xxxxx',
    );
    // Re-renders do not mint again.
    await user.click(screen.getByRole('radio', { name: 'HLS (TS)' }));
    expect(lastPlayer()?.src.url).toBe(`http://10.0.0.5:8080/live/cam1/hls/index.m3u8?token=${TOKEN}`);
    expect(mints(calls)).toHaveLength(1);
  });

  it('token text not in the DOM', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(200, { token: TOKEN, expires_at: new Date(Date.now() + 900_000) }));
    const user = userEvent.setup();
    const { container } = renderUi(
      <PlayPanel name="cam1" resolved={stream({ hls: true, srt: true, play_auth: true })} status={status()} />,
    );
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(screen.getByTestId('player')).toBeInTheDocument());
    expect(container.innerHTML).not.toContain('SECRETSIGNATURE');
    expect(container.innerHTML).not.toContain(TOKEN);
    // The URL list of a protected stream shows where the token goes, never one.
    expect(screen.getByText('srt://10.0.0.5:9999?streamid=live/cam1?token=xxxxx')).toBeInTheDocument();
  });

  it('at expiry (fake timers) "Preview ended: its token expired. Play again." and Play again mints anew', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
    const { calls } = mockFetch(() => json(200, { token: TOKEN, expires_at: new Date(Date.now() + 900_000) }));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByTestId('player')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(899_000));
    expect(screen.getByTestId('player')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(screen.queryByTestId('player')).toBeNull();
    expect(players.unmounted).toBe(1);
    expect(screen.getByText(PREVIEW_ENDED)).toBeInTheDocument();
    expect(PREVIEW_ENDED).toBe('Preview ended: its token expired. Play again.');
    expect(document.querySelector('.play-now')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(mints(calls)).toHaveLength(2);
    expect(screen.getByTestId('player')).toBeInTheDocument();
    expect(screen.queryByText(PREVIEW_ENDED)).toBeNull();
  });

  it('a 403 mint shows "You can\'t mint for this stream."', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() =>
      json(403, { error: { code: 'forbidden', message: 'the user may not mint a token for this stream' } }),
    );
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(await screen.findByText("You can't mint for this stream.")).toBeInTheDocument();
    expect(screen.queryByTestId('player')).toBeNull();
  });

  it('a 409 no_token_secret names the setting', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(409, { error: { code: 'no_token_secret', message: 'sessions.token_secret is not set' } }));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/sessions\.token_secret/);
  });

  it('no MSE + protected: the external-player text before any mint, and no Play', async () => {
    vi.stubGlobal('MediaSource', undefined);
    vi.stubGlobal('ManagedMediaSource', undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    expect(screen.getByText(EXTERNAL_ONLY)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Mint a play token' })).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('no MSE + open: DASH is not offered, and HLS plays natively', async () => {
    vi.stubGlobal('MediaSource', undefined);
    vi.stubGlobal('ManagedMediaSource', undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, dash: true })} status={status()} />);
    expect(screen.queryByRole('radio', { name: 'DASH' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'HLS (fMP4)' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'HLS (TS)' }));
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(lastPlayer()?.src).toEqual({ type: 'hls', url: 'http://10.0.0.5:8080/live/cam1/hls/index.m3u8' });
    // The DASH URL is still listed, for an external player.
    expect(screen.getByText('http://10.0.0.5:8080/live/cam1/cmaf/index.mpd')).toBeInTheDocument();
  });

  it('no MSE + a DASH-only open stream: the reason, and no Play', async () => {
    vi.stubGlobal('MediaSource', undefined);
    vi.stubGlobal('ManagedMediaSource', undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    renderUi(<PlayPanel name="cam1" resolved={stream({ dash: true })} status={status()} />);
    expect(screen.getByText(/can't play DASH in the page/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
  });

  it('play_auth + viewer: the needs-a-token text, no player', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    expect(screen.getByText(NEEDS_TOKEN)).toBeInTheDocument();
    expect(NEEDS_TOKEN).toBe('This stream needs a play token. An editor or a token user can mint one.');
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Mint/ })).toBeNull();
    expect(screen.queryByTestId('player')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('a viewer plays an open stream', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true })} status={status()} />);
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(screen.getByTestId('player')).toBeInTheDocument();
  });

  it('an editor opens the mint dialog for a protected stream', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    mockFetch(() => json(200, { token: TOKEN, expires_at: new Date(Date.now() + 3_600_000) }));
    await user.click(screen.getByRole('button', { name: 'Mint a play token' }));
    const dialog = screen.getByRole('dialog', { name: 'Mint a token' });
    await user.click(within(dialog).getByRole('button', { name: 'Mint' }));
    // The result lists the stream's outputs that are on: HLS only here.
    expect(
      await within(dialog).findByText(`http://10.0.0.5:8080/live/cam1/cmaf/master.m3u8?token=${TOKEN}`),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/^srt:|^rtmp:/)).toBeNull();
  });

  it('without HLS or DASH there is no in-page player, and a stopped stream says so', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    renderUi(<PlayPanel name="cam1" resolved={stream({ srt: true })} status={status({ state: 'stopped' })} />);
    expect(screen.getByText(/HLS and DASH are off/)).toBeInTheDocument();
    expect(screen.getByText(/cam1 isn't running/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
  });

  it('with every output off there is nothing to play', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    renderUi(<PlayPanel name="cam1" resolved={stream(undefined)} status={status({ served: [] })} />);
    expect(screen.getByText(/Every output of this stream is off/)).toBeInTheDocument();
  });
});
