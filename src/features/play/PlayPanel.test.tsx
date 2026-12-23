import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PolicyStatus } from '../../api/contract';
import type { DvrInfo, Status, Stream } from '../../api/queries';
import { refreshSession, signOut } from '../../api/session';
import { readPrefs, writePrefs } from '../../lib/prefs';
import { type FetchCall, json, mockFetch } from '../../test/http';
import { engines, lacking, resetEngines, running, stubMse } from '../../test/players';
import { renderUi, signInAs } from '../../test/render';
import { policy, policyStatus, renditionStat, statsStatus } from '../../test/v201';
import { TEXT } from '../dvr/limits';
import { EXTERNAL_ONLY, noEngineText } from './choose';
import { NEEDS_TOKEN, PlayPanel, PREVIEW_ENDED } from './PlayPanel';
import { REFUSAL_SETTLE_MS } from './refusal';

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
  stubMse();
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

  it('turning Autoplay previews off reaches an open stream page with no new status read', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    const statusReads = () => calls.filter((c) => new URL(c.url).pathname.endsWith('/status')).length;
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, dash: true })} status={status()} />);
    await waitFor(() => expect(engines).toHaveLength(1));
    expect(document.querySelector('.player-overlay')).toBeNull();
    const reads = statusReads();
    act(() => {
      writePrefs({ ...readPrefs(), autoplay: false });
    });
    // The page hears the change at once: the open preview now waits for Play.
    expect(document.querySelector('.player-overlay')).toHaveAccessibleName('Play');
    expect(running()).toHaveLength(0);
    await user.click(screen.getByRole('radio', { name: 'DASH' }));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    // The new Player gets autoStart false: no engine, its Play overlay shows.
    expect(engines).toHaveLength(1);
    expect(document.querySelector('.player-overlay')).toHaveAccessibleName('Play');
    expect(statusReads()).toBe(reads);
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

  it('a stream that starts while its page is open starts playing without a click', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    const resolved = stream({ hls: true });
    const { rerender } = renderUi(<PlayPanel name="cam1" resolved={resolved} status={status({ state: 'starting' })} />);
    await waitFor(() => expect(engines).toHaveLength(1));
    // A poll that changes nothing restarts nothing.
    rerender(<PlayPanel name="cam1" resolved={resolved} status={status({ state: 'starting' })} />);
    await act(() => Promise.resolve());
    expect(engines).toHaveLength(1);
    rerender(<PlayPanel name="cam1" resolved={resolved} status={status({ state: 'running' })} />);
    await waitFor(() => expect(engines).toHaveLength(2));
    expect(engines[0]?.destroyed).toBe(true);
    expect(running().map((e) => e.url)).toEqual([`${H}/cam1/cmaf/master.m3u8`]);
    // Once: the next running read leaves it alone.
    rerender(<PlayPanel name="cam1" resolved={resolved} status={status({ state: 'running' })} />);
    await act(() => Promise.resolve());
    expect(engines).toHaveLength(2);
    // From no_input and backoff as well.
    for (const from of ['no_input', 'backoff'] as const) {
      rerender(<PlayPanel name="cam1" resolved={resolved} status={status({ state: from })} />);
      const n = engines.length;
      rerender(<PlayPanel name="cam1" resolved={resolved} status={status({ state: 'running' })} />);
      await waitFor(() => expect(engines).toHaveLength(n + 1));
    }
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
  });

  it('a protected stream that starts mints nothing and starts nothing before the click', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(minted);
    const resolved = stream({ hls: true, play_auth: true });
    const { rerender } = renderUi(<PlayPanel name="cam1" resolved={resolved} status={status({ state: 'starting' })} />);
    rerender(<PlayPanel name="cam1" resolved={resolved} status={status({ state: 'running' })} />);
    await act(() => Promise.resolve());
    expect(mints(calls)).toHaveLength(0);
    expect(engines).toHaveLength(0);
    expect(screen.getByRole('button', { name: PREVIEW })).toBeInTheDocument();
  });

  it('a lost connection reconnects on its own and never mints', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { calls } = mockFetch(minted);
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, play_auth: true })} status={status()} />);
    fireEvent.click(screen.getByRole('button', { name: PREVIEW }));
    await vi.waitFor(() => expect(engines).toHaveLength(1));
    act(() => {
      engines[0]?.failNetwork();
    });
    expect(screen.getByText(/Reconnecting…/)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    await vi.waitFor(() => expect(engines).toHaveLength(2));
    expect(engines[1]?.url).toBe(engines[0]?.url);
    expect(mints(calls)).toHaveLength(1);
    // Retry at once, still on the same token.
    act(() => {
      engines[1]?.failNetwork();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await vi.waitFor(() => expect(engines).toHaveLength(3));
    expect(mints(calls)).toHaveLength(1);
    expect(document.body.innerHTML).not.toContain('SECRETSIG');
  });
});

/* ---- The DVR tab (Task 6). ---- */

const NOW = Date.UTC(2026, 11, 14, 12, 0, 30);
const HOUR = 3600_000;
const D = 'http://10.0.0.5:8080/dvr/cam1/index.m3u8';

