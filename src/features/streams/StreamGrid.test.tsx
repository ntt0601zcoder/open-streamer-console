import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Status } from '../../api/queries';
import { signOut } from '../../api/session';
import { writePrefs } from '../../lib/prefs';
import { hangUntilAborted, json, mockFetch } from '../../test/http';
import { engines, lacking, resetEngines, running, stubMse } from '../../test/players';
import { policyServer, refusal } from '../../test/policyServer';
import { renderUi, signInAs } from '../../test/render';
import { status } from '../../test/streams';
import { inputStat, policy, policyStatus, renditionStat, seenSince, statsStatus } from '../../test/v201';
import { REDUCED_MOTION } from '../../ui/useMediaQuery';
import { CAN_HOVER, UNKNOWN_POLICIES } from './preview';
import { RowThumb } from './RowThumb';
import type { StreamRow } from './rows';
import { buildRows } from './rows';
import { FOCUS_MS, HOVER_MS, StreamGrid } from './StreamGrid';

vi.mock('hls.js', async () => (await import('../../test/players')).hlsModule);
vi.mock('hls.js/dist/hls.worker.js?url', () => ({ default: '/assets/hls.worker.js' }));
vi.mock('dashjs', async () => (await import('../../test/players')).dashModule);
vi.mock('mpegts.js', async () => (await import('../../test/players')).mpegtsModule);
// The real RowThumb, watched: a card's renders are counted through it.
vi.mock('./RowThumb', async (actual) => {
  const m = await actual<typeof import('./RowThumb')>();
  return { ...m, RowThumb: vi.fn(m.RowThumb) };
});

const ENDPOINTS = { http: 8080, rtmp: 19350 };
const TS = (name: string) => `http://10.0.0.5:8080/live/${name}/stream.ts`;

/** A stand-in IntersectionObserver: report() says whether its targets are on screen. */
class FakeObserver {
  static all: FakeObserver[] = [];
  targets: Element[] = [];
  constructor(readonly cb: IntersectionObserverCallback) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.targets.push(el);
  }
  unobserve(el: Element) {
    this.targets = this.targets.filter((t) => t !== el);
  }
  disconnect() {
    this.targets = [];
  }
  takeRecords() {
    return [];
  }
}

/** Reports the card of name on screen or off it. */
function onScreen(name: string, on: boolean) {
  act(() => {
    for (const o of FakeObserver.all) {
      const mine = o.targets.filter((t) => t.matches(`.stream-card[data-name="${name}"]`));
      if (mine.length > 0)
        o.cb(
          mine.map((target) => ({ target, isIntersecting: on }) as IntersectionObserverEntry),
          o as unknown as IntersectionObserver,
        );
    }
  });
}

/** A browser whose pointer hovers (a mouse), asking for reduced motion or not. */
function pointer({ hover = true, reduced = false } = {}) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q === CAN_HOVER ? hover : q === REDUCED_MOTION ? reduced : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

