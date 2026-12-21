import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DvrInfo, Status, Stream } from '../../api/queries';
import { signOut } from '../../api/session';
import { type FetchCall, json, mockFetch } from '../../test/http';
import { lacking, stubMse } from '../../test/players';
import { renderUi, signInAs } from '../../test/render';
import { policy, policyStatus, renditionStat, statsStatus, trackStat } from '../../test/v201';
import { MAX_DUR_SEC, NEEDS_TOKEN, selectionOf, TEXT, Timeline } from './Timeline';

type PlayerProps = {
  src: { type: 'hls' | 'dash'; url: string };
  needsToken: boolean;
  label: string;
  recorded?: boolean;
};
const players = vi.hoisted(() => ({
  props: [] as PlayerProps[],
  /** Render the real Player (on the fake hls.js below) instead of the stand-in. */
  real: false,
  hls: [] as { url: string; destroyed: boolean; emit(event: string, data: unknown): void }[],
}));

// The real Player is tested on its own; this one records what it was given
// and puts nothing of the URL in the DOM. The hidden-resume test asks for
// the real one, which plays through the fake hls.js.
vi.mock('../play/Player', async (importOriginal) => {
  const real = await importOriginal<typeof import('../play/Player')>();
  return {
    Player: (p: PlayerProps) => {
      players.props.push(p);
      return players.real ? <real.Player {...p} /> : <div data-testid="player" />;
    },
  };
});
vi.mock('hls.js', () => ({
  default: class {
    static Events = { ERROR: 'hlsError' };
    static ErrorTypes = { MEDIA_ERROR: 'mediaError' };
    handlers: ((event: string, data: unknown) => void)[] = [];
    entry = {
      url: '',
      destroyed: false,
      emit: (event: string, data: unknown) => {
        for (const h of this.handlers) h(event, data);
      },
    };
    playingDate = null;
    constructor() {
      players.hls.push(this.entry);
    }
    on(_event: string, h: (event: string, data: unknown) => void) {
      this.handlers.push(h);
    }
    loadSource(url: string) {
      this.entry.url = url;
    }
    attachMedia(media: HTMLMediaElement) {
      media.src = 'blob:http://localhost/5d1e';
    }
    destroy() {
      this.entry.destroyed = true;
    }
  },
}));
vi.mock('hls.js/dist/hls.worker.js?url', () => ({ default: '/assets/hls.worker-abc.js' }));

const TOKEN = '1796120100.console.SECRETSIGNATUREvalue';
const NOW = Date.UTC(2026, 11, 7, 12, 0, 30);
/** The view's end: now rounded up to the minute, in Unix seconds. */
const ANCHOR = Date.UTC(2026, 11, 7, 12, 1, 0) / 1000;
const iso = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 7, h, m)).toISOString();
const sec = (h: number, m = 0) => Date.UTC(2026, 11, 7, h, m) / 1000;

function dvr(over: Partial<DvrInfo> = {}): DvrInfo {
  return {
    enabled: true,
    attached: true,
    recording: true,
    size_bytes: 3 * 1024 ** 3,
    retention_hours: 24,
    max_size_mb: 20480,
    oldest: iso(10),
    newest: iso(11, 58),
    ranges: [
      { from: iso(10), to: iso(11) },
      { from: iso(11, 10), to: iso(11, 58) },
    ],
    gaps: [{ start: iso(11), end: iso(11, 10) }],
    truncated: false,
    segments: 1200,
    dropped: { queue: 0, write: 0, empty: 0 },
    ...over,
  };
}

const OPEN: Stream = { name: 'cam1', outputs: { hls: true, dash: true } };
const PROTECTED: Stream = { name: 'cam1', outputs: { hls: true, play_auth: true } };

function serve(info: DvrInfo | (() => Response), resolved: Stream = OPEN, lifeMs = 900_000, st?: Status) {
  return mockFetch((url, init) => {
    const path = new URL(url).pathname;
    if (path === '/api/v1/streams/cam1/token' && init.method === 'POST')
      return json(200, { token: TOKEN, expires_at: new Date(Date.now() + lifeMs).toISOString() });
    if (path === '/api/v1/streams/cam1/resolved') return json(200, resolved);
    if (path === '/api/v1/streams/cam1/status' && st !== undefined) return json(200, st);
    if (path === '/api/v1/streams/cam1/dvr') return typeof info === 'function' ? info() : json(200, info);
    return json(404, { error: { code: 'not_found', message: 'no such route' } });
  });
}