/** A recording of length ms that ends at end: one range, recording or stopped. */
function rec(end: number, length = 2 * HOUR, recording = false): DvrInfo {
  return {
    enabled: true,
    attached: recording,
    recording,
    size_bytes: 1024,
    retention_hours: 24,
    max_size_mb: 0,
    oldest: new Date(end - length).toISOString(),
    newest: new Date(end).toISOString(),
    ranges: [{ from: new Date(end - length).toISOString(), to: new Date(end).toISOString() }],
    gaps: [],
    truncated: false,
    segments: 10,
    dropped: { queue: 0, write: 0, empty: 0 },
  };
}

const DVR_ON = { dvr: { retention_hours: 24 } };
const dvrStream = (outputs: Stream['outputs'] = { hls: true }) => stream(outputs, DVR_ON);
const isDvrRead = (u: string) => new URL(u).pathname === '/api/v1/streams/cam1/dvr';
const dvrReads = (calls: FetchCall[]) => calls.filter((c) => isDvrRead(c.url));
const dvrEngines = () => engines.filter((e) => e.url.startsWith(D));
const lastUrl = () => dvrEngines()[dvrEngines().length - 1]?.url ?? '';
const fromOf = (u: string) => Number(new URL(u).searchParams.get('from'));
const durOf = (u: string) => Number(new URL(u).searchParams.get('dur'));
const slider = () => screen.getByRole('slider', { name: 'Recording position' });
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The DVR read answers with answer(); the token route mints; anything else is a 404. */
function serveDvr(answer: () => DvrInfo | Promise<Response> | Response) {
  return mockFetch((url, init) => {
    if (url.endsWith('/token') && init.method === 'POST') return minted();
    if (isDvrRead(url)) {
      const a = answer();
      return a instanceof Response || a instanceof Promise ? a : json(200, a);
    }
    return json(404, { error: { code: 'not_found', message: 'no such route' } });
  });
}

/** Reports wall-clock time ms from the video, as the engine's position in the current request. */
function timeAt(ms: number) {
  const v = video() as HTMLVideoElement;
  Object.defineProperty(v, 'currentTime', {
    configurable: true,
    writable: true,
    value: (ms - fromOf(lastUrl()) * 1000) / 1000,
  });
  fireEvent(v, new Event('timeupdate'));
}

const ended = () => fireEvent(video() as HTMLVideoElement, new Event('ended'));

async function key(k: string) {
  fireEvent.keyDown(slider(), { key: k });
  await advance(500);
  await flush();
}

async function chooseDvr() {
  fireEvent.click(screen.getByRole('radio', { name: 'DVR' }));
  await flush();
  await flush();
  await vi.waitFor(() => expect(dvrEngines().length).toBeGreaterThan(0));
}

async function previewThenDvr() {
  fireEvent.click(screen.getByRole('button', { name: PREVIEW }));
  await flush();
  await chooseDvr();
}