let visibility: DocumentVisibilityState = 'visible';
function setVisibility(v: DocumentVisibilityState) {
  visibility = v;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function rows(...statuses: Status[]): StreamRow[] {
  return buildRows(
    { streams: statuses.filter((s) => s.runtime !== true).map((s) => ({ name: s.name })), runtime: [] },
    statuses,
  );
}

const open = (name: string, o: Partial<Status> = {}) => status(name, { outputs: { hls: true, httpts: true }, ...o });
const card = (name: string) => document.querySelector(`.stream-card[data-name="${name}"]`) as HTMLElement;
const video = (name: string) => within(card(name)).queryByLabelText(`Live preview of ${name}`);

beforeEach(() => {
  resetEngines();
  FakeObserver.all = [];
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  Object.defineProperty(window, 'IntersectionObserver', { configurable: true, writable: true, value: FakeObserver });
  stubMse();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  // biome-ignore lint/suspicious/noExplicitAny: jsdom has none; the stub is removed again.
  delete (window as any).IntersectionObserver;
  delete (document as { visibilityState?: unknown }).visibilityState;
  signOut('user');
});

describe('StreamGrid', () => {
  it('a card per stream: its thumbnail, name, lamp and label, last error, chips and actions', async () => {
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, { error: { code: 'not_found', message: 'no' } }));
    const two = ['rtmp://a.example/x', 'rtmp://b.example/y'];
    const list = buildRows(
      {
        streams: [{ name: 'cam1', template: 'pub' }, { name: 'cam2' }],
        runtime: [{ name: 'live-a', template: 'pub', since: '2026-12-07T08:00:00Z' }],
      },
      [
        open('cam1', {
          inputs: two,
          active_input: 1,
          last_error: 'input 0: connection refused',
          last_error_at: '2026-12-07T08:00:00Z',
          tracks: [
            { track: 0, kind: 'video', codec: 'h264' },
            { track: 1, kind: 'audio', codec: 'aac' },
          ],
        }),
        status('cam2', { state: 'no_input', active_input: -1 }),
        open('live-a', { runtime: true }),
      ],
      undefined,
      new Set(['cam1']),
    );
    renderUi(<StreamGrid rows={list} />);
    const grid = screen.getByRole('list', { name: 'Streams' });
    expect(within(grid).getAllByRole('listitem')).toHaveLength(3);

    const c1 = within(card('cam1'));
    expect(card('cam1').querySelector('.row-thumb')).not.toBeNull();
    expect(c1.getByRole('link', { name: 'cam1' })).toHaveAttribute('href', '/streams/cam1');
    expect(c1.getByText('pub')).toBeInTheDocument();
    expect(c1.getByText('running')).toBeInTheDocument();
    expect(c1.getByText('Degraded')).toBeInTheDocument();
    expect(c1.getByText('connection refused')).toBeInTheDocument();
    for (const chip of ['HLS', 'HTTP-TS', 'REC'])
      expect(c1.getByText(chip, { selector: '.badge' })).toBeInTheDocument();
    expect(c1.getByText(/H\.264/)).toBeInTheDocument();
    expect(c1.getByRole('link', { name: 'Open cam1' })).toHaveAttribute('href', '/streams/cam1');
    expect(c1.getByRole('link', { name: 'Edit cam1' })).toHaveAttribute('href', '/streams/cam1/edit');

    expect(within(card('cam2')).getByText('no input')).toBeInTheDocument();
    expect(within(card('cam2')).queryByText('REC')).toBeNull();
    // A runtime stream has no record to edit.
    expect(within(card('live-a')).getByText('Runtime', { selector: '.badge' })).toBeInTheDocument();
    expect(within(card('live-a')).queryByRole('link', { name: 'Edit live-a' })).toBeNull();
  });

  it('a viewer gets Open, not Edit', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'))} />);
    expect(screen.getByRole('link', { name: 'Open cam1' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit cam1' })).toBeNull();
  });

  it('pointing at an open stream plays it live and muted in its card; one card at a time; leaving stops it', async () => {
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'), open('cam2'))} />);
    const user = userEvent.setup();
    // Hover mode has no Preview button: pointing and focus do it.
    expect(screen.queryByRole('button', { name: /Preview/ })).toBeNull();

    await user.hover(card('cam1'));
    await waitFor(() => expect(running()).toHaveLength(1));
    expect(running()[0]).toMatchObject({ kind: 'mpegts', url: TS('cam1') });
    const v = video('cam1') as HTMLVideoElement;
    expect(v).not.toBeNull();
    expect(v.muted).toBe(true);
    expect(v).not.toHaveAttribute('controls');

    await user.hover(card('cam2'));
    await waitFor(() => expect(running().map((e) => e.url)).toEqual([TS('cam2')]));
    expect(video('cam1')).toBeNull();

    await user.unhover(card('cam2'));
    await waitFor(() => expect(running()).toHaveLength(0));
    expect(video('cam2')).toBeNull();
    // No token is ever asked for.
    expect(calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(0);
  });

  it('a pass over a card that does not stay starts nothing', async () => {
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'))} />);
    fireEvent.mouseEnter(card('cam1'));
    fireEvent.mouseLeave(card('cam1'));
    await new Promise((r) => setTimeout(r, 400));
    expect(engines).toHaveLength(0);
  });

  it('keyboard focus that rests in a card plays it, after FOCUS_MS; focus leaving the card stops it', async () => {
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(
      <>
        <StreamGrid rows={rows(open('cam1'))} />
        <button type="button">elsewhere</button>
      </>,
    );
    const user = userEvent.setup();
    await user.tab();
    expect(within(card('cam1')).getByRole('link', { name: 'cam1' })).toHaveFocus();
    // Not at once: focus has to rest first.
    await new Promise((r) => setTimeout(r, FOCUS_MS / 2));
    expect(engines).toHaveLength(0);
    await waitFor(() => expect(running()).toHaveLength(1), { timeout: FOCUS_MS * 3 });
    // Within the card (to Open) it keeps playing.
    await user.tab();
    expect(running()).toHaveLength(1);
    screen.getByRole('button', { name: 'elsewhere' }).focus();
    await waitFor(() => expect(running()).toHaveLength(0));
  });

  it('a Tab pass across the cards starts nothing: each move within a card restarts the wait', async () => {
    pointer();
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(
      <>
        <StreamGrid rows={rows(open('cam1'), open('cam2'), open('cam3'))} />
        <button type="button">elsewhere</button>
      </>,
    );
    // Name, Open and Edit in each card, a stop every FOCUS_MS / 2: no card holds focus still for FOCUS_MS.
    const stops = Array.from(document.querySelectorAll<HTMLElement>('.stream-card a'));
    expect(stops).toHaveLength(9);
    for (const el of stops) {
      act(() => el.focus());
      await new Promise((r) => setTimeout(r, FOCUS_MS / 2));
    }
    act(() => screen.getByRole('button', { name: 'elsewhere' }).focus());
    await new Promise((r) => setTimeout(r, FOCUS_MS * 1.5));
    expect(engines).toHaveLength(0);
  });

  it('a click leaves focus there, and the mouse leaving stops the preview', async () => {
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'))} />);
    const user = userEvent.setup();
    const link = within(card('cam1')).getByRole('link', { name: 'cam1' });
    await user.hover(card('cam1'));
    await user.click(link);
    expect(link).toHaveFocus();
    await waitFor(() => expect(card('cam1')).toHaveAttribute('data-previewing'));
    await user.unhover(card('cam1'));
    await waitFor(() => expect(card('cam1')).not.toHaveAttribute('data-previewing'));
    expect(running()).toHaveLength(0);
    // Focus stays on the link, but a click's focus does not play the card on its own.
    expect(link).toHaveFocus();
    await new Promise((r) => setTimeout(r, FOCUS_MS * 1.5));
    expect(running()).toHaveLength(0);
  });

  it('keyboard focus in a card keeps its preview when the mouse crosses the card', async () => {
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'))} />);
    const user = userEvent.setup();
    // Focus by keyboard: no pointerdown.
    await user.tab();
    expect(within(card('cam1')).getByRole('link', { name: 'cam1' })).toHaveFocus();
    await waitFor(() => expect(card('cam1')).toHaveAttribute('data-previewing'), { timeout: FOCUS_MS * 3 });
    // The mouse passes over the card and out again.
    await user.hover(card('cam1'));
    await user.unhover(card('cam1'));
    await new Promise((r) => setTimeout(r, FOCUS_MS * 1.5));
    expect(card('cam1')).toHaveAttribute('data-previewing');
    expect(running()).toHaveLength(1);
  });

  it('a press that moves no focus is not left pending: a later Tab into the card is the keyboard', async () => {
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'))} />);
    const user = userEvent.setup();
    // A press on the picture: nothing there takes focus.
    fireEvent.pointerDown(card('cam1').querySelector('.stream-card-media') as HTMLElement);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    await user.tab();
    expect(within(card('cam1')).getByRole('link', { name: 'cam1' })).toHaveFocus();
    await waitFor(() => expect(card('cam1')).toHaveAttribute('data-previewing'), { timeout: FOCUS_MS * 3 });
    await user.hover(card('cam1'));
    await user.unhover(card('cam1'));
    await new Promise((r) => setTimeout(r, FOCUS_MS * 1.5));
    expect(card('cam1')).toHaveAttribute('data-previewing');
  });

  it('a keyboard move after a click hands the card to the keyboard', async () => {
    pointer();
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'))} />);
    const user = userEvent.setup();
    await user.hover(card('cam1'));
    await user.click(within(card('cam1')).getByRole('link', { name: 'cam1' }));
    // Tab on to Open, in the same card: focus now rests there by keyboard.
    await user.tab();
    expect(within(card('cam1')).getByRole('link', { name: 'Open cam1' })).toHaveFocus();
    await user.unhover(card('cam1'));
    await waitFor(() => expect(card('cam1')).toHaveAttribute('data-previewing'), { timeout: FOCUS_MS * 3 });
    await new Promise((r) => setTimeout(r, FOCUS_MS * 1.5));
    expect(card('cam1')).toHaveAttribute('data-previewing');
  });

  it('a card that slid under a resting pointer plays once the pointer moves in it', async () => {
    // The pointer rests on cam0; cam0 goes (a filter, or a delete), and cam1 takes its place under
    // the pointer. Depending on how the browser reports the next move, React may never say the
    // pointer entered cam1. A move inside cam1, from its name to its picture, is all it sees.
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    const { rerender } = renderUi(<StreamGrid rows={rows(open('cam0'), open('cam1'))} />);
    await userEvent.setup().hover(within(card('cam0')).getByRole('link', { name: 'cam0' }));
    await waitFor(() => expect(running().map((e) => e.url)).toEqual([TS('cam0')]));
    rerender(<StreamGrid rows={rows(open('cam1'))} />);
    await waitFor(() => expect(running()).toHaveLength(0));
    const name = within(card('cam1')).getByRole('link', { name: 'cam1' });
    const media = card('cam1').querySelector('.stream-card-media') as HTMLElement;
    fireEvent.mouseOut(name, { relatedTarget: media });
    fireEvent.mouseOver(media, { relatedTarget: name });
    await waitFor(() => expect(running().map((e) => e.url)).toEqual([TS('cam1')]));
  });

  it('with the pointer still resting on a card, it plays again when the tab is shown again', async () => {
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'))} />);
    await userEvent.setup().hover(card('cam1'));
    await waitFor(() => expect(running()).toHaveLength(1));
    setVisibility('hidden');
    await waitFor(() => expect(running()).toHaveLength(0));
    expect(video('cam1')).toBeNull();
    setVisibility('visible');
    await waitFor(() => expect(running()).toHaveLength(1));
  });

  it('one IntersectionObserver for the whole grid', async () => {
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'), open('cam2'), open('cam3'))} />);
    const mine = FakeObserver.all.filter((o) => o.targets.some((t) => t.matches('.stream-card')));
    expect(mine).toHaveLength(1);
    expect(mine[0]?.targets).toHaveLength(3);
  });

  it('a card shows its viewers', async () => {
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(
      <StreamGrid
        rows={rows(
          open('cam1', { sessions: { hls: 10, httpts: 2 } }),
          open('cam2', { sessions: { hls: 1 } }),
          open('cam3'),
        )}
      />,
    );
    expect(within(card('cam1')).getByText('12 viewers')).toBeInTheDocument();
    expect(within(card('cam2')).getByText('1 viewer')).toBeInTheDocument();
    expect(within(card('cam3')).getByText('0 viewers')).toBeInTheDocument();
  });

  describe('live statistics (server v2.0.1)', () => {
    const SINCE = '2026-12-07T08:00:00Z';
    /** Cards cam1 to cam3 as Streams builds them from a read a minute in, cam2's active input at kbps. */
    const statsRows = (kbps = 4512, ms = 60_000) =>
      buildRows(
        { streams: [{ name: 'cam1' }, { name: 'cam2' }, { name: 'cam3' }], runtime: [] },
        ['cam1', 'cam2', 'cam3'].map((name) =>
          open(name, {
            ...statsStatus(name, { since: SINCE }),
            outputs: { hls: true, httpts: true },
            renditions: [renditionStat('720p')],
            ...(name === 'cam2' ? { input_stats: [inputStat(0, { state: 'active', bitrate_kbps: kbps })] } : {}),
          }),
        ),
        seenSince,
        undefined,
        Date.parse(SINCE) + ms,
      );
    const renders = (name: string) => vi.mocked(RowThumb).mock.calls.filter(([p]) => p.name === name).length;

    it('a card shows the ingest rate and the quality chip', async () => {
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      mockFetch(() => json(404, {}));
      renderUi(<StreamGrid rows={statsRows()} />);
      const c = card('cam1');
      const rate = c.querySelector('.input-rate') as HTMLElement;
      expect(rate).toHaveTextContent(/^Ingest 4\.5 Mbit\/s$/);
      // Under the state line.
      const state = c.querySelector('.stream-card-state') as HTMLElement;
      expect(state.compareDocumentPosition(rate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(c).getByText('FHD', { selector: '.badge' })).toHaveAttribute('title', '1920×1080');
      expect(within(c).getByText('1 rendition', { selector: '.badge' })).toHaveAttribute('title', '720p');
      const chips = [...c.querySelectorAll('.stream-card-chips .badge')].map((b) => b.textContent);
      expect(chips.slice(0, 4)).toEqual(['HLS', 'HTTP-TS', 'FHD (1920×1080)', '1 rendition (720p)']);
    });

    it('a card in its first 10 s says Measuring…, not an amber dash', async () => {
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      mockFetch(() => json(404, {}));
      const { rerender } = renderUi(<StreamGrid rows={statsRows(0, 5_000)} />);
      expect(card('cam2').querySelector('.input-rate')).toHaveTextContent(/^Measuring…$/);
      expect(card('cam2').querySelector('.input-rate--none')).toBeNull();
      rerender(<StreamGrid rows={statsRows(0, 12_000)} />);
      expect(card('cam2').querySelector('.input-rate--none')).not.toBeNull();
    });

    it('a status with renditions but no statistics has no empty row of chips', async () => {
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      mockFetch(() => json(404, {}));
      renderUi(<StreamGrid rows={rows(status('cam1', { outputs: {}, renditions: [renditionStat('720p')] }))} />);
      expect(card('cam1').querySelector('.stream-card-chips')).toBeNull();
    });

    it("an older server's card shows neither", async () => {
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      mockFetch(() => json(404, {}));
      renderUi(<StreamGrid rows={rows(open('cam1'))} />);
      expect(card('cam1').querySelector('.input-rate')).toBeNull();
      expect(card('cam1').textContent).not.toMatch(/bit\/s|Measuring|FHD|rendition/);
    });

    it('a shown rate change re-renders that card only', async () => {
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      mockFetch(() => json(404, {}));
      const { rerender } = renderUi(<StreamGrid rows={statsRows(4512)} />);
      const names = ['cam1', 'cam2', 'cam3'];
      const before = names.map(renders);
      expect(before.every((n) => n > 0)).toBe(true);
      // Inside the shown precision, and a newer read: nothing renders again.
      rerender(<StreamGrid rows={statsRows(4530, 65_000)} />);
      expect(names.map(renders)).toEqual(before);
      rerender(<StreamGrid rows={statsRows(2400, 70_000)} />);
      expect(names.map(renders)).toEqual(before.map((n, i) => n + (names[i] === 'cam2' ? 1 : 0)));
      expect(card('cam2').querySelector('.input-rate')).toHaveTextContent('2.4 Mbit/s');
    });
  });

  it('turning Autoplay previews off in Settings switches the grid to Preview buttons at once', async () => {
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'))} />);
    expect(screen.queryByRole('button', { name: 'Preview cam1' })).toBeNull();
    act(() => writePrefs({ recent: [], idleMinutes: 0, autoplay: false }));
    expect(await screen.findByRole('button', { name: 'Preview cam1' })).toBeInTheDocument();
    act(() => writePrefs({ recent: [], idleMinutes: 0, autoplay: true }));
    expect(screen.queryByRole('button', { name: 'Preview cam1' })).toBeNull();
  });

  it('a protected stream never plays and never asks for a token', async () => {
    pointer();
    await signInAs('editor', undefined, { endpoints: ENDPOINTS });
    const { calls } = mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('prot', { outputs: { hls: true, httpts: true, play_auth: true } }))} />);
    const user = userEvent.setup();
    expect(within(card('prot')).getByText('Needs a token')).toBeInTheDocument();
    await user.hover(card('prot'));
    await user.tab();
    await new Promise((r) => setTimeout(r, 400));
    expect(engines).toHaveLength(0);
    expect(video('prot')).toBeNull();
    expect(calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(0);
  });

  describe('playback policies (server v2.0.1)', () => {
    const renders = (name: string) => vi.mocked(RowThumb).mock.calls.filter(([p]) => p.name === name).length;
    const serve = () =>
      policyServer({
        policies: [policy('tok', { require_token: true }), policy('geo')],
        status: { tok: policyStatus('tok', { streams: ['needs'] }), geo: policyStatus('geo', { streams: ['geo1'] }) },
      });
    const mediaCalls = (st: ReturnType<typeof serve>) => st.calls.filter((c) => !c.path.startsWith('/api/v1/'));

    it('a card whose policy needs a token shows Needs a token instead of a preview', async () => {
      pointer({ hover: false });
      await signInAs('editor', undefined, { endpoints: ENDPOINTS });
      const st = serve();
      renderUi(<StreamGrid rows={rows(open('needs'), open('cam1'))} />);
      const c = within(card('needs'));
      expect(await c.findByText('Needs a token', { selector: '.badge' })).toBeInTheDocument();
      expect(card('needs').querySelector('.row-thumb')).not.toBeNull();
      expect(c.getByText('running')).toBeInTheDocument();
      expect(c.queryByRole('button', { name: /Preview/ })).toBeNull();
      // A stream no policy names plays as before.
      expect(within(card('cam1')).getByRole('button', { name: 'Preview cam1' })).toBeInTheDocument();
      expect(within(card('cam1')).queryByText(/Needs a token|No preview/)).toBeNull();
      expect(st.calls.filter((x) => x.method === 'POST')).toHaveLength(0);
    });

    it('a card under a policy without a token shows No preview: policy, and hovering it makes no media request', async () => {
      pointer();
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      const st = serve();
      renderUi(<StreamGrid rows={rows(open('geo1'))} />);
      await waitFor(() =>
        expect(within(card('geo1')).getByText('No preview: policy', { selector: '.badge' })).toHaveAttribute(
          'title',
          'Its playback policy geo decides who may play: open the stream to play it.',
        ),
      );
      // The reason is there without a hover too.
      expect(card('geo1')).toHaveTextContent(
        'No preview: policy (Its playback policy geo decides who may play: open the stream to play it.)',
      );
      const before = mediaCalls(st).length;
      const user = userEvent.setup();
      await user.hover(card('geo1'));
      await user.tab();
      await new Promise((r) => setTimeout(r, FOCUS_MS * 1.5));
      expect(engines).toHaveLength(0);
      expect(video('geo1')).toBeNull();
      expect(mediaCalls(st)).toHaveLength(before);
    });

    it('while the policies are unread, a card has no preview and no badge', async () => {
      pointer({ hover: false });
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      const { calls } = mockFetch((_url, init) => hangUntilAborted(init));
      renderUi(<StreamGrid rows={rows(open('cam1'))} />);
      await waitFor(() => expect(calls.some((c) => c.url.endsWith('/api/v1/policies'))).toBe(true));
      await act(() => new Promise((r) => setTimeout(r, 50)));
      expect(within(card('cam1')).queryByRole('button', { name: /Preview/ })).toBeNull();
      expect(within(card('cam1')).queryByText(/No preview|Needs a token/)).toBeNull();
    });

    it('once the policies read has failed, each card says why it has no preview, also while it is read again', async () => {
      pointer({ hover: false });
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      let hang = false;
      mockFetch((url, init) =>
        hang && url.endsWith('/api/v1/policies') ? hangUntilAborted(init) : refusal(500, 'internal', 'no'),
      );
      const { client } = renderUi(<StreamGrid rows={rows(open('cam1'))} />);
      const badge = await within(card('cam1')).findByText(
        'No preview: policy',
        { selector: '.badge' },
        { timeout: 5_000 },
      );
      expect(badge).toHaveAttribute('title', UNKNOWN_POLICIES);
      hang = true;
      act(() => void client.refetchQueries({ predicate: (q) => q.queryKey.at(-1) === 'policies' }));
      await waitFor(() => expect(client.isFetching({ predicate: (q) => q.queryKey.at(-1) === 'policies' })).toBe(1));
      expect(within(card('cam1')).getByText('No preview: policy')).toBeInTheDocument();
      expect(within(card('cam1')).queryByRole('button', { name: /Preview/ })).toBeNull();
    });

    it('a new skip object with the same skip re-renders no card, a changed skip re-renders that card', async () => {
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      const st = serve();
      const list = rows(open('needs'), open('geo1'), open('cam1'));
      const { client, rerender } = renderUi(<StreamGrid rows={list} />);
      await screen.findByText('Needs a token');
      await screen.findByRole('button', { name: 'Preview cam1' });
      const names = ['needs', 'geo1', 'cam1'];
      const before = names.map(renders);
      // Every previewSource answer is a new object here, and the refusal counts moved.
      st.status.geo = policyStatus('geo', {
        streams: ['geo1'],
        refused: { ...policyStatus('geo').refused, missing: 9 },
      });
      await act(() => client.invalidateQueries());
      rerender(<StreamGrid rows={[...list]} />);
      expect(names.map(renders)).toEqual(before);
      // geo now names cam1 too.
      st.status.geo = policyStatus('geo', { streams: ['geo1', 'cam1'] });
      await act(() => client.invalidateQueries());
      await within(card('cam1')).findByText('No preview: policy');
      expect(names.map(renders)).toEqual(before.map((n, i) => n + (names[i] === 'cam1' ? 1 : 0)));
    });
  });

  it("a card whose codecs the browser cannot decode says Can't play here, and hovering it starts nothing", async () => {
    pointer();
    stubMse(lacking('hvc1'));
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    policyServer();
    const hevc = renditionStat('720p', { codecs: 'hvc1.1.6.L93.B0,mp4a.40.2' });
    renderUi(
      <StreamGrid rows={rows(statsStatus('cam1', { outputs: { hls: true, httpts: true }, renditions: [hevc] }))} />,
    );
    const badge = await within(card('cam1')).findByText("Can't play here", { selector: '.badge' });
    expect(badge).toHaveAttribute('title', 'This browser cannot play H.265 Main.');
    fireEvent.mouseEnter(card('cam1'));
    await new Promise((r) => setTimeout(r, HOVER_MS + 100));
    expect(video('cam1')).toBeNull();
    expect(engines).toHaveLength(0);
  });

  it('a stream not running, or with nothing the page plays, has no preview', async () => {
    pointer();
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(
      <StreamGrid
        rows={rows(open('down', { state: 'no_input', active_input: -1 }), status('rtmp', { outputs: { rtmp: true } }))}
      />,
    );
    const user = userEvent.setup();
    await user.hover(card('down'));
    await user.hover(card('rtmp'));
    await new Promise((r) => setTimeout(r, 400));
    expect(engines).toHaveLength(0);
  });

  for (const [why, setup] of [
    ['a touch screen', () => pointer({ hover: false })],
    ['reduced motion', () => pointer({ reduced: true })],
    [
      'Autoplay previews off',
      () => {
        pointer();
        writePrefs({ recent: [], idleMinutes: 0, autoplay: false });
      },
    ],
  ] as const) {
    it(`with ${why}, pointing plays nothing; Preview plays a card, one at a time`, async () => {
      setup();
      await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
      mockFetch(() => json(404, {}));
      renderUi(
        <StreamGrid
          rows={rows(open('cam1'), open('cam2'), open('prot', { outputs: { hls: true, play_auth: true } }))}
        />,
      );
      const user = userEvent.setup();
      await user.hover(card('cam1'));
      await new Promise((r) => setTimeout(r, 400));
      expect(engines).toHaveLength(0);

      // A protected stream has no Preview button.
      expect(within(card('prot')).queryByRole('button', { name: /Preview/ })).toBeNull();
      const p1 = within(card('cam1')).getByRole('button', { name: 'Preview cam1' });
      expect(p1).toHaveAttribute('aria-pressed', 'false');
      await user.click(p1);
      expect(p1).toHaveAttribute('aria-pressed', 'true');
      await waitFor(() => expect(running().map((e) => e.url)).toEqual([TS('cam1')]));

      await user.click(within(card('cam2')).getByRole('button', { name: 'Preview cam2' }));
      await waitFor(() => expect(running().map((e) => e.url)).toEqual([TS('cam2')]));
      expect(p1).toHaveAttribute('aria-pressed', 'false');

      await user.click(within(card('cam2')).getByRole('button', { name: 'Preview cam2' }));
      await waitFor(() => expect(running()).toHaveLength(0));
    });
  }

  it('a card scrolled out of view, or the tab hidden, stops its preview', async () => {
    pointer({ hover: false });
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'))} />);
    const user = userEvent.setup();
    onScreen('cam1', true);
    const button = await screen.findByRole('button', { name: 'Preview cam1' });
    await user.click(button);
    await waitFor(() => expect(running()).toHaveLength(1));
    onScreen('cam1', false);
    await waitFor(() => expect(running()).toHaveLength(0));
    expect(button).toHaveAttribute('aria-pressed', 'false');

    onScreen('cam1', true);
    await user.click(button);
    await waitFor(() => expect(running()).toHaveLength(1));
    setVisibility('hidden');
    await waitFor(() => expect(running()).toHaveLength(0));
  });

  it("a preview that can't play says so, and the thumbnail stays", async () => {
    pointer({ hover: false });
    await signInAs('viewer', undefined, { endpoints: ENDPOINTS });
    mockFetch(() => json(404, {}));
    renderUi(<StreamGrid rows={rows(open('cam1'))} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Preview cam1' }));
    await waitFor(() => expect(running()).toHaveLength(1));
    act(() => engines[0]?.failNetwork());
    expect(await within(card('cam1')).findByText("Couldn't play the preview")).toBeInTheDocument();
    expect(card('cam1').querySelector('.row-thumb')).not.toBeNull();
    // Said through the console's polite region too.
    await waitFor(() =>
      expect(document.querySelector('[role="status"][aria-live="polite"]')).toHaveTextContent(
        "Couldn't play the preview of cam1",
      ),
    );
  });
});
