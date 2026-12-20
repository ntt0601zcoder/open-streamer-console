import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Status } from '../../api/queries';
import { signOut } from '../../api/session';
import { writePrefs } from '../../lib/prefs';
import { json, mockFetch } from '../../test/http';
import { engines, resetEngines, running } from '../../test/players';
import { renderUi, signInAs } from '../../test/render';
import { status } from '../../test/streams';
import { CAN_HOVER, REDUCED_MOTION } from './preview';
import type { StreamRow } from './rows';
import { buildRows } from './rows';
import { StreamGrid } from './StreamGrid';

vi.mock('hls.js', async () => (await import('../../test/players')).hlsModule);
vi.mock('hls.js/dist/hls.worker.js?url', () => ({ default: '/assets/hls.worker.js' }));
vi.mock('dashjs', async () => (await import('../../test/players')).dashModule);
vi.mock('mpegts.js', async () => (await import('../../test/players')).mpegtsModule);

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
  vi.stubGlobal('MediaSource', vi.fn());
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

  it('keyboard focus in a card plays it too, and focus leaving the card stops it', async () => {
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
    await waitFor(() => expect(running()).toHaveLength(1));
    // Within the card (to Open) it keeps playing.
    await user.tab();
    expect(running()).toHaveLength(1);
    screen.getByRole('button', { name: 'elsewhere' }).focus();
    await waitFor(() => expect(running()).toHaveLength(0));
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
    const button = screen.getByRole('button', { name: 'Preview cam1' });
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
    await userEvent.setup().click(screen.getByRole('button', { name: 'Preview cam1' }));
    await waitFor(() => expect(running()).toHaveLength(1));
    act(() => engines[0]?.failNetwork());
    expect(await within(card('cam1')).findByText("Couldn't play the preview")).toBeInTheDocument();
    expect(card('cam1').querySelector('.row-thumb')).not.toBeNull();
  });
});