describe('PlayPanel: the DVR tab', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(NOW);
  });

  it('the DVR tab shows only when the stream records', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    serveDvr(() => rec(NOW));
    const { rerender } = renderUi(
      <PlayPanel name="cam1" resolved={stream({ hls: true, srt: true })} status={status()} />,
    );
    expect(screen.queryByRole('radio', { name: 'DVR' })).toBeNull();
    rerender(<PlayPanel name="cam1" resolved={stream({ hls: true, srt: true }, DVR_ON)} status={status()} />);
    expect(radios()).toEqual(['HLS (fMP4)', 'HLS (TS)', 'DVR', 'SRT']);
    rerender(
      <PlayPanel
        name="cam1"
        resolved={stream({ hls: true, srt: true }, { dvr: { retention_hours: 0 } })}
        status={status()}
      />,
    );
    expect(screen.queryByRole('radio', { name: 'DVR' })).toBeNull();
  });

  it('with HLS off the DVR tab says why', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = serveDvr(() => rec(NOW));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream({ dash: true, play_auth: true })} status={status()} />);
    expect(screen.getByRole('button', { name: PREVIEW })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'DVR' }));
    await advance(6000);
    const stage = document.querySelector('.play-stage') as HTMLElement;
    expect(stage.querySelector('p.player-note')).toHaveTextContent(TEXT.noHls);
    expect(screen.queryByRole('button', { name: PREVIEW })).toBeNull();
    expect(dvrReads(calls)).toHaveLength(0);
    expect(mints(calls)).toHaveLength(0);
  });

  it("a viewer on a protected stream's DVR tab sees NEEDS_TOKEN and no /dvr read", async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const { calls } = serveDvr(() => rec(NOW));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream({ hls: true, play_auth: true })} status={status()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'DVR' }));
    await advance(6000);
    expect(document.querySelector('.play-stage')).toHaveTextContent(NEEDS_TOKEN);
    expect(dvrReads(calls)).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('before the first read the DVR tab says "Reading the recording…", and a failed read says "The recording couldn\'t be read."', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    let release: (r: Response) => void = () => {};
    serveDvr(
      () =>
        new Promise<Response>((r) => {
          release = r;
        }),
    );
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'DVR' }));
    await flush();
    const note = () => document.querySelector('.play-stage p.player-note[role="status"]');
    expect(note()).toHaveTextContent('Reading the recording…');
    expect(screen.queryByRole('slider')).toBeNull();
    expect(dvrEngines()).toHaveLength(0);
    release(json(500, { error: { code: 'internal', message: 'boom' } }));
    await flush();
    await flush();
    expect(note()).toHaveTextContent("The recording couldn't be read.");
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it("before the first time update the slider's aria-valuenow is the request's start", async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    serveDvr(() => rec(NOW - 30_000));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    await chooseDvr();
    expect(fromOf(lastUrl())).toBe((NOW - 30_000 - 5 * 60_000) / 1000);
    expect(slider()).toHaveAttribute('aria-valuenow', String(fromOf(lastUrl())));
  });

  it('the DVR tab plays /dvr/<name>/index.m3u8 with a seekable bar; a live tab has none', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    serveDvr(() => rec(NOW - 30_000));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    await flush();
    expect(screen.queryByRole('slider')).toBeNull();
    await chooseDvr();
    expect(slider()).toBeInTheDocument();
    expect(lastUrl()).toBe(`${D}?from=${(NOW - 30_000 - 300_000) / 1000}&dur=300`);
    expect(screen.getByLabelText('Recording of cam1')).toBe(video());
    expect(running()).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Open the DVR page' })).toHaveAttribute('href', '/dvr/cam1');
    fireEvent.click(screen.getByRole('radio', { name: 'HLS (fMP4)' }));
    await flush();
    await vi.waitFor(() => expect(running().map((e) => e.url)).toEqual([`${H}/cam1/cmaf/master.m3u8`]));
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.getByText('Live')).toBeInTheDocument();
  });

  it('a seek changes from= and mints nothing new', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const end = NOW - 30_000;
    const { calls } = serveDvr(() => rec(end));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream({ hls: true, play_auth: true })} status={status()} />);
    await previewThenDvr();
    expect(mints(calls)).toHaveLength(1);
    const first = lastUrl();
    expect(first).toContain(`&token=${TOKEN}`);
    expect(fromOf(first)).toBe((end - 300_000) / 1000);
    await key('Home');
    expect(fromOf(lastUrl())).toBe((end - 2 * HOUR) / 1000);
    expect(durOf(lastUrl())).toBe(7200);
    expect(lastUrl()).toContain(`&token=${TOKEN}`);
    expect(mints(calls)).toHaveLength(1);
  });

  it('Home twice on a stopped recording restarts the engine twice', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    serveDvr(() => rec(NOW - HOUR));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    await chooseDvr();
    await key('Home');
    expect(dvrEngines()).toHaveLength(2);
    const home = lastUrl();
    await key('Home');
    expect(dvrEngines()).toHaveLength(3);
    expect(lastUrl()).toBe(home);
    expect(dvrEngines()[1]?.destroyed).toBe(true);
    expect(running()).toHaveLength(1);
  });

  it('Home right after the first play on a short recording restarts the engine', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    serveDvr(() => rec(NOW - 10_000, 3 * 60_000));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    await chooseDvr();
    const first = lastUrl();
    expect(fromOf(first)).toBe((NOW - 10_000 - 180_000) / 1000);
    await key('Home');
    expect(dvrEngines()).toHaveLength(2);
    expect(lastUrl()).toBe(first);
  });

  it('End after "End of the recording." plays the last 10 s again', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const end = NOW - HOUR;
    serveDvr(() => rec(end));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    await chooseDvr();
    await key('End');
    expect(fromOf(lastUrl())).toBe((end - 10_000) / 1000);
    timeAt(end);
    ended();
    await flush();
    await flush();
    const over = () => document.querySelector('.player-caught-up[role="status"]');
    expect(over()).toHaveTextContent('End of the recording.');
    const count = dvrEngines().length;
    await key('End');
    expect(over()).toBeNull();
    expect(dvrEngines()).toHaveLength(count + 1);
    expect(fromOf(lastUrl())).toBe((end - 10_000) / 1000);
    timeAt(end);
    ended();
    await flush();
    await flush();
    expect(over()).toHaveTextContent('End of the recording.');
  });

  it('End while recording reads /dvr afresh before it resolves', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const n = NOW - 60_000;
    let answer = rec(n, 2 * HOUR, true);
    const { calls } = serveDvr(() => answer);
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    await chooseDvr();
    const reads = dvrReads(calls).length;
    const made = dvrEngines().length;
    answer = rec(n + 30_000, 2 * HOUR, true);
    fireEvent.keyDown(slider(), { key: 'End' });
    await advance(500);
    // The read is made first; the engine waits for it.
    expect(dvrReads(calls)).toHaveLength(reads + 1);
    await flush();
    await flush();
    expect(dvrEngines()).toHaveLength(made + 1);
    expect(fromOf(lastUrl())).toBe(Math.floor((n + 30_000 - 10_000) / 1000));
  });

  it('a seek during the End read wins', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const n = NOW - 60_000;
    let hold: ((r: Response) => void) | null = null;
    let holding = false;
    serveDvr(() => {
      if (!holding) return rec(n, 2 * HOUR, true);
      holding = false;
      return new Promise<Response>((r) => {
        hold = r;
      });
    });
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    await chooseDvr();
    holding = true;
    fireEvent.keyDown(slider(), { key: 'End' });
    await advance(500);
    expect(hold).not.toBeNull();
    const made = dvrEngines().length;
    await key('Home');
    expect(dvrEngines()).toHaveLength(made + 1);
    const home = lastUrl();
    // Home on a recording lands 12 s in: retention prunes its oldest end.
    expect(fromOf(home)).toBe((n - 2 * HOUR + 12_000) / 1000);
    (hold as unknown as (r: Response) => void)(json(200, rec(n + 30_000, 2 * HOUR, true)));
    await flush();
    await flush();
    expect(dvrEngines()).toHaveLength(made + 1);
    expect(lastUrl()).toBe(home);
  });

  it('Home on a recording of longer segments lands further in: past the first one, which is pruned next', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const n = NOW - 60_000;
    serveDvr(() => rec(n, 2 * HOUR, true));
    // Key frames every 3 s: segments of 9 s and not 8.
    const transcode = { renditions: [{ label: 'hd', height: 720 }], video: { keyframe_interval_sec: 3 } };
    renderUi(
      <PlayPanel name="cam1" resolved={{ ...dvrStream(), live: { segment_sec: 8 }, transcode }} status={status()} />,
    );
    await chooseDvr();
    await key('Home');
    expect(fromOf(lastUrl())).toBe((n - 2 * HOUR + 19_000) / 1000);
  });

  it('a new /dvr read or the next minute does not restart the engine', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    let newest = NOW - 2_000;
    serveDvr(() => {
      const r = rec(newest, 2 * HOUR, true);
      newest += 5_000;
      return r;
    });
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    await chooseDvr();
    expect(dvrEngines()).toHaveLength(1);
    const url = lastUrl();
    const max = Number(slider().getAttribute('aria-valuemax'));
    await advance(5_000);
    await advance(61_000);
    await flush();
    expect(dvrEngines()).toHaveLength(1);
    expect(dvrEngines()[0]?.url).toBe(url);
    expect(dvrEngines()[0]?.destroyed).toBe(false);
    expect(Number(slider().getAttribute('aria-valuemax'))).toBeGreaterThan(max + 60);
  });

  it('at the end it continues from the playhead when 30 s more is recorded', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const p = NOW - 60_000;
    let answer = rec(p + 2_000, 2 * HOUR, true);
    const { calls } = serveDvr(() => answer);
    renderUi(<PlayPanel name="cam1" resolved={dvrStream({ hls: true, play_auth: true })} status={status()} />);
    await previewThenDvr();
    const made = dvrEngines().length;
    timeAt(p);
    answer = rec(p + 40_000, 2 * HOUR, true);
    ended();
    await flush();
    await flush();
    expect(dvrEngines()).toHaveLength(made + 1);
    expect(fromOf(lastUrl())).toBe(Math.floor(p / 1000));
    expect(mints(calls)).toHaveLength(1);
    expect(document.querySelector('.player-caught-up')).toBeNull();
  });

  it('End plays the last 10 s, then shows caught up and Go live, and does not loop', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const n = NOW - 20_000;
    serveDvr(() => rec(n, 2 * HOUR, true));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    await chooseDvr();
    await key('End');
    await flush();
    expect(fromOf(lastUrl())).toBe((n - 10_000) / 1000);
    const made = dvrEngines().length;
    timeAt(n);
    ended();
    await flush();
    await flush();
    const over = document.querySelector('.player-caught-up[role="status"]') as HTMLElement;
    expect(over).toHaveTextContent('Caught up with the recording.');
    const goLive = within(over).getByRole('button', { name: 'Go live' });
    expect(dvrEngines()).toHaveLength(made);
    ended();
    await advance(60_000);
    await flush();
    expect(dvrEngines()).toHaveLength(made);
    fireEvent.click(goLive);
    await flush();
    expect(screen.getByRole('radio', { name: 'HLS (fMP4)' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'HLS (fMP4)' })).toHaveFocus();
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('in full screen, caught up and Go live are drawn inside the full-screen element', async () => {
    // jsdom has no Fullscreen API: the stage's requestFullscreen is stubbed and records its element.
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    let full: Element | null = null;
    Object.defineProperty(HTMLDivElement.prototype, 'requestFullscreen', {
      configurable: true,
      value(this: HTMLDivElement) {
        full = this;
        return Promise.resolve();
      },
    });
    try {
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      const n = NOW - 20_000;
      serveDvr(() => rec(n, 2 * HOUR, true));
      renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
      await chooseDvr();
      fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
      expect(full).not.toBeNull();
      await key('End');
      await flush();
      timeAt(n);
      ended();
      await flush();
      await flush();
      const over = document.querySelector('.player-caught-up[role="status"]') as HTMLElement;
      expect(over).toHaveTextContent('Caught up with the recording.');
      // Only the full-screen element and what is inside it is drawn in full screen.
      expect(full).toContainElement(over);
      expect(full).toContainElement(within(over).getByRole('button', { name: 'Go live' }));
    } finally {
      delete (HTMLDivElement.prototype as { requestFullscreen?: unknown }).requestFullscreen;
      delete (document as { fullscreenEnabled?: unknown }).fullscreenEnabled;
    }
  });

  it('switching Live ↔ DVR keeps the player area', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    serveDvr(() => rec(NOW - HOUR));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    const stage = document.querySelector('.play-stage');
    await chooseDvr();
    expect(document.querySelector('.play-stage')).toBe(stage);
    fireEvent.click(screen.getByRole('radio', { name: 'HLS (fMP4)' }));
    await flush();
    expect(document.querySelector('.play-stage')).toBe(stage);
  });

  it('after expiry a seek mints nothing; Play again does', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = serveDvr(() => rec(NOW - HOUR));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream({ hls: true, play_auth: true })} status={status()} />);
    await previewThenDvr();
    expect(mints(calls)).toHaveLength(1);
    // A key seek pending when the token expires.
    await advance(899_800);
    const made = engines.length;
    fireEvent.keyDown(slider(), { key: 'Home' });
    await advance(200);
    expect(screen.getByText(PREVIEW_ENDED)).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
    await advance(1000);
    expect(engines).toHaveLength(made);
    expect(running()).toHaveLength(0);
    expect(mints(calls)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    await flush();
    await flush();
    await vi.waitFor(() => expect(running()).toHaveLength(1));
    expect(mints(calls)).toHaveLength(2);
    expect(running()[0]?.url.startsWith(D)).toBe(true);
  });

  it('Play again after expiry resumes the DVR tab at the playhead', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const end = NOW - 30_000;
    const { calls } = serveDvr(() => rec(end));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream({ hls: true, play_auth: true })} status={status()} />);
    await previewThenDvr();
    await key('Home');
    const t = end - 2 * HOUR;
    expect(fromOf(lastUrl())).toBe(t / 1000);
    const p = t + 25 * 60_000;
    timeAt(p);
    await advance(900_000);
    expect(screen.getByText(PREVIEW_ENDED)).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    await flush();
    await flush();
    await vi.waitFor(() => expect(running()).toHaveLength(1));
    expect(mints(calls)).toHaveLength(2);
    expect(fromOf(lastUrl())).toBe(Math.floor(p / 1000));
  });

  it('choosing another protocol forgets the DVR playhead', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const end = NOW - 30_000;
    const { calls } = serveDvr(() => rec(end));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream({ hls: true, play_auth: true })} status={status()} />);
    await previewThenDvr();
    timeAt(end - HOUR);
    fireEvent.click(screen.getByRole('radio', { name: 'HLS (fMP4)' }));
    await flush();
    const before = dvrEngines().length;
    await chooseDvr();
    await vi.waitFor(() => expect(dvrEngines()).toHaveLength(before + 1));
    expect(fromOf(lastUrl())).toBe((end - 300_000) / 1000);
    expect(mints(calls)).toHaveLength(1);
  });

  it('turning DVR off while on the DVR tab falls back to the default', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    serveDvr(() => rec(NOW - HOUR));
    const { rerender } = renderUi(<PlayPanel name="cam1" resolved={dvrStream()} status={status()} />);
    await chooseDvr();
    const dvrEngine = dvrEngines()[0];
    rerender(<PlayPanel name="cam1" resolved={stream({ hls: true })} status={status()} />);
    await flush();
    expect(screen.getByRole('radio', { name: 'HLS (fMP4)' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'DVR' })).toBeNull();
    await vi.waitFor(() => expect(running().map((e) => e.url)).toEqual([`${H}/cam1/cmaf/master.m3u8`]));
    expect(dvrEngine?.destroyed).toBe(true);
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('a hidden spell resumes at the playhead, not at the first start', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const end = NOW - 30_000;
    const { calls } = serveDvr(() => rec(end));
    renderUi(<PlayPanel name="cam1" resolved={dvrStream({ hls: true, play_auth: true })} status={status()} />);
    await previewThenDvr();
    await key('Home');
    const url = lastUrl();
    expect(fromOf(url)).toBe((end - 2 * HOUR) / 1000);
    const v = video() as HTMLVideoElement;
    Object.defineProperty(v, 'currentTime', { configurable: true, writable: true, value: 30 });
    const made = dvrEngines().length;
    setVisibility('hidden');
    await advance(61_000);
    expect(running()).toHaveLength(0);
    Object.defineProperty(v, 'currentTime', { configurable: true, writable: true, value: 0 });
    setVisibility('visible');
    await flush();
    await vi.waitFor(() => expect(dvrEngines()).toHaveLength(made + 1));
    expect(lastUrl()).toBe(url);
    fireEvent(v, new Event('loadedmetadata'));
    expect(v.currentTime).toBe(30);
    expect(mints(calls)).toHaveLength(1);
  });
});

