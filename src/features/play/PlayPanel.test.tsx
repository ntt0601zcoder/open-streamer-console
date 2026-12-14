import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Status, Stream } from '../../api/queries';
import { refreshSession, signOut } from '../../api/session';
import { readPrefs, writePrefs } from '../../lib/prefs';
import { type FetchCall, json, mockFetch } from '../../test/http';
import { engines, resetEngines, running } from '../../test/players';
import { renderUi, signInAs } from '../../test/render';
import { EXTERNAL_ONLY, noEngineText } from './choose';
import { NEEDS_TOKEN, PlayPanel, PREVIEW_ENDED } from './PlayPanel';

vi.mock('hls.js', async () => (await import('../../test/players')).hlsModule);
vi.mock('hls.js/dist/hls.worker.js?url', () => ({ default: '/assets/hls.worker.js' }));
vi.mock('dashjs', async () => (await import('../../test/players')).dashModule);
vi.mock('mpegts.js', async () => (await import('../../test/players')).mpegtsModule);

const TOKEN = '1796120100.console.SECRETSIGNATUREvalue';
const ENDPOINTS = { http: 8080, rtmp: 19350, rtmp_app: 'live', srt: 9999, srt_app: 'live' };
const PREVIEW = 'Play preview (mints a 15-min token)';
const H = 'http://10.0.0.5:8080/live';