const dvrReads = (calls: FetchCall[]) =>
  calls.filter((c) => new URL(c.url).pathname === '/api/v1/streams/cam1/dvr').map((c) => new URL(c.url).search);
const lastPlayer = () => players.props[players.props.length - 1];
const mintCount = (calls: FetchCall[]) => calls.filter((c) => c.url.endsWith('/api/v1/streams/cam1/token')).length;
const PLAY_PREVIEW = 'Play preview (mints a 15-min token)';

beforeEach(() => {
  players.props.length = 0;
  players.real = false;
  players.hls.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  // A browser with MSE, as the pinned Chromium (Task 0's P1); jsdom has none.
  stubMse();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  signOut('user');
  delete (document as { visibilityState?: unknown }).visibilityState;
});

describe('selectionOf', () => {
  it('whole seconds, ordered, at least 1 s and at most 6 h', () => {
    expect(selectionOf(10_500, 2_000)).toEqual({ from: 2, dur: 9, cut: false });
    expect(selectionOf(5_000, 5_000)).toEqual({ from: 5, dur: 1, cut: false });
    expect(selectionOf(0, 8 * 3600_000)).toEqual({ from: 0, dur: MAX_DUR_SEC, cut: true });
  });
});

describe('Timeline', () => {
  it('ranges as bars, gaps hatched, truncated noted', async () => {
    await signInAs('viewer');
    serve(dvr({ truncated: true }));
    renderUi(<Timeline name="cam1" />);
    const track = await screen.findByTestId('dvr-track');
    expect(track.querySelectorAll('[data-kind="range"]')).toHaveLength(2);
    const gaps = track.querySelectorAll('[data-kind="gap"]');
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toHaveClass('dvr-gap');
    expect(track.querySelector('[data-kind="tail"]')).toBeNull();
    expect(screen.getByText(/only the newest 1000 are shown/)).toBeInTheDocument();
    expect(screen.getByText('2 ranges, 1 gap')).toBeInTheDocument();
    expect(screen.getByText('Recording', { selector: '.lamp-word' })).toBeInTheDocument();
    // The cap is quieter than the size, in a span of its own.
    expect([...document.querySelectorAll('.dvr-fact')].some((f) => f.textContent === '3.0 GiB of 20.0 GiB')).toBe(true);
    // The 6 h view: 06:01 to 12:01 UTC; the first bar starts at 10:00, two thirds in.
    const first = track.querySelector('[data-kind="range"]') as HTMLElement;
    expect(Number.parseFloat(first.style.left)).toBeCloseTo((3540 / 21600) * 100 + 50, 1);
  });

  it('recording false while enabled and attached: "No media is arriving" with a hollow tail', async () => {
    await signInAs('viewer');
    serve(dvr({ recording: false }));
    renderUi(<Timeline name="cam1" />);
    const track = await screen.findByTestId('dvr-track');
    expect(screen.getAllByText(/No media is arriving/).length).toBeGreaterThan(0);
    const tail = track.querySelector('[data-kind="tail"]');
    expect(tail).toHaveClass('dvr-tail');
    expect(screen.getByText(/No media is arriving since/)).toBeInTheDocument();
  });

  it('no tail while detached or off, and each state names itself', async () => {
    await signInAs('viewer');
    serve(dvr({ recording: false, attached: false }));
    const { unmount } = renderUi(<Timeline name="cam1" />);
    const track = await screen.findByTestId('dvr-track');
    expect(track.querySelector('[data-kind="tail"]')).toBeNull();
    expect(screen.getByText("Not recording: the stream isn't running")).toBeInTheDocument();
    unmount();

    serve(dvr({ enabled: false, attached: false, recording: false }));
    renderUi(<Timeline name="cam1" />);
    expect(await screen.findByText('DVR is off')).toBeInTheDocument();
    expect(screen.getByText(TEXT.off)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Play from start/ })).not.toBeInTheDocument();
  });

  it('presets 1 h, 6 h, 24 h, all', async () => {
    await signInAs('viewer');
    const { calls } = serve(dvr());
    const user = userEvent.setup();
    renderUi(<Timeline name="cam1" />);
    const group = await screen.findByRole('group', { name: 'Time span' });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['1 h', '6 h', '24 h', 'All']);
    expect(within(group).getByRole('button', { name: '6 h' })).toHaveAttribute('aria-pressed', 'true');
    expect(dvrReads(calls)[0]).toBe(`?from=${ANCHOR - 21600}&to=${ANCHOR}&limit=1000`);

    await user.click(within(group).getByRole('button', { name: '1 h' }));
    await waitFor(() => expect(dvrReads(calls).at(-1)).toBe(`?from=${ANCHOR - 3600}&to=${ANCHOR}&limit=1000`));
    expect(within(group).getByRole('button', { name: '1 h' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: '6 h' })).toHaveAttribute('aria-pressed', 'false');

    await user.click(within(group).getByRole('button', { name: '24 h' }));
    await waitFor(() => expect(dvrReads(calls).at(-1)).toBe(`?from=${ANCHOR - 86400}&to=${ANCHOR}&limit=1000`));

    await user.click(within(group).getByRole('button', { name: 'All' }));
    await waitFor(() => expect(dvrReads(calls).at(-1)).toBe('?limit=1000'));
    // All runs from the oldest range to now.
    const first = (await screen.findByTestId('dvr-track')).querySelector('[data-kind="range"]') as HTMLElement;
    expect(Number.parseFloat(first.style.left)).toBe(0);
  });

  it('a selected range plays /dvr/<n>/index.m3u8?from=&dur= with dur ≤ 21600', async () => {
    await signInAs('viewer');
    serve(dvr({ ranges: [{ from: iso(2), to: iso(10) }], gaps: [], oldest: iso(2), newest: iso(10) }));
    const user = userEvent.setup();
    renderUi(<Timeline name="cam1" />);
    await user.click(await screen.findByRole('button', { name: /Play from start/ }));
    await screen.findByTestId('player');
    expect(lastPlayer()?.src).toEqual({
      type: 'hls',
      url: `http://10.0.0.5:8080/dvr/cam1/index.m3u8?from=${sec(2)}&dur=${MAX_DUR_SEC}`,
    });
    expect(lastPlayer()?.needsToken).toBe(false);
    expect(screen.getByText(TEXT.cut)).toBeInTheDocument();
    expect(screen.getByText(`http://10.0.0.5:8080/dvr/cam1/index.m3u8?from=${sec(2)}&dur=21600`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
  });

  it('a drag on the track selects a span, a click on a bar selects to its end, and the fields set one', async () => {
    await signInAs('viewer');
    serve(dvr());
    const user = userEvent.setup();
    renderUi(<Timeline name="cam1" />);
    const track = await screen.findByTestId('dvr-track');
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 44,
      right: 1000,
      bottom: 44,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    // 6 h from ANCHOR - 21600: 100 px is 2160 s in.
    fireEvent.pointerDown(track, { clientX: 100, button: 0, pointerId: 1 });
    fireEvent.pointerMove(track, { clientX: 300, pointerId: 1 });
    expect(track.querySelector('[data-kind="selection"]')).not.toBeNull();
    fireEvent.pointerUp(track, { clientX: 300, pointerId: 1 });
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(lastPlayer()?.src.url).toBe(
      `http://10.0.0.5:8080/dvr/cam1/index.m3u8?from=${ANCHOR - 21600 + 2160}&dur=4320`,
    );
    expect(track.querySelector('[data-kind="selection"]')).not.toBeNull();

    // A click on the bar of 10:00 to 11:00, at 10:30 (x = (10:30 - 06:01) / 6 h).
    const x = ((sec(10, 30) - (ANCHOR - 21600)) / 21600) * 1000;
    fireEvent.pointerDown(track, { clientX: x, button: 0, pointerId: 2 });
    fireEvent.pointerUp(track, { clientX: x, pointerId: 2 });
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Play' }));
    const url = new URL(lastPlayer()?.src.url ?? '');
    expect(Number(url.searchParams.get('from')) + Number(url.searchParams.get('dur'))).toBe(sec(11));

    // The fields: a length typed in minutes.
    const len = screen.getByRole('spinbutton', { name: 'Length in minutes' });
    await user.clear(len);
    await user.type(len, '1.5');
    expect(len).toHaveValue(1.5);
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(new URL(lastPlayer()?.src.url ?? '').searchParams.get('dur')).toBe('90');
    const from = screen.getByLabelText('From');
    fireEvent.change(from, { target: { value: '2026-12-07T09:30:00' } });
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(new URL(lastPlayer()?.src.url ?? '').searchParams.get('from')).toBe(
      String(new Date(2026, 11, 7, 9, 30).getTime() / 1000),
    );
  });

  it('protected: preview token (editor) or the needs-a-token text (viewer)', async () => {
    await signInAs('editor');
    const { calls } = serve(dvr(), PROTECTED);
    const user = userEvent.setup();
    const { unmount } = renderUi(<Timeline name="cam1" />);
    const plays = await screen.findAllByRole('button', { name: /Play from start/ });
    await user.click(plays[0] as HTMLElement);
    await user.click(await screen.findByRole('button', { name: PLAY_PREVIEW }));
    await screen.findByTestId('player');
    const mint = calls.find((c) => c.url.endsWith('/api/v1/streams/cam1/token')) as FetchCall;
    expect(JSON.parse(String(mint.init.body))).toEqual({ ttl_sec: 900, id: 'console' });
    expect(lastPlayer()?.needsToken).toBe(true);
    expect(lastPlayer()?.src.url).toBe(
      `http://10.0.0.5:8080/dvr/cam1/index.m3u8?from=${sec(11, 10)}&dur=2880&token=${encodeURIComponent(TOKEN)}`,
    );
    expect(document.body.textContent).not.toContain(TOKEN);
    expect(document.body.textContent).toContain('token=xxxxx');
    unmount();
    signOut('user');

    await signInAs('viewer');
    const viewer = serve(dvr(), PROTECTED);
    renderUi(<Timeline name="cam1" />);
    expect(await screen.findByText(NEEDS_TOKEN)).toBeInTheDocument();
    // The table lists the ranges, with no Play that couldn't play.
    expect(screen.getAllByRole('row').length).toBeGreaterThan(1);
    expect(screen.queryByRole('button', { name: /Play from start/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
    expect(viewer.calls.some((c) => c.url.endsWith('/token'))).toBe(false);
  });

  it('a protected selection shows Play preview and mints nothing before the click', async () => {
    await signInAs('editor');
    const { calls } = serve(dvr(), PROTECTED);
    const user = userEvent.setup();
    renderUi(<Timeline name="cam1" />);
    const plays = await screen.findAllByRole('button', { name: /Play from start/ });
    await user.click(plays[0] as HTMLElement);
    expect(await screen.findByRole('button', { name: PLAY_PREVIEW })).toBeInTheDocument();
    // Give a mint on mount every chance to happen.
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(mintCount(calls)).toBe(0);
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
    // Nothing plays yet: Stop waits for the player.
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: PLAY_PREVIEW }));
    await screen.findByTestId('player');
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });

  it('a failed mint says why, and Try again mints again and plays', async () => {
    await signInAs('editor');
    let fail = true;
    const { calls } = mockFetch((url, init) => {
      const path = new URL(url).pathname;
      if (path === '/api/v1/streams/cam1/token' && init.method === 'POST') {
        if (fail) return json(500, { error: { code: 'internal', message: 'mint failed' } });
        return json(200, { token: TOKEN, expires_at: new Date(Date.now() + 900_000).toISOString() });
      }
      if (path === '/api/v1/streams/cam1/resolved') return json(200, PROTECTED);
      if (path === '/api/v1/streams/cam1/dvr') return json(200, dvr());
      return json(404, { error: { code: 'not_found', message: 'no such route' } });
    });
    const user = userEvent.setup();
    renderUi(<Timeline name="cam1" />);
    const plays = await screen.findAllByRole('button', { name: /Play from start/ });
    await user.click(plays[0] as HTMLElement);
    await user.click(await screen.findByRole('button', { name: PLAY_PREVIEW }));
    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement();
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
    expect(mintCount(calls)).toBe(1);
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByTestId('player');
    expect(mintCount(calls)).toBe(2);
    expect(new URL(lastPlayer()?.src.url ?? '').searchParams.get('token')).toBe(TOKEN);
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  describe('codecs', () => {
    const H265 = 'hvc1.1.6.L93.B0,mp4a.40.2';
    const hevcSource = [trackStat({ codec: 'h265', codecs: 'hvc1.1.6.L93.B0' })];
    const rung = (label: string, codecs: string) => renditionStat(label, { codecs });

    it('a DVR recording the browser cannot decode says so', async () => {
      stubMse(lacking('hvc1'));
      await signInAs('editor');
      const st = statsStatus('cam1', { renditions: [rung('720p', H265), rung('540p', H265)] });
      const { calls } = serve(dvr(), PROTECTED, undefined, st);
      renderUi(<Timeline name="cam1" />);
      expect(await screen.findByText('This browser cannot play H.265 Main.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Play from start/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: PLAY_PREVIEW })).not.toBeInTheDocument();
      expect(screen.queryByTestId('player')).not.toBeInTheDocument();
      expect(mintCount(calls)).toBe(0);
    });

    it('until the status is read no range offers Play; a failed read offers it, and reading it again keeps it', async () => {
      stubMse(lacking('hvc1'));
      await signInAs('viewer');
      let answer: (r: Response) => void = () => {};
      let failed = false;
      const { calls } = mockFetch((url) => {
        const path = new URL(url).pathname;
        if (path.endsWith('/resolved')) return json(200, OPEN);
        if (path.endsWith('/dvr')) return json(200, dvr());
        if (failed) return new Promise<Response>(() => {});
        return new Promise<Response>((r) => (answer = r));
      });
      const { client } = renderUi(<Timeline name="cam1" />);
      expect(await screen.findByText('Reading the stream…')).toBeInTheDocument();
      await waitFor(() => expect(calls.some((c) => c.url.endsWith('/cam1/resolved'))).toBe(true));
      await act(() => new Promise((r) => setTimeout(r, 50)));
      expect(screen.queryByRole('button', { name: /Play from start/ })).toBeNull();
      failed = true;
      await act(async () => answer(json(404, { error: { code: 'not_found', message: 'no' } })));
      expect((await screen.findAllByRole('button', { name: /Play from start/ })).length).toBeGreaterThan(0);
      // What a window focus does: the failed read starts over as pending.
      act(() => void client.invalidateQueries({ predicate: (q) => q.queryKey.includes('status') }));
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(screen.getAllByRole('button', { name: /Play from start/ }).length).toBeGreaterThan(0);
    });

    it('a laddered DVR plays when one rung plays', async () => {
      stubMse(lacking('hvc1'));
      await signInAs('viewer');
      const st = statsStatus('cam1', {
        tracks: hevcSource,
        renditions: [rung('720p', H265), rung('360p', 'avc1.64001F,mp4a.40.2')],
      });
      const { calls } = serve(dvr(), OPEN, undefined, st);
      const user = userEvent.setup();
      renderUi(<Timeline name="cam1" />);
      const plays = await screen.findAllByRole('button', { name: /Play from start/ });
      await waitFor(() => expect(calls.some((c) => c.url.endsWith('/streams/cam1/status'))).toBe(true));
      await user.click(plays[0] as HTMLElement);
      expect(await screen.findByTestId('player')).toBeInTheDocument();
      expect(screen.queryByText(/This browser cannot play/)).not.toBeInTheDocument();
    });
  });

  describe('a playback policy', () => {
    /** cam1 under policy code; its status answers refused() and its document answers document(). */
    function servePolicy(
      code: string,
      o: { requireToken?: boolean; refused?: () => object; document?: () => Response | Promise<Response> } = {},
    ) {
      return mockFetch((url, init) => {
        const path = new URL(url).pathname;
        if (path === '/api/v1/streams/cam1/token' && init.method === 'POST')
          return json(200, { token: TOKEN, expires_at: new Date(Date.now() + 900_000).toISOString() });
        if (path === '/api/v1/streams/cam1/resolved') return json(200, { ...OPEN, playback_policy: code });
        if (path === '/api/v1/streams/cam1/dvr') return json(200, dvr());
        if (path === `/api/v1/policies/${code}`)
          return o.document?.() ?? json(200, policy(code, o.requireToken === true ? { require_token: true } : {}));
        if (path === `/api/v1/policies/${code}/status`)
          return json(200, policyStatus(code, { refused: { ...policyStatus(code).refused, ...o.refused?.() } }));
        return json(404, { error: { code: 'not_found', message: 'no such route' } });
      });
    }

    it('a require_token policy makes a DVR selection need a token', async () => {
      await signInAs('editor');
      const { calls } = servePolicy('tok', { requireToken: true });
      const user = userEvent.setup();
      const { unmount } = renderUi(<Timeline name="cam1" />);
      const plays = await screen.findAllByRole('button', { name: /Play from start/ });
      await user.click(plays[0] as HTMLElement);
      const preview = await screen.findByRole('button', { name: PLAY_PREVIEW });
      expect(mintCount(calls)).toBe(0);
      expect(screen.queryByTestId('player')).not.toBeInTheDocument();
      await user.click(preview);
      await screen.findByTestId('player');
      expect(lastPlayer()?.needsToken).toBe(true);
      expect(lastPlayer()?.src.url).toContain(`&token=${encodeURIComponent(TOKEN)}`);
      expect(mintCount(calls)).toBe(1);
      unmount();
      signOut('user');

      await signInAs('viewer');
      servePolicy('tok', { requireToken: true });
      renderUi(<Timeline name="cam1" />);
      expect(await screen.findByText(NEEDS_TOKEN)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Play from start/ })).not.toBeInTheDocument();
    });

    it('while the policy reads, nothing plays', async () => {
      await signInAs('viewer');
      let answer: (r: Response) => void = () => {};
      servePolicy('geo', { document: () => new Promise<Response>((r) => (answer = r)) });
      renderUi(<Timeline name="cam1" />);
      expect(await screen.findByText("Reading the stream's playback policy…")).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Play from start/ })).not.toBeInTheDocument();
      await act(async () => answer(json(200, policy('geo'))));
      expect((await screen.findAllByRole('button', { name: /Play from start/ })).length).toBeGreaterThan(0);
    });

    it('a refusal names the policy and why, and Play again stays', async () => {
      players.real = true;
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
      await signInAs('viewer');
      let refused: object = {};
      servePolicy('geo-vn', { refused: () => refused });
      const user = userEvent.setup();
      renderUi(<Timeline name="cam1" />);
      const plays = await screen.findAllByRole('button', { name: /Play from start/ });
      await user.click(plays[0] as HTMLElement);
      await waitFor(() => expect(players.hls).toHaveLength(1));
      refused = { country_not_allowed: 1 };
      act(() => {
        players.hls[0]?.emit('hlsError', {
          fatal: true,
          type: 'networkError',
          details: 'manifestLoadError',
          response: { code: 403 },
        });
      });
      await waitFor(
        () =>
          expect(screen.getByRole('alert')).toHaveTextContent(
            'The media server refused this stream: its playback policy geo-vn refused it (country not allowed).',
          ),
        { timeout: 4000 },
      );
      expect(screen.getByRole('button', { name: 'Play again' })).toBeInTheDocument();
    });

    it('a status read between the start of the play and its refusal does not hide the reason', async () => {
      players.real = true;
      // A play that is refused never starts: its promise waits.
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockReturnValue(new Promise(() => {}));
      await signInAs('viewer');
      let refused: object = { country_denied: 40 };
      const { calls } = servePolicy('geo-vn', { refused: () => refused });
      const reads = () => calls.filter((c) => c.url.endsWith('/policies/geo-vn/status')).length;
      const user = userEvent.setup();
      const { client } = renderUi(<Timeline name="cam1" />);
      const plays = await screen.findAllByRole('button', { name: /Play from start/ });
      await user.click(plays[0] as HTMLElement);
      await waitFor(() => expect(players.hls).toHaveLength(1));
      const before = reads();
      refused = { country_denied: 40, domain_not_allowed: 1 };
      await act(() => client.invalidateQueries({ predicate: (q) => q.queryKey.includes('policy-status') }));
      expect(reads()).toBe(before + 1);
      // The answer has reached the page.
      await act(() => new Promise((r) => setTimeout(r, 50)));
      act(() => {
        players.hls[0]?.emit('hlsError', {
          fatal: true,
          type: 'networkError',
          details: 'manifestLoadError',
          response: { code: 403 },
        });
      });
      await waitFor(
        () => expect(screen.getByRole('alert')).toHaveTextContent('refused it (page domain not allowed).'),
        { timeout: 4000 },
      );
    });
  });

  it('one mint per visit: a second selection reuses the token', async () => {
    await signInAs('editor');
    const { calls } = serve(dvr(), PROTECTED);
    const user = userEvent.setup();
    renderUi(<Timeline name="cam1" />);
    const plays = await screen.findAllByRole('button', { name: /Play from start/ });
    await user.click(plays[0] as HTMLElement);
    await user.click(await screen.findByRole('button', { name: PLAY_PREVIEW }));
    await screen.findByTestId('player');
    const first = new URL(lastPlayer()?.src.url ?? '');
    expect(first.searchParams.get('token')).toBe(TOKEN);
    await user.click(plays[1] as HTMLElement);
    await waitFor(() => expect(lastPlayer()?.src.url).not.toBe(first.href));
    const second = new URL(lastPlayer()?.src.url ?? '');
    expect(second.searchParams.get('from')).not.toBe(first.searchParams.get('from'));
    expect(second.searchParams.get('token')).toBe(TOKEN);
    expect(screen.queryByRole('button', { name: PLAY_PREVIEW })).not.toBeInTheDocument();
    expect(mintCount(calls)).toBe(1);
  });

  it('after expiry, Play again mints once', async () => {
    await signInAs('editor');
    const { calls } = serve(dvr(), PROTECTED, 2000);
    const user = userEvent.setup();
    renderUi(<Timeline name="cam1" />);
    const plays = await screen.findAllByRole('button', { name: /Play from start/ });
    await user.click(plays[0] as HTMLElement);
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      shouldAdvanceTime: true,
    });
    vi.setSystemTime(NOW);
    await user.click(await screen.findByRole('button', { name: PLAY_PREVIEW }));
    await screen.findByTestId('player');
    expect(mintCount(calls)).toBe(1);
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(await screen.findByText('Preview ended: its token expired. Play again.')).toBeInTheDocument();
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
    expect(mintCount(calls)).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Play again' }));
    await screen.findByTestId('player');
    expect(mintCount(calls)).toBe(2);
    expect(new URL(lastPlayer()?.src.url ?? '').searchParams.get('token')).toBe(TOKEN);
  });

  it("a viewer sees why a protected selection can't play", async () => {
    await signInAs('viewer');
    const { calls } = serve(dvr(), PROTECTED);
    renderUi(<Timeline name="cam1" />);
    const stage = (await screen.findByText(NEEDS_TOKEN)).closest('.dvr-stage') as HTMLElement;
    expect(stage).not.toBeNull();
    expect(NEEDS_TOKEN).toBe('This stream needs a play token. An editor or a token user can mint one.');
    expect(within(stage).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: PLAY_PREVIEW })).not.toBeInTheDocument();
    expect(mintCount(calls)).toBe(0);
  });

  it('a selection on the DVR page resumes where it was after a hidden spell', async () => {
    players.real = true;
    let visibility: DocumentVisibilityState = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    const show = (v: DocumentVisibilityState) => {
      visibility = v;
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    };
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    await signInAs('editor');
    const { calls } = serve(dvr(), PROTECTED);
    const mints = () => calls.filter((c) => c.url.endsWith('/api/v1/streams/cam1/token')).length;
    const user = userEvent.setup();
    renderUi(<Timeline name="cam1" />);
    const plays = await screen.findAllByRole('button', { name: /Play from start/ });
    await user.click(plays[0] as HTMLElement);
    await user.click(await screen.findByRole('button', { name: PLAY_PREVIEW }));
    await waitFor(() => expect(players.hls).toHaveLength(1));
    expect(lastPlayer()?.recorded).toBe(true);
    const url = players.hls[0]?.url ?? '';
    expect(url).toMatch(/\/dvr\/cam1\/index\.m3u8\?from=\d+&dur=\d+&token=/);
    expect(mints()).toBe(1);
    const video = document.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 30 });

    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      shouldAdvanceTime: true,
    });
    vi.setSystemTime(NOW);
    show('hidden');
    act(() => {
      vi.advanceTimersByTime(61_000);
    });
    expect(players.hls[0]?.destroyed).toBe(true);
    video.currentTime = 0;
    show('visible');
    await waitFor(() => expect(players.hls).toHaveLength(2));
    expect(players.hls[1]?.url).toBe(url);
    fireEvent(video, new Event('loadedmetadata'));
    expect(video.currentTime).toBe(30);
    expect(mints()).toBe(1);
  });

  it('a reconnect keeps "Playing"; only giving up says Stopped with Play again, and playing again clears it', async () => {
    players.real = true;
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise<void>(() => {}));
    await signInAs('viewer');
    serve(dvr());
    const user = userEvent.setup();
    renderUi(<Timeline name="cam1" />);
    const plays = await screen.findAllByRole('button', { name: /Play from start/ });
    await user.click(plays[0] as HTMLElement);
    await waitFor(() => expect(players.hls).toHaveLength(1));
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      shouldAdvanceTime: true,
    });
    vi.setSystemTime(NOW);
    const now = () => document.querySelector('.play-now') as HTMLElement;
    act(() => {
      players.hls[0]?.emit('hlsError', { fatal: true, type: 'networkError', details: 'fragLoadError' });
    });
    expect(await screen.findByText(/Reconnecting…/)).toBeInTheDocument();
    expect(now()).toHaveTextContent(/^Playing/);
    expect(screen.queryByRole('button', { name: 'Play again' })).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await waitFor(() => expect(players.hls).toHaveLength(2));
    fireEvent(document.querySelector('video') as HTMLVideoElement, new Event('playing'));
    expect(now()).toHaveTextContent(/^Playing/);

    // A refusal is the end: Stopped, with Play again.
    act(() => {
      players.hls[1]?.emit('hlsError', {
        fatal: true,
        type: 'networkError',
        details: 'manifestLoadError',
        response: { code: 403 },
      });
    });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't play");
    expect(now()).toHaveTextContent(/^Stopped:/);
    expect(screen.getByRole('button', { name: 'Play again' })).toBeInTheDocument();
    // The player's own Retry gets it playing: Stopped and Play again go.
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(players.hls).toHaveLength(3));
    fireEvent(document.querySelector('video') as HTMLVideoElement, new Event('playing'));
    expect(now()).toHaveTextContent(/^Playing/);
    expect(screen.queryByRole('button', { name: 'Play again' })).toBeNull();
  });

  it('no delete control', async () => {
    await signInAs('editor');
    const { calls } = serve(dvr());
    renderUi(<Timeline name="cam1" />);
    await screen.findByTestId('dvr-track');
    expect(screen.queryByRole('button', { name: /delete|remove|clear/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /delete|remove/i })).not.toBeInTheDocument();
    expect(calls.some((c) => c.init.method === 'DELETE')).toBe(false);
  });

  it('HLS off, a stream that is gone, and a failed read each say why', async () => {
    await signInAs('viewer');
    serve(dvr(), { name: 'cam1', outputs: { dash: true } });
    const { unmount } = renderUi(<Timeline name="cam1" />);
    expect(await screen.findByText(TEXT.noHls)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Recorded ranges, newest first' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Play from start/ })).not.toBeInTheDocument();
    unmount();

    serve(dvr(), { name: 'cam1' }).spy.mockImplementation(async (input) =>
      String(input).includes('/resolved')
        ? json(403, { error: { code: 'forbidden', message: 'no' } })
        : String(input).includes('/status')
          ? json(404, { error: { code: 'not_found', message: 'no' } })
          : json(200, dvr()),
    );
    const third = renderUi(<Timeline name="cam1" />);
    expect(await screen.findByText(TEXT.noResolved)).toBeInTheDocument();
    third.unmount();

    serve(() => json(404, { error: { code: 'not_found', message: 'no such stream' } }));
    const second = renderUi(<Timeline name="cam1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/served only while it runs/);
    second.unmount();

    serve(() => json(500, { error: { code: 'internal', message: 'dvr failed' } }));
    renderUi(<Timeline name="cam1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('dvr failed');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('an empty span, a last error and dropped segments', async () => {
    await signInAs('viewer');
    serve(
      dvr({
        ranges: [],
        gaps: [],
        oldest: undefined,
        newest: undefined,
        last_error: 'dvr: write: disk full',
        last_error_at: iso(11),
        dropped: { queue: 2, write: 1, empty: 0 },
      }),
    );
    renderUi(<Timeline name="cam1" />);
    expect(await screen.findAllByText(TEXT.empty)).not.toHaveLength(0);
    expect(screen.getByText(/dvr: write: disk full/)).toBeInTheDocument();
    expect(screen.getByText('2 behind, 1 write failed')).toBeInTheDocument();
  });
});