/* ---- Playback policies (v2.0.1). ---- */

const POLICIES = '/api/v1/policies/';
const READING_POLICY_TEXT = "Reading the stream's playback policy…";

/** A server with one policy: GET its document, its status (a function: each read), the DVR and the token route. */
function servePolicy(o: {
  code: string;
  requireToken?: boolean;
  status?: () => Response | Promise<Response>;
  document?: () => Response | Promise<Response>;
}) {
  return mockFetch((url, init) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/token') && init.method === 'POST') return minted();
    if (path === `${POLICIES}${o.code}/status`) return o.status?.() ?? json(200, policyStatus(o.code));
    if (path === `${POLICIES}${o.code}`)
      return o.document?.() ?? json(200, policy(o.code, o.requireToken === true ? { require_token: true } : {}));
    if (isDvrRead(url)) return json(200, rec(Date.now()));
    return json(404, { error: { code: 'not_found', message: 'no such route' } });
  });
}

const refusedBy = (code: string, refused: Partial<PolicyStatus['refused']>) =>
  json(200, policyStatus(code, { refused: { ...policyStatus(code).refused, ...refused } }));
const statusReads = (calls: FetchCall[]) => calls.filter((c) => c.url.endsWith('/status'));

describe('PlayPanel: codecs', () => {
  const AV1 = 'av01.0.08M.08,mp4a.40.2';
  const H265 = 'hvc1.1.6.L93.B0,mp4a.40.2';
  const H264 = 'avc1.64001F,mp4a.40.2';
  const NO_AV1 = 'This browser cannot play AV1 Main.';
  const NO_H265 = 'This browser cannot play H.265 Main.';
  const stage = () => document.querySelector('.play-stage');
  /** cam1 with a rung per codecs string: r0, r1, … */
  const laddered = (...codecs: string[]) => {
    const renditions = codecs.map((c, i) => renditionStat(`r${i}`, { codecs: c }));
    return statsStatus('cam1', { renditions, served: ['cam1', ...renditions.map((r) => r.name)] });
  };

  it('nothing plays: the stage names the codec', async () => {
    stubMse(lacking('av01'));
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    renderUi(
      <PlayPanel
        name="cam1"
        resolved={stream({ hls: true, dash: true, httpts: true, play_auth: true })}
        status={laddered(AV1)}
      />,
    );
    expect(stage()).toHaveTextContent(NO_AV1);
    expect(screen.getAllByText(NO_AV1)).toHaveLength(1);
    expect(radios()).toEqual([]);
    expect(video()).toBeNull();
    expect(engines).toHaveLength(0);
    // No token is offered for what cannot play.
    expect(screen.queryByRole('button', { name: PREVIEW })).toBeNull();
    expect(mints(calls)).toHaveLength(0);
  });

  it('with SRT on, a note above its tab names the codec', async () => {
    stubMse(lacking('av01'));
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, srt: true })} status={laddered(AV1)} />);
    expect(screen.getByRole('radio', { name: 'SRT' })).toBeChecked();
    expect(screen.getByRole('note')).toHaveTextContent(NO_AV1);
  });

  it('the DVR tab says the codec once, and reads no recording', async () => {
    stubMse(lacking('hvc1'));
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    renderUi(
      <PlayPanel
        name="cam1"
        resolved={stream({ hls: true, srt: true }, { dvr: { retention_hours: 24 } })}
        status={laddered(H265)}
      />,
    );
    expect(radios()).toEqual(['DVR', 'SRT']);
    expect(stage()).toHaveTextContent(NO_H265);
    expect(screen.getAllByText(NO_H265)).toHaveLength(1);
    expect(calls.some((c) => c.url.includes('/dvr'))).toBe(false);
    // On another tab the note says why nothing plays in the page.
    await userEvent.setup().click(screen.getByRole('radio', { name: 'SRT' }));
    expect(screen.getByRole('note')).toHaveTextContent(NO_H265);
  });

  it('while the DVR tab plays, the note says that it is the live rung that does not', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    stubMse(lacking('hvc1'));
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch((url) => (isDvrRead(url) ? json(200, rec(Date.now())) : json(500, {})));
    renderUi(
      <PlayPanel
        name="cam1"
        resolved={stream({ hls: true }, { dvr: { retention_hours: 24 } })}
        status={laddered(H265, H264)}
      />,
    );
    fireEvent.change(screen.getByLabelText('Play as'), { target: { value: 'cam1_r0' } });
    expect(radios()).toEqual(['DVR']);
    await vi.waitFor(() => expect(dvrEngines()).toHaveLength(1));
    expect(screen.getByRole('note')).toHaveTextContent(`cam1_r0 live: ${NO_H265}`);
  });

  it("Play as a rung follows that rung's codec", async () => {
    stubMse(lacking('hvc1'));
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true, httpts: true })} status={laddered(H265, H264)} />);
    expect(radios()).toEqual(['HLS (fMP4)']);
    await user.selectOptions(screen.getByLabelText('Play as'), 'cam1_r1');
    expect(radios()).toEqual(['HLS (fMP4)', 'HLS (TS)', 'HTTP-TS']);
    await user.selectOptions(screen.getByLabelText('Play as'), 'cam1_r0');
    expect(stage()).toHaveTextContent(NO_H265);
    expect(video()).toBeNull();
    // The way back stays.
    await user.selectOptions(screen.getByLabelText('Play as'), 'cam1');
    expect(video()).not.toBeNull();
  });
});