function stream(outputs: Stream['outputs'], over: Partial<Stream> = {}): Stream {
  return { name: 'cam1', outputs, ...over };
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

const mints = (calls: FetchCall[]) => calls.filter((c) => c.url.endsWith('/token'));
const minted = () => json(200, { token: TOKEN, expires_at: new Date(Date.now() + 900_000) });
const radios = () => screen.queryAllByRole('radio').map((r) => r.textContent);
const video = () => document.querySelector('video');

let visibility: DocumentVisibilityState = 'visible';
function setVisibility(v: DocumentVisibilityState) {
  visibility = v;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function noMse() {
  vi.stubGlobal('MediaSource', undefined);
  vi.stubGlobal('ManagedMediaSource', undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
}

beforeEach(() => {
  resetEngines();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  // A browser with MSE, as the pinned Chromium; jsdom has none.
  vi.stubGlobal('MediaSource', vi.fn());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete (document as { visibilityState?: unknown }).visibilityState;
  signOut('user');
});

describe('PlayPanel', () => {
  it('an open stream mounts the player at once: no Play button, muted autoplay, HLS (fMP4) chosen', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, dash: true, srt: true })} status={status()} />);
    const region = screen.getByRole('region', { name: 'Play' });
    expect(within(region).getByRole('radio', { name: 'HLS (fMP4)' })).toBeChecked();
    await waitFor(() => expect(engines).toHaveLength(1));
    expect(engines[0]).toMatchObject({ kind: 'hls', url: `${H}/cam1/cmaf/master.m3u8` });
    const v = screen.getByLabelText('Preview of cam1') as HTMLVideoElement;
    expect(v.muted).toBe(true);
    expect(v.autoplay).toBe(true);
    expect(v.hasAttribute('controls')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(screen.queryByRole('button', { name: PREVIEW })).toBeNull();
    // The live bar: Unmute, and no seeking.
    expect(screen.getByRole('button', { name: 'Unmute' })).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(0);
  });

  it('the Protocol radios list only what the stream serves, live first', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, httpts: true, rtmp: true })} status={status()} />);
    expect(screen.getByRole('radiogroup', { name: 'Protocol' })).toBeInTheDocument();
    expect(radios()).toEqual(['HLS (fMP4)', 'HLS (TS)', 'HTTP-TS', 'RTMP']);
  });

  it('HTTP-TS plays with mpegts.js from /live/<name>/stream.ts', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, httpts: true })} status={status()} />);
    await waitFor(() => expect(engines).toHaveLength(1));
    await user.click(screen.getByRole('radio', { name: 'HTTP-TS' }));
    await waitFor(() => expect(engines).toHaveLength(2));
    expect(engines[0]?.destroyed).toBe(true);
    expect(engines[1]).toMatchObject({ kind: 'mpegts', url: `${H}/cam1/stream.ts`, destroyed: false });
    expect(document.querySelector('.play-now')).toHaveTextContent(`${H}/cam1/stream.ts`);
  });

  it('0 token mints before a click', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { calls } = mockFetch(minted);
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    const button = screen.getByRole('button', { name: PREVIEW });
    expect(button.textContent).toBe(PREVIEW);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(mints(calls)).toHaveLength(0);
    expect(video()).toBeNull();
  });

  it('the click mints {ttl_sec:900,id:"console"} once; switching protocol reuses it', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(minted);
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    await user.click(screen.getByRole('button', { name: PREVIEW }));
    await waitFor(() => expect(engines).toHaveLength(1));
    expect(mints(calls)).toHaveLength(1);
    const call = mints(calls)[0];
    expect(call?.url).toBe('http://10.0.0.5:8081/api/v1/streams/cam1/token');
    expect(JSON.parse(String(call?.init.body))).toEqual({ ttl_sec: 900, id: 'console' });
    expect(engines[0]?.url).toBe(`${H}/cam1/cmaf/master.m3u8?token=${TOKEN}`);

    await user.click(screen.getByRole('radio', { name: 'HLS (TS)' }));
    await waitFor(() => expect(engines).toHaveLength(2));
    expect(engines[1]?.url).toBe(`${H}/cam1/hls/index.m3u8?token=${TOKEN}`);
    expect(mints(calls)).toHaveLength(1);
    expect(document.querySelector('.play-now')?.textContent).toMatch(/token=xxxxx$/);
    // No Copy on a protected stream's line.
    expect(within(document.querySelector('.play-now') as HTMLElement).queryByRole('button')).toBeNull();
  });

  it('token text not in the DOM', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(minted);
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, srt: true, play_auth: true })} status={status()} />);
    await user.click(screen.getByRole('button', { name: PREVIEW }));
    await waitFor(() => expect(engines).toHaveLength(1));
    const texts: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) texts.push(n.textContent ?? '');
    const attrs = [...document.querySelectorAll('*')].flatMap((el) => [...el.attributes].map((a) => a.value));
    for (const v of [...texts, ...attrs]) {
      expect(v).not.toContain('SECRETSIGNATURE');
      expect(v).not.toContain(TOKEN);
    }
    expect(document.body.innerHTML).not.toContain('SECRETSIGNATURE');
    // The URL list shows where the token goes, never one.
    expect(screen.getByText('srt://10.0.0.5:9999?streamid=live/cam1?token=xxxxx')).toBeInTheDocument();
  });

  it('at expiry "Preview ended: its token expired. Play again." and Play again mints anew', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));
    const { calls } = mockFetch(minted);
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    fireEvent.click(screen.getByRole('button', { name: PREVIEW }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(video()).not.toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(899_000));
    expect(video()).not.toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(video()).toBeNull();
    expect(running()).toHaveLength(0);
    expect(screen.getByText(PREVIEW_ENDED)).toBeInTheDocument();
    expect(PREVIEW_ENDED).toBe('Preview ended: its token expired. Play again.');
    // The line below the stage still says which URL, masked.
    expect(document.querySelector('.play-now')?.textContent).toMatch(/token=xxxxx$/);
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(mints(calls)).toHaveLength(2);
    expect(video()).not.toBeNull();
    expect(screen.queryByText(PREVIEW_ENDED)).toBeNull();
  });

  it('after expiry a protocol switch mints nothing; Play again mints once', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { calls } = mockFetch(minted);
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    fireEvent.click(screen.getByRole('button', { name: PREVIEW }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(900_000));
    expect(screen.getByText(PREVIEW_ENDED)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'HLS (TS)' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText(PREVIEW_ENDED)).toBeInTheDocument();
    expect(mints(calls)).toHaveLength(1);
    expect(video()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(mints(calls)).toHaveLength(2);
    await vi.waitFor(() => expect(running()).toHaveLength(1));
    expect(running()[0]?.url).toBe(`${H}/cam1/hls/index.m3u8?token=${TOKEN}`);
  });

  it('a protected preview resumes after a hidden spell without a new mint', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = mockFetch(minted);
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    fireEvent.click(screen.getByRole('button', { name: PREVIEW }));
    await waitFor(() => expect(engines).toHaveLength(1));
    setVisibility('hidden');
    act(() => {
      vi.advanceTimersByTime(61_000);
    });
    expect(engines[0]?.destroyed).toBe(true);
    setVisibility('visible');
    await waitFor(() => expect(engines).toHaveLength(2));
    expect(engines[1]?.url).toBe(`${H}/cam1/cmaf/master.m3u8?token=${TOKEN}`);
    expect(running()).toHaveLength(1);
    expect(mints(calls)).toHaveLength(1);
  });

  it('a 403 mint shows "You can\'t mint for this stream."', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() =>
      json(403, { error: { code: 'forbidden', message: 'the user may not mint a token for this stream' } }),
    );
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    await user.click(screen.getByRole('button', { name: PREVIEW }));
    expect(await screen.findByText("You can't mint for this stream.")).toBeInTheDocument();
    expect(video()).toBeNull();
  });

  it('a 409 no_token_secret names the setting', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(409, { error: { code: 'no_token_secret', message: 'sessions.token_secret is not set' } }));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    await user.click(screen.getByRole('button', { name: PREVIEW }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/sessions\.token_secret/);
  });

  it('play_auth + viewer: the needs-a-token text, no Play preview, no mint', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    expect(screen.getByText(NEEDS_TOKEN)).toBeInTheDocument();
    expect(NEEDS_TOKEN).toBe('This stream needs a play token. An editor or a token user can mint one.');
    expect(screen.queryByRole('button', { name: PREVIEW })).toBeNull();
    expect(screen.queryByRole('button', { name: /Mint/ })).toBeNull();
    expect(video()).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('an external protocol shows the URL, Copy and the ffplay/VLC hint, and no video', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, rtmp: true })} status={status()} />);
    await waitFor(() => expect(engines).toHaveLength(1));
    await user.click(screen.getByRole('radio', { name: 'RTMP' }));
    expect(video()).toBeNull();
    expect(running()).toHaveLength(0);
    const stage = document.querySelector('.play-stage') as HTMLElement;
    const url = 'rtmp://10.0.0.5:19350/live/cam1';
    expect(stage.querySelector('code.url-text')).toHaveTextContent(url);
    expect(within(stage).getByRole('button', { name: 'Copy the RTMP URL' })).toBeInTheDocument();
    expect(stage).toHaveTextContent(
      `Play it in an external player: ffplay "${url}", or VLC's Media → Open Network Stream.`,
    );
    expect(stage).not.toHaveTextContent(/passphrase/);
  });

  it('SRT with a passphrase names it in the hint; without one the hint has no passphrase line', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    const { rerender } = renderUi(
      <PlayPanel name="cam1" resolved={stream({ srt: true, srt_passphrase: 'xxxxx' })} status={status()} />,
    );
    expect(screen.getByRole('radio', { name: 'SRT' })).toBeChecked();
    const stage = () => document.querySelector('.play-stage') as HTMLElement;
    expect(stage()).toHaveTextContent(
      "This stream's SRT output needs its passphrase: add passphrase=<passphrase> to the URL's query for ffplay, or set it in VLC's SRT options.",
    );
    expect(stage()).not.toHaveTextContent('xxxxx');
    rerender(<PlayPanel name="cam1" resolved={stream({ srt: true })} status={status()} />);
    expect(stage()).not.toHaveTextContent(/passphrase/);
  });

  it('a protected external protocol shows token=xxxxx, no Copy, and Mint a play token for an editor', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, srt: true, play_auth: true })} status={status()} />);
    await user.click(screen.getByRole('radio', { name: 'SRT' }));
    const stage = document.querySelector('.play-stage') as HTMLElement;
    expect(stage.querySelector('code.url-text')).toHaveTextContent(
      'srt://10.0.0.5:9999?streamid=live/cam1?token=xxxxx',
    );
    expect(within(stage).queryByRole('button', { name: /Copy/ })).toBeNull();
    expect(stage).toHaveTextContent('Each URL needs a play token in place of xxxxx.');
    expect(screen.queryByRole('button', { name: PREVIEW })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Mint a play token' }));
    expect(screen.getByRole('dialog', { name: 'Mint a token' })).toBeInTheDocument();
    expect(mints(calls)).toHaveLength(0);
  });

  it('below the player: the current URL with Copy; the full table is collapsed', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, dash: true, srt: true })} status={status()} />);
    const now = document.querySelector('.play-now') as HTMLElement;
    expect(now.tagName).toBe('P');
    expect(now.querySelector('code')).toHaveTextContent(`${H}/cam1/cmaf/master.m3u8`);
    expect(within(now).getByRole('button', { name: 'Copy the HLS (fMP4) URL' })).toBeInTheDocument();
    // Below the stage, in the same column, never beside it.
    const stage = document.querySelector('.play-stage') as HTMLElement;
    expect(stage.contains(now)).toBe(false);
    expect(stage.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('.play-side')).toBeNull();
    const details = document.querySelector('details.play-urls') as HTMLDetailsElement;
    expect(now.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')).toHaveTextContent('All play URLs');
    expect(within(details).getByRole('table', { name: 'Play URLs of cam1' })).toBeInTheDocument();
    expect(within(details).getByText(`${H}/cam1/cmaf/index.mpd`)).toBeInTheDocument();
  });

  it('Autoplay previews off: the open stream waits for Play', async () => {
    writePrefs({ ...readPrefs(), autoplay: false });
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true })} status={status()} />);
    // Give an autostart every chance to happen: nothing starts, the overlay waits.
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(engines).toHaveLength(0);
    const overlay = document.querySelector('.player-overlay') as HTMLElement;
    expect(overlay).toHaveAccessibleName('Play');
    await user.click(overlay);
    await waitFor(() => expect(engines).toHaveLength(1));
    expect(document.querySelector('.player-overlay')).toBeNull();
  });

  it('Autoplay previews off: a protected preview still starts on its one Play preview click', async () => {
    writePrefs({ ...readPrefs(), autoplay: false });
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(minted);
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    expect(mints(calls)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: PREVIEW }));
    // The click was the user's request to play: no second Play is needed.
    await waitFor(() => expect(engines).toHaveLength(1));
    expect(engines[0]?.url).toBe(`${H}/cam1/cmaf/master.m3u8?token=${TOKEN}`);
    expect(document.querySelector('.player-overlay')).toBeNull();
    expect(mints(calls)).toHaveLength(1);
  });

  it('a protected stream shows its masked URL below the poster before any click', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(minted);
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    expect(screen.getByRole('button', { name: PREVIEW })).toBeInTheDocument();
    const now = document.querySelector('p.play-now') as HTMLElement;
    expect(now.querySelector('code')).toHaveTextContent(`${H}/cam1/cmaf/master.m3u8?token=xxxxx`);
    expect(within(now).queryByRole('button')).toBeNull();
    expect(mints(calls)).toHaveLength(0);
  });

  it('when the chosen output is turned off, the selection falls back to the default', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    const user = userEvent.setup();
    const { rerender } = renderUi(
      <PlayPanel name="cam1" resolved={stream({ hls: true, dash: true })} status={status()} />,
    );
    await user.click(screen.getByRole('radio', { name: 'DASH' }));
    await waitFor(() => expect(running().map((e) => e.kind)).toEqual(['dash']));
    const dash = running()[0];
    rerender(<PlayPanel name="cam1" resolved={stream({ hls: true })} status={status()} />);
    expect(screen.getByRole('radio', { name: 'HLS (fMP4)' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'DASH' })).toBeNull();
    await waitFor(() => expect(running().map((e) => e.kind)).toEqual(['hls']));
    expect(dash?.destroyed).toBe(true);
  });

  it('no MSE + protected: the external-player text before any mint', async () => {
    noMse();
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(document.querySelector('.play-stage')).toHaveTextContent(EXTERNAL_ONLY);
    expect(screen.queryByRole('button', { name: PREVIEW })).toBeNull();
    expect(screen.getByRole('button', { name: 'Mint a play token' })).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('no MSE + protected with SRT: the note above the stage, and the SRT tab chosen', async () => {
    noMse();
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, srt: true, play_auth: true })} status={status()} />);
    const note = document.querySelector('p.play-engine-note');
    expect(note).toHaveTextContent(EXTERNAL_ONLY);
    expect(note).toHaveAttribute('role', 'note');
    expect(screen.getByRole('radio', { name: 'SRT' })).toBeChecked();
    expect(screen.queryByRole('button', { name: PREVIEW })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('no MSE + open: DASH is not offered, and HLS plays natively', async () => {
    noMse();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, dash: true })} status={status()} />);
    expect(screen.queryByRole('radio', { name: 'DASH' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'HLS (fMP4)' })).toBeChecked();
    expect(document.querySelector('.play-engine-note')).toBeNull();
    const v = screen.getByLabelText('Preview of cam1') as HTMLVideoElement;
    await waitFor(() => expect(v.src).toBe(`${H}/cam1/cmaf/master.m3u8`));
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    // The DASH URL is still listed, for an external player.
    expect(screen.getByText(`${H}/cam1/cmaf/index.mpd`)).toBeInTheDocument();
  });

  it('no MSE + a DASH-only open stream: the reason', async () => {
    noMse();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    renderUi(<PlayPanel name="cam1" resolved={stream({ dash: true })} status={status()} />);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(document.querySelector('.play-stage')).toHaveTextContent(noEngineText('dash', false));
    expect(video()).toBeNull();
  });

  it('without HLS, DASH or HTTP-TS the SRT tab is chosen, and a stopped stream says so', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    renderUi(<PlayPanel name="cam1" resolved={stream({ srt: true })} status={status({ state: 'stopped' })} />);
    expect(screen.getByRole('radio', { name: 'SRT' })).toBeChecked();
    expect(document.querySelector('.play-stage')).toHaveTextContent(/Play it in an external player/);
    expect(screen.getByText(/cam1 isn't running/)).toBeInTheDocument();
    expect(video()).toBeNull();
  });

  it('with every output off there is nothing to play', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    renderUi(<PlayPanel name="cam1" resolved={stream(undefined)} status={status({ served: [] })} />);
    expect(screen.getByText(/Every output of this stream is off/)).toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(document.querySelector('details.play-urls')).toBeNull();
  });

  it('switches the protocol and the served name', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, dash: true })} status={status()} />);
    await user.click(screen.getByRole('radio', { name: 'DASH' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Play as' }), 'cam1_720');
    await waitFor(() => expect(running().map((e) => e.url)).toEqual([`${H}/cam1_720/cmaf/index.mpd`]));
    expect(screen.getByText(`${H}/cam1_720/hls/index.m3u8`)).toBeInTheDocument();
  });

  it('changed endpoints, read again by refreshSession, update the play URLs (I3)', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, srt: true })} status={status()} />);
    expect(screen.getByText('srt://10.0.0.5:9999?streamid=live/cam1')).toBeInTheDocument();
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

  it('an editor opens the mint dialog for a protected stream', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    mockFetch(() => json(200, { token: TOKEN, expires_at: new Date(Date.now() + 3_600_000) }));
    await user.click(screen.getByRole('button', { name: 'Mint a play token' }));
    const dialog = screen.getByRole('dialog', { name: 'Mint a token' });
    await user.click(within(dialog).getByRole('button', { name: 'Mint' }));
    expect(await within(dialog).findByText(`${H}/cam1/cmaf/master.m3u8?token=${TOKEN}`)).toBeInTheDocument();
    expect(within(dialog).queryByText(/^srt:|^rtmp:/)).toBeNull();
  });

  it('a protected stream with a thumbnail shows it as the poster', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, { error: { code: 'not_found', message: 'none yet' } }));
    renderUi(
      <PlayPanel
        name="cam1"
        resolved={stream({ hls: true, play_auth: true }, { thumbnail: { interval_sec: 10 } })}
        status={status()}
      />,
    );
    expect(document.querySelector('.play-poster .thumb')).not.toBeNull();
    expect(screen.getByRole('button', { name: PREVIEW })).toBeInTheDocument();
  });
});