describe('PlayPanel: a playback policy', () => {
  const under = (code: string, outputs: Stream['outputs'] = { hls: true }) =>
    stream(outputs, { playback_policy: code });

  it('a policy that requires a token makes the panel need one: Play preview for an editor', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = servePolicy({ code: 'tok', requireToken: true });
    const user = userEvent.setup();
    renderUi(<PlayPanel name="cam1" resolved={under('tok', { hls: true, srt: true })} status={status()} />);
    const preview = await screen.findByRole('button', { name: PREVIEW });
    expect(engines).toHaveLength(0);
    expect(mints(calls)).toHaveLength(0);
    // Every URL needs the token, and the editor may mint one to give away.
    expect(document.querySelector('.play-now')?.textContent).toMatch(/token=xxxxx$/);
    expect(screen.getByRole('button', { name: 'Mint a play token' })).toBeInTheDocument();
    await user.click(preview);
    await waitFor(() => expect(engines).toHaveLength(1));
    expect(engines[0]?.url).toBe(`${H}/cam1/cmaf/master.m3u8?token=${TOKEN}`);
    expect(mints(calls)).toHaveLength(1);
  });

  it('a viewer on a require_token policy sees the token text and no player', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const { calls } = servePolicy({ code: 'tok', requireToken: true });
    renderUi(<PlayPanel name="cam1" resolved={under('tok')} status={status()} />);
    expect(await screen.findByText(NEEDS_TOKEN)).toBeInTheDocument();
    expect(video()).toBeNull();
    expect(engines).toHaveLength(0);
    expect(mints(calls)).toHaveLength(0);
  });

  it('a 403 on a stream with a policy names the policy and the reasons that grew', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let refused: Partial<PolicyStatus['refused']> = {};
    const { calls } = servePolicy({ code: 'geo-vn', status: () => refusedBy('geo-vn', refused) });
    renderUi(<PlayPanel name="cam1" resolved={under('geo-vn')} status={status()} />);
    await vi.waitFor(() => expect(engines).toHaveLength(1));
    await flush();
    expect(statusReads(calls)).toHaveLength(1);

    refused = { domain_not_allowed: 1 };
    act(() => engines[0]?.refuse(403));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'The media server refused this stream: its playback policy geo-vn does not allow this browser.',
    );
    expect(statusReads(calls)).toHaveLength(1);
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(statusReads(calls)).toHaveLength(2);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The media server refused this stream: its playback policy geo-vn refused it (page domain not allowed).',
    );
    // Not retried, and Retry stays.
    await advance(60_000);
    expect(engines).toHaveLength(1);
    expect(mints(calls)).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('a second refusal counts from the last read, not from the first', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let refused: Partial<PolicyStatus['refused']> = { country_denied: 40 };
    servePolicy({ code: 'geo-vn', status: () => refusedBy('geo-vn', refused) });
    renderUi(<PlayPanel name="cam1" resolved={under('geo-vn')} status={status()} />);
    await vi.waitFor(() => expect(engines).toHaveLength(1));
    await flush();
    refused = { country_denied: 40, domain_not_allowed: 1 };
    act(() => engines[0]?.refuse(403));
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent('(page domain not allowed)');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await vi.waitFor(() => expect(engines).toHaveLength(2));
    refused = { country_denied: 40, domain_not_allowed: 1, ip_denied: 1 };
    act(() => engines[1]?.refuse(403));
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent('refused it (address denied).');
  });

  it('a status read between the start of the play and its refusal does not hide the reason', async () => {
    // A play that is refused never starts: its promise waits.
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockReturnValue(new Promise(() => {}));
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let refused: Partial<PolicyStatus['refused']> = { country_denied: 40 };
    const { calls } = servePolicy({ code: 'geo-vn', status: () => refusedBy('geo-vn', refused) });
    const { client } = renderUi(<PlayPanel name="cam1" resolved={under('geo-vn')} status={status()} />);
    await vi.waitFor(() => expect(engines).toHaveLength(1));
    // dash.js asks three times before it gives up: a session.refused event reads the status meanwhile.
    refused = { country_denied: 40, domain_not_allowed: 1 };
    await act(() => client.invalidateQueries({ predicate: (q) => q.queryKey.includes('policy-status') }));
    await flush();
    expect(statusReads(calls)).toHaveLength(2);
    act(() => engines[0]?.refuse(403));
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent('refused it (page domain not allowed).');
  });

  it('a stream refused while it plays blames no refusal from before: the policy counted none', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let refused: Partial<PolicyStatus['refused']> = {};
    servePolicy({ code: 'geo-vn', status: () => refusedBy('geo-vn', refused) });
    const { client } = renderUi(<PlayPanel name="cam1" resolved={under('geo-vn')} status={status()} />);
    await vi.waitFor(() => expect(engines).toHaveLength(1));
    fireEvent(video() as HTMLVideoElement, new Event('playing'));
    // Other viewers are refused meanwhile, and the page reads it.
    refused = { ip_denied: 9 };
    await act(() => client.invalidateQueries({ predicate: (q) => q.queryKey.includes('policy-status') }));
    await flush();
    act(() => engines[0]?.refuse(403));
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The media server refused this stream (HTTP 403). Its playback policy geo-vn counted no refusal: the viewer may have been kicked, or the token refused.',
    );
  });

  it("nothing plays before the policy's counts are read once, and a failed read holds nothing up", async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    let answer: (r: Response) => void = () => {};
    servePolicy({ code: 'geo', status: () => new Promise<Response>((r) => (answer = r)) });
    renderUi(<PlayPanel name="cam1" resolved={under('geo')} status={status()} />);
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.getByText(READING_POLICY_TEXT)).toBeInTheDocument();
    expect(engines).toHaveLength(0);
    await act(async () => answer(json(500, { error: { code: 'internal', message: 'no' } })));
    await waitFor(() => expect(engines).toHaveLength(1));
  });

  it('a refused token preview says why and mints nothing more', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let refused: Partial<PolicyStatus['refused']> = {};
    const { calls } = servePolicy({ code: 'tok', requireToken: true, status: () => refusedBy('tok', refused) });
    renderUi(<PlayPanel name="cam1" resolved={under('tok')} status={status()} />);
    await vi.waitFor(() => expect(screen.getByRole('button', { name: PREVIEW })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: PREVIEW }));
    await vi.waitFor(() => expect(engines).toHaveLength(1));
    refused = { ip_not_allowed: 1 };
    act(() => engines[0]?.refuse(403));
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent('its playback policy tok refused it (address not allowed).');
    expect(mints(calls)).toHaveLength(1);
    expect(document.body.innerHTML).not.toContain('SECRETSIG');
  });

  it('a status that cannot be read after the refusal keeps the policy text', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let down = false;
    servePolicy({
      code: 'geo-vn',
      status: () => (down ? json(500, { error: { code: 'internal', message: 'no' } }) : refusedBy('geo-vn', {})),
    });
    renderUi(<PlayPanel name="cam1" resolved={under('geo-vn')} status={status()} />);
    await vi.waitFor(() => expect(engines).toHaveLength(1));
    await flush();
    down = true;
    act(() => engines[0]?.refuse(403));
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent('its playback policy geo-vn does not allow this browser.');
  });

  it("a 403 with no policy keeps today's text", async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true })} status={status()} />);
    await waitFor(() => expect(engines).toHaveLength(1));
    act(() => engines[0]?.refuse(403));
    expect(screen.getByRole('alert')).toHaveTextContent('The media server refused this stream (HTTP 403).');
  });

  it('while the policy reads, the panel waits', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    let answer: (r: Response) => void = () => {};
    servePolicy({ code: 'geo', document: () => new Promise<Response>((r) => (answer = r)) });
    renderUi(<PlayPanel name="cam1" resolved={under('geo')} status={status()} />);
    expect(screen.getByText(READING_POLICY_TEXT)).toHaveAttribute('aria-busy', 'true');
    expect(video()).toBeNull();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(engines).toHaveLength(0);
    await act(async () => answer(json(200, policy('geo'))));
    await waitFor(() => expect(engines).toHaveLength(1));
    expect(screen.queryByText(READING_POLICY_TEXT)).toBeNull();
  });

  it('a policy that cannot be read counts as no token, and reading it again never stops the player', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    // The first read answers at once, a read again only after 80 ms: long enough to render while pending.
    let first = true;
    const notFound = () => json(404, { error: { code: 'not_found' } });
    const { calls } = servePolicy({
      code: 'geo',
      document: () => {
        if (first) {
          first = false;
          return notFound();
        }
        return new Promise<Response>((r) => setTimeout(() => r(notFound()), 80));
      },
    });
    const { client } = renderUi(<PlayPanel name="cam1" resolved={under('geo')} status={status()} />);
    await waitFor(() => expect(engines).toHaveLength(1));
    const reads = () => calls.filter((c) => c.url.endsWith(`${POLICIES}geo`)).length;
    expect(reads()).toBe(1);
    // What config.applied or a window focus does: a failed read starts over as pending.
    act(() => {
      void client.invalidateQueries();
    });
    await waitFor(() => expect(reads()).toBe(2));
    await act(() => new Promise((r) => setTimeout(r, 200)));
    expect(screen.queryByText(READING_POLICY_TEXT)).toBeNull();
    expect(engines).toHaveLength(1);
    expect(engines[0]?.destroyed).toBe(false);
  });

  it('a stream without a policy plays at once, with no policy read', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(500, {}));
    renderUi(<PlayPanel name="cam1" resolved={stream({ hls: true })} status={status()} />);
    expect(video()).not.toBeNull();
    expect(screen.queryByText(READING_POLICY_TEXT)).toBeNull();
    await waitFor(() => expect(engines).toHaveLength(1));
    expect(calls.filter((c) => c.url.includes(POLICIES))).toHaveLength(0);
  });

  it('the DVR tab: a require_token policy blocks a viewer, and a refusal names the policy', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    servePolicy({ code: 'tok', requireToken: true });
    const { unmount } = renderUi(<PlayPanel name="cam1" resolved={{ ...under('tok'), ...DVR_ON }} status={status()} />);
    await vi.waitFor(() => expect(screen.getByRole('radio', { name: 'DVR' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('radio', { name: 'DVR' }));
    expect(screen.getByText(NEEDS_TOKEN)).toBeInTheDocument();
    unmount();

    let refused: Partial<PolicyStatus['refused']> = {};
    servePolicy({ code: 'geo-vn', status: () => refusedBy('geo-vn', refused) });
    renderUi(<PlayPanel name="cam1" resolved={{ ...under('geo-vn'), ...DVR_ON }} status={status()} />);
    await vi.waitFor(() => expect(screen.getByRole('radio', { name: 'DVR' })).toBeInTheDocument());
    await chooseDvr();
    refused = { country_not_allowed: 1 };
    act(() => dvrEngines()[0]?.refuse(403));
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The media server refused this stream: its playback policy geo-vn refused it (country not allowed).',
    );
  });

  it('the DVR tab: a status read between the start of the play and its refusal does not hide the reason', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    let refused: Partial<PolicyStatus['refused']> = { country_denied: 40 };
    const { calls } = servePolicy({ code: 'geo-vn', status: () => refusedBy('geo-vn', refused) });
    const { client } = renderUi(
      <PlayPanel name="cam1" resolved={{ ...under('geo-vn'), ...DVR_ON }} status={status()} />,
    );
    await vi.waitFor(() => expect(screen.getByRole('radio', { name: 'DVR' })).toBeInTheDocument());
    // The live play started well: what its start counted is done with, and only the DVR's own start tells.
    await vi.waitFor(() => expect(engines.length).toBeGreaterThan(0));
    fireEvent(video() as HTMLVideoElement, new Event('playing'));
    await chooseDvr();
    const reads = statusReads(calls).length;
    refused = { country_denied: 40, domain_not_allowed: 1 };
    await act(() => client.invalidateQueries({ predicate: (q) => q.queryKey.includes('policy-status') }));
    await flush();
    expect(statusReads(calls)).toHaveLength(reads + 1);
    act(() => dvrEngines()[0]?.refuse(403));
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent('refused it (page domain not allowed).');
  });
});
