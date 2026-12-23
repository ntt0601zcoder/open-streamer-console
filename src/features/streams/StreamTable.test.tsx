import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Status } from '../../api/queries';
import { signOut } from '../../api/session';
import { headerOf, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { status, streamList } from '../../test/streams';
import { inputStat, renditionStat, seenSince, statsStatus } from '../../test/v201';
import { formatDateTime } from '../../ui/format';
import { InputDots } from './InputDots';
import { buildRows, type StreamRow } from './rows';
import { type StreamsView, StreamTable } from './StreamTable';

// The real InputDots, watched: a row's renders are counted through it.
vi.mock('./InputDots', async (actual) => {
  const m = await actual<typeof import('./InputDots')>();
  return { ...m, InputDots: vi.fn(m.InputDots) };
});

afterEach(() => {
  signOut('user');
  vi.useRealTimers();
});

const row = (name: string, o: Partial<StreamRow> = {}): StreamRow => ({
  name,
  kind: 'configured',
  disabled: false,
  state: 'running',
  served: [name],
  outputs: [],
  viewers: 0,
  measuring: false,
  ...o,
});

const ROWS: StreamRow[] = [
  row('cam2', { state: 'no_input', lastError: 'input 1: timeout', viewers: 0 }),
  row('cam1', {
    viewers: 12,
    template: 'prot',
    activeInput: 'rtmp://src/cam1',
    outputs: ['hls', 'dash', 'httpts', 'rtmp', 'rtsp', 'srt'],
  }),
  row('lobby', { state: 'disabled', disabled: true }),
  row('live-a', { kind: 'runtime', template: 'pub', viewers: 3 }),
  row('cam10', { state: 'backoff' }),
];

const table = () => screen.getByRole('table', { name: 'Streams' });
const names = () =>
  within(table())
    .getAllByRole('row')
    .slice(1)
    .map((tr) => tr.getAttribute('data-name'));

/** The table with its view held as Streams holds it, so a switch re-renders it. */
function Switching() {
  const [view, setView] = useState<StreamsView>('list');
  return <StreamTable rows={ROWS} view={view} onView={setView} />;
}

describe('StreamTable', () => {
  // Its own timeout: jsdom's cost for 1000 rows grows under the parallel suite's load. The
  // assertions are relative (a refresh against the first render), never a fixed time.
  it('renders 1000 streams', async () => {
    await signInAs('viewer');
    // v2.0.1 rows: every one carries its live statistics, as a real read does.
    const many = Array.from({ length: 1000 }, (_, i) => {
      const name = `s${String(i).padStart(4, '0')}`;
      return row(name, { viewers: i, status: statsStatus(name), measuring: false });
    });
    const t0 = performance.now();
    const { rerender } = renderUi(<StreamTable rows={many} />);
    const first = performance.now() - t0;
    // getAllByRole is slow over 1000 rows in jsdom; the DOM count is the point.
    expect(table().querySelectorAll('tbody tr')).toHaveLength(1000);
    expect(screen.getByText('1,000 streams', { selector: 'p' })).toBeInTheDocument();
    // A refresh that changes one row renders that row only, so it costs far less than the first render.
    const t1 = performance.now();
    rerender(<StreamTable rows={many.map((r, i) => (i === 500 ? { ...r, viewers: 1 } : { ...r }))} />);
    const refresh = performance.now() - t1;
    expect(refresh).toBeLessThan(first);
    expect(table().querySelector('tr[data-name="s0500"] td.num')).toHaveTextContent(/^1$/);
    expect(table().querySelector('tr[data-name="s0500"] td.st-input .input-rate')).toHaveTextContent('4.5 Mbit/s');
    // 15 s still timed out under the full gate's load on a shared machine (T16): a generous bound,
    // since the test asserts no absolute time.
  }, 60_000);

  it('a refresh with the same values keeps the row elements', async () => {
    await signInAs('viewer');
    const { rerender } = renderUi(<StreamTable rows={ROWS} />);
    const before = screen.getByRole('link', { name: 'cam1' }).closest('tr');
    rerender(<StreamTable rows={ROWS.map((r) => ({ ...r, served: [...r.served] }))} />);
    expect(screen.getByRole('link', { name: 'cam1' }).closest('tr')).toBe(before);
    rerender(<StreamTable rows={ROWS.map((r) => (r.name === 'cam1' ? { ...r, viewers: 13 } : r))} />);
    expect(
      within(screen.getByRole('link', { name: 'cam1' }).closest('tr') as HTMLElement).getByText('13'),
    ).toBeVisible();
  });

  it('cells: thumbnail, link with the template under it, lamp, protocols, viewers, input, health', async () => {
    await signInAs('viewer');
    renderUi(<StreamTable rows={ROWS} />);
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual([
      'Thumbnail',
      'Name',
      'State',
      'Protocols',
      'Viewers',
      'Input',
      'Health: last error, restarts and pushes',
    ]);
    const link = screen.getByRole('link', { name: 'cam1' });
    expect(link).toHaveAttribute('href', '/streams/cam1');
    expect(link).toHaveClass('mono');
    const cam1 = link.closest('tr') as HTMLElement;
    expect(within(cam1).getByText('prot')).toHaveClass('text-secondary');
    expect(within(cam1).getByText('running')).toBeInTheDocument();
    expect(cam1.querySelector('.lamp[data-tone="program"]')).not.toBeNull();
    expect(within(cam1).getByText('rtmp://src/cam1')).toHaveClass('text-secondary');
    expect(cam1.querySelector('td.num')).toHaveTextContent(/^12$/);
    const cam2 = screen.getByRole('link', { name: 'cam2' }).closest('tr') as HTMLElement;
    expect(cam2).toHaveTextContent('no input');
  });

  // The rows of a stream that is up 3 h 12 min, read at 11:12.
  const NOW = new Date('2026-12-07T11:12:00Z');
  const HEALTHY = status('cam3', {
    since: '2026-12-07T08:00:00Z',
    inputs: ['rtmp://u:pw@one.example/a', 'rtsp://two.example/b', 'srt://three.example:9000'],
    active_input: 1,
    input_switches: 4,
    restarts: 2,
    rebuilds: 1,
    last_error: 'input 0: dial http://one.example/a.m3u8?token=abc failed',
    last_error_at: '2026-12-07T11:07:00Z',
    pushes: [
      { id: 'a1', target: 'rtmp://yt.example/live/xxxxx', state: 'connected', connects: 1, failures: 0 },
      { id: 'b2', target: 'rtmp://tw.example/app/xxxxx', state: 'backoff', connects: 0, failures: 3 },
    ],
  });
  const DEAD = status('cam4', {
    state: 'no_input',
    since: '2026-12-07T08:00:00Z',
    active_input: -1,
    last_error: 'input 0: refused',
    last_error_at: '2026-12-07T11:11:55Z',
  });
  const healthRows: StreamRow[] = [
    row('cam3', { status: HEALTHY, activeInput: 'rtsp://two.example/b' }),
    row('cam4', {
      state: 'no_input',
      status: DEAD,
      failed: [0],
      health: { label: 'exhausted', reasons: ['Every input failed since the stream last had one in use.'] },
    }),
    row('cam5', { state: 'backoff', status: status('cam5', { state: 'backoff', since: null, active_input: -1 }) }),
    row('cam6', { state: 'stopped', status: status('cam6', { state: 'stopped', since: null, active_input: -1 }) }),
    row('cam7', {
      state: 'starting',
      status: status('cam7', { state: 'starting', since: '2026-12-07T08:00:00Z', active_input: -1 }),
    }),
  ];
  const tr = (name: string) => screen.getByRole('link', { name }).closest('tr') as HTMLElement;
  const cell = (name: string, cls: string) => tr(name).querySelector(`td.${cls}`) as HTMLElement;

  it('the State cell shows the lamp word, Exhausted, and "up 3 h 12 min"', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    await signInAs('viewer');
    renderUi(<StreamTable rows={healthRows} />);
    const state = cell('cam4', 'st-state');
    expect(state).toHaveTextContent('no input');
    expect(within(state).getByText('Exhausted')).toBeInTheDocument();
    expect(state.querySelector('.badge.bg-red-lt')).not.toBeNull();
    // Up only while running: a stream with no input in use is not up, whatever its generation's age.
    expect(state).not.toHaveTextContent(/\bup /);
    const up = within(cell('cam3', 'st-state')).getByText('up 3 h 12 min');
    expect(up).toHaveAttribute('title', `Up since ${formatDateTime('2026-12-07T08:00:00Z')}`);
    expect(cell('cam3', 'st-state').querySelector('.bg-red-lt, .bg-yellow-lt')).toBeNull();
    expect(cell('cam7', 'st-state')).toHaveTextContent(/^starting$/);
    expect(cell('cam5', 'st-state')).toHaveTextContent('between runs');
    // A stopped stream is not between runs: the lamp says it all.
    expect(cell('cam6', 'st-state')).toHaveTextContent(/^stopped$/);
  });

  it('the Health cell shows the part, the redacted error, "5 min ago", the restarts and rebuilds, and the push chips', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    await signInAs('viewer');
    renderUi(<StreamTable rows={healthRows} />);
    const health = cell('cam3', 'st-health');
    expect(within(health).getByText('Input 1')).toHaveClass('os-chip');
    expect(health).toHaveTextContent('dial http://one.example/a.m3u8?token=xxxxx failed');
    expect(health.innerHTML).not.toContain('abc');
    expect(within(health).getByText('5 min ago')).toHaveAttribute('title', formatDateTime('2026-12-07T11:07:00Z'));
    expect(health).toHaveTextContent('2 restarts · 1 rebuild');
    expect(health).toHaveTextContent('Push 1: connected');
    expect(health).toHaveTextContent('Push 2: backoff · 3 failures');
    expect(cell('cam4', 'st-health')).toHaveTextContent('just now');
    // Nothing to say: an empty cell, no "0 restarts".
    expect(cell('cam5', 'st-health').textContent).toBe('');
  });

  it('the Input cell shows the dots and "Input 2 of 3 · 4 switches"', async () => {
    await signInAs('viewer');
    renderUi(<StreamTable rows={healthRows} />);
    const input = cell('cam3', 'st-input');
    expect(input.querySelectorAll('.input-dot')).toHaveLength(3);
    expect(input).toHaveTextContent('Input 2 of 3 · 4 switches');
    expect(input).toHaveTextContent('rtsp://two.example/b');
    expect(input.innerHTML).not.toContain('pw@');
    const dead = cell('cam4', 'st-input');
    expect(dead).toHaveTextContent('No input in use · 1 of 1 failed');
    expect(dead.querySelector('.input-dot[data-failed]')).not.toBeNull();
  });

  it('a refresh with a new status object but the same values does not render the row again; a new error does', async () => {
    await signInAs('viewer');
    const { rerender } = renderUi(<StreamTable rows={healthRows} />);
    // Renders of cam3's row, counted through its input dots (each render of the row renders them).
    const renders = () => vi.mocked(InputDots).mock.calls.filter(([p]) => p.status.name === 'cam3').length;
    const before = renders();
    expect(before).toBeGreaterThan(0);
    rerender(<StreamTable rows={healthRows.map((r) => ({ ...r, status: r.status && structuredClone(r.status) }))} />);
    expect(renders()).toBe(before);
    rerender(
      <StreamTable
        rows={healthRows.map((r) =>
          r.name === 'cam3' && r.status ? { ...r, status: { ...r.status, since: '2026-12-07T09:00:00Z' } } : r,
        )}
      />,
    );
    expect(renders()).toBe(before + 1);
    rerender(
      <StreamTable
        rows={healthRows.map((r) =>
          r.name === 'cam3' && r.status ? { ...r, status: { ...r.status, last_error: 'transcoder: exited 1' } } : r,
        )}
      />,
    );
    expect(cell('cam3', 'st-health')).toHaveTextContent('Transcoder');
  });

  describe('live statistics (server v2.0.1)', () => {
    const SINCE = '2026-12-07T08:00:00Z';
    const NAMES = ['cam1', 'cam2', 'cam3', 'cam4'];
    /** The rows of NAMES as Streams builds them from a read at SINCE + ms, cam3's active input at kbps. */
    const statsRows = (ms: number, kbps = 4512, o: Partial<Status> = {}) =>
      buildRows(
        streamList(NAMES.map((name) => ({ name }))),
        NAMES.map((name) =>
          statsStatus(name, {
            since: SINCE,
            outputs: { hls: true },
            renditions: [renditionStat('720p'), renditionStat('480p')],
            ...(name === 'cam3' ? { input_stats: [inputStat(0, { state: 'active', bitrate_kbps: kbps })], ...o } : {}),
          }),
        ),
        seenSince,
        undefined,
        Date.parse(SINCE) + ms,
      );
    const tr = (name: string) => table().querySelector(`tr[data-name="${name}"]`) as HTMLElement;
    const inputCell = (name: string) => tr(name).querySelector('td.st-input') as HTMLElement;
    /** Renders of each row so far, counted through its input dots (each render of a row renders them). */
    const renders = (name: string) => vi.mocked(InputDots).mock.calls.filter(([p]) => p.status.name === name).length;
    const allRenders = () => NAMES.map(renders);

    it('a running row shows its ingest rate after the input dots', async () => {
      await signInAs('viewer');
      renderUi(<StreamTable rows={statsRows(60_000)} />);
      const rate = inputCell('cam3').querySelector('.input-rate') as HTMLElement;
      expect(rate).toHaveTextContent(/^Ingest 4\.5 Mbit\/s$/);
      const dots = inputCell('cam3').querySelector('.input-state') as HTMLElement;
      expect(dots.compareDocumentPosition(rate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('a row in its first 10 s shows no amber dash', async () => {
      await signInAs('viewer');
      renderUi(<StreamTable rows={statsRows(5_000, 0)} />);
      expect(inputCell('cam3')).toHaveTextContent('Measuring…');
      expect(inputCell('cam3').querySelector('.input-rate--none')).toBeNull();
    });

    it('Measuring… ends with the read that is 10 s past the first sight', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Date.parse(SINCE) + 8_000);
      await signInAs('viewer');
      const { rerender } = renderUi(<StreamTable rows={statsRows(8_000, 0)} />);
      expect(inputCell('cam3').querySelector('.input-rate')).toHaveTextContent(/^Measuring…$/);
      // No timer advances: the next read alone ends it, the 60 s clock plays no part.
      rerender(<StreamTable rows={statsRows(12_000, 0)} />);
      const none = inputCell('cam3').querySelector('.input-rate--none') as HTMLElement;
      expect(none).toHaveAttribute('title', 'No media from the active input');
      expect(none).toHaveTextContent('—');
      expect(inputCell('cam3')).not.toHaveTextContent('Measuring…');
    });

    it('the protocols cell gains the quality and ladder chips', async () => {
      await signInAs('viewer');
      renderUi(<StreamTable rows={statsRows(60_000)} />);
      const cell = tr('cam1').querySelector('td.st-protocols') as HTMLElement;
      const chips = [...cell.querySelectorAll('.badge')].map((b) => b.textContent);
      expect(chips).toEqual(['HLS', 'FHD (1920×1080)', '2 renditions (720p, 480p)']);
      expect(within(cell).getByText('FHD')).toHaveAttribute('title', '1920×1080');
      expect(within(cell).getByText('2 renditions')).toHaveAttribute('title', '720p, 480p');
    });

    it("an older server's rows show no bitrate and no quality chip", async () => {
      await signInAs('viewer');
      renderUi(<StreamTable rows={healthRows} />);
      expect(table().querySelector('.input-rate')).toBeNull();
      expect(table().textContent).not.toMatch(/bit\/s|Measuring|FHD|rendition/);
    });

    it('an identical read re-renders no row', async () => {
      await signInAs('viewer');
      const { rerender } = renderUi(<StreamTable rows={statsRows(60_000)} />);
      const before = allRenders();
      expect(before.every((n) => n > 0)).toBe(true);
      rerender(
        <StreamTable rows={statsRows(65_000).map((r) => ({ ...r, status: r.status && structuredClone(r.status) }))} />,
      );
      expect(allRenders()).toEqual(before);
    });

    it('a rate change inside the shown precision re-renders no row', async () => {
      await signInAs('viewer');
      const { rerender } = renderUi(<StreamTable rows={statsRows(60_000, 4512)} />);
      const before = allRenders();
      rerender(<StreamTable rows={statsRows(65_000, 4530)} />);
      expect(allRenders()).toEqual(before);
      expect(inputCell('cam3').querySelector('.input-rate')).toHaveTextContent('4.5 Mbit/s');
    });

    it('a shown rate change re-renders that row only', async () => {
      await signInAs('viewer');
      const { rerender } = renderUi(<StreamTable rows={statsRows(60_000, 4512)} />);
      const before = allRenders();
      rerender(<StreamTable rows={statsRows(65_000, 2400)} />);
      expect(allRenders()).toEqual(NAMES.map((n, i) => (before[i] ?? 0) + (n === 'cam3' ? 1 : 0)));
      expect(inputCell('cam3').querySelector('.input-rate')).toHaveTextContent('2.4 Mbit/s');
    });
  });

  describe('the input switch (server v2.0.1)', () => {
    const NAMES = ['cam1', 'cam2', 'cam3'];
    /** The rows of NAMES, read at statusAt, built as Streams builds them: no stream document names inputs. */
    const switchRows = (o: Partial<Status> = {}, inputs = ['rtmp://src.example/a', 'rtmp://src.example/b']) =>
      buildRows(
        streamList(NAMES.map((name) => ({ name }))),
        NAMES.map((name) =>
          statsStatus(name, {
            inputs,
            input_stats: inputs.map((_, i) =>
              inputStat(i, i === 0 ? { state: 'active', bitrate_kbps: 4500 } : { state: 'standby' }),
            ),
            ...(name === 'cam3' ? o : {}),
          }),
        ),
      );
    const renders = (name: string) => vi.mocked(InputDots).mock.calls.filter(([p]) => p.status.name === name).length;
    const allRenders = () => NAMES.map(renders);
    const inputCell = (name: string) => table().querySelector(`tr[data-name="${name}"] td.st-input`) as HTMLElement;

    it("an editor's Input cell holds the compact menu named Switch input of cam1", async () => {
      await signInAs('editor');
      renderUi(<StreamTable rows={switchRows()} statusAt={Date.now()} />);
      expect(within(inputCell('cam1')).getByRole('button', { name: 'Switch input of cam1' })).toBeInTheDocument();
    });

    it("the menu counts the status's inputs", async () => {
      await signInAs('editor');
      const { rerender } = renderUi(<StreamTable rows={switchRows()} statusAt={Date.now()} />);
      expect(within(inputCell('cam3')).getByRole('button', { name: 'Switch input of cam3' })).toBeInTheDocument();
      rerender(<StreamTable rows={switchRows({}, ['rtmp://src.example/a'])} statusAt={Date.now()} />);
      expect(within(inputCell('cam3')).queryByRole('button', { name: 'Switch input of cam3' })).toBeNull();
    });

    it("the menu says Failed of an idle input where the row's dots do", async () => {
      await signInAs('editor');
      mockFetch(() => json(200, { name: 'cam3' }));
      const idle = { input_stats: [inputStat(0, { state: 'active' }), inputStat(1, { state: 'idle' })] };
      const rows = switchRows(idle).map((r) => (r.name === 'cam3' ? { ...r, failed: [1] } : r));
      renderUi(<StreamTable rows={rows} statusAt={Date.now()} />);
      expect(inputCell('cam3').querySelectorAll('[data-failed]')).toHaveLength(1);
      await userEvent.click(within(inputCell('cam3')).getByRole('button', { name: 'Switch input of cam3' }));
      expect(await screen.findByRole('button', { name: 'Input 2 Failed' })).toBeInTheDocument();
    });

    it('only the row with a pending switch gets the read time', async () => {
      const user = userEvent.setup();
      await signInAs('editor');
      mockFetch((url) =>
        url.endsWith('/resolved')
          ? json(200, { name: 'cam3' })
          : json(202, { stream: 'cam3', input: 1, state: 'switching', pinned_input: 1 }),
      );
      const t0 = Date.now();
      const { rerender } = renderUi(<StreamTable rows={switchRows()} statusAt={t0} />);
      await user.click(within(inputCell('cam3')).getByRole('button', { name: 'Switch input of cam3' }));
      await user.click(await screen.findByRole('button', { name: /^Input 2\b/ }));
      await screen.findByText('Switching to input 2…', { selector: '.input-switch-note' });
      const pinned = { pinned_input: 1 };
      rerender(<StreamTable rows={switchRows(pinned)} statusAt={t0 + 5_000} />);
      const before = allRenders();
      for (let k = 2; k <= 4; k++) rerender(<StreamTable rows={switchRows(pinned)} statusAt={t0 + k * 5_000} />);
      expect(allRenders()).toEqual(NAMES.map((n, i) => (before[i] ?? 0) + (n === 'cam3' ? 3 : 0)));
      // It takes over: the switch settles, and the row no longer gets the read time.
      rerender(<StreamTable rows={switchRows({ ...pinned, active_input: 1 })} statusAt={t0 + 25_000} />);
      expect(await screen.findByText('Input 2 took over, pinned.')).toBeInTheDocument();
      const after = allRenders();
      rerender(<StreamTable rows={switchRows({ ...pinned, active_input: 1 })} statusAt={t0 + 30_000} />);
      expect(allRenders()).toEqual(after);
    });

    it("a pinned_input change reaches the list's menu", async () => {
      const user = userEvent.setup();
      await signInAs('editor');
      mockFetch(() => json(200, { name: 'cam3' }));
      const { rerender } = renderUi(<StreamTable rows={switchRows()} statusAt={1} />);
      const before = allRenders();
      rerender(<StreamTable rows={switchRows({ pinned_input: 1, active_input: 1 })} statusAt={2} />);
      expect(allRenders()).toEqual(NAMES.map((n, i) => (before[i] ?? 0) + (n === 'cam3' ? 1 : 0)));
      await user.click(within(inputCell('cam3')).getByRole('button', { name: 'Switch input of cam3' }));
      expect(await screen.findByRole('button', { name: /^Back to automatic/ })).toBeInTheDocument();
    });
  });

  it('protocol chips list the outputs on', async () => {
    await signInAs('viewer');
    renderUi(<StreamTable rows={ROWS} />);
    const chips = (name: string) =>
      [...(screen.getByRole('link', { name }).closest('tr') as HTMLElement).querySelectorAll('span.badge.os-chip')].map(
        (c) => c.textContent,
      );
    expect(chips('cam1')).toEqual(['HLS', 'DASH', 'HTTP-TS', 'RTMP', 'RTSP', 'SRT']);
    expect(chips('cam2')).toEqual([]);
  });

  it('REC follows the protocols of a stream whose recording gets media', async () => {
    await signInAs('viewer');
    renderUi(
      <StreamTable rows={[row('cam1', { outputs: ['hls'], recording: true }), row('cam2', { outputs: ['hls'] })]} />,
    );
    const cell = (name: string) =>
      (screen.getByRole('link', { name }).closest('tr') as HTMLElement).querySelector('td.st-protocols') as HTMLElement;
    expect(within(cell('cam1')).getByText('REC', { selector: '.badge' })).toHaveAttribute('title', 'Recording (DVR)');
    expect(within(cell('cam2')).queryByText('REC')).toBeNull();
  });

  it('in the grid: the same filters and count, a card per stream, and the empty states', async () => {
    await signInAs('viewer');
    mockFetch(() => json(404, {}));
    const user = userEvent.setup();
    const { rerender } = renderUi(<StreamTable rows={ROWS} view="grid" onView={() => {}} />);
    expect(screen.queryByRole('table')).toBeNull();
    const cards = () =>
      within(screen.getByRole('list', { name: 'Streams' }))
        .getAllByRole('listitem')
        .map((li) => li.getAttribute('data-name'));
    expect(cards()).toEqual(['cam2', 'cam1', 'lobby', 'live-a', 'cam10']);
    await user.type(screen.getByRole('searchbox', { name: 'Filter streams' }), 'CAM1');
    await waitFor(() => expect(cards()).toEqual(['cam1', 'cam10']));
    expect(screen.getByText('2 of 5 streams', { selector: 'p' })).toBeInTheDocument();
    await user.clear(screen.getByRole('searchbox', { name: 'Filter streams' }));
    await user.type(screen.getByRole('searchbox', { name: 'Filter streams' }), 'nothing-here');
    await waitFor(() => expect(screen.getByText('No stream matches this filter.')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Clear the filter' }));
    await waitFor(() => expect(cards()).toHaveLength(5));
    rerender(<StreamTable rows={[]} view="grid" onView={() => {}} />);
    expect(screen.getByRole('heading', { name: 'No streams yet.' })).toBeInTheDocument();
  });

  it('the View switch calls onView; without onView there is none', async () => {
    await signInAs('viewer');
    const onView = vi.fn();
    const user = userEvent.setup();
    const { rerender } = renderUi(<StreamTable rows={ROWS} view="list" onView={onView} />);
    await user.click(within(screen.getByRole('radiogroup', { name: 'View' })).getByRole('radio', { name: 'Grid' }));
    expect(onView).toHaveBeenCalledWith('grid');
    rerender(<StreamTable rows={ROWS} />);
    expect(screen.queryByRole('radiogroup', { name: 'View' })).toBeNull();
  });

  it('switching the view keeps the focus on the View switch, by arrow keys and by click', async () => {
    await signInAs('viewer');
    mockFetch(() => json(404, {}));
    const user = userEvent.setup();
    renderUi(<Switching />);
    const radio = (name: string) =>
      within(screen.getByRole('radiogroup', { name: 'View' })).getByRole('radio', { name });
    const filter = screen.getByRole('searchbox', { name: 'Filter streams' });

    radio('List').focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('list', { name: 'Streams' })).toBeInTheDocument();
    expect(radio('Grid')).toHaveFocus();
    // The same toolbar, not a new one: the filter field is the element it was.
    expect(screen.getByRole('searchbox', { name: 'Filter streams' })).toBe(filter);
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('table', { name: 'Streams' })).toBeInTheDocument();
    expect(radio('List')).toHaveFocus();

    await user.click(radio('Grid'));
    expect(screen.getByRole('list', { name: 'Streams' })).toBeInTheDocument();
    expect(radio('Grid')).toHaveFocus();
    await user.click(radio('List'));
    expect(radio('List')).toHaveFocus();
    expect(screen.getByRole('searchbox', { name: 'Filter streams' })).toBe(filter);
  });

  it('the thumbnail column fetches nothing without IntersectionObserver', async () => {
    await signInAs('viewer');
    expect('IntersectionObserver' in window).toBe(false);
    const { calls } = mockFetch(() => new Response(new Blob(['jpeg']), { headers: { 'Content-Type': 'image/jpeg' } }));
    renderUi(<StreamTable rows={ROWS} />);
    await act(async () => {});
    expect(calls).toHaveLength(0);
    const cam1 = screen.getByRole('link', { name: 'cam1' }).closest('tr') as HTMLElement;
    // The placeholder: decorative, the streams icon, no image.
    expect(cam1.querySelector('.row-thumb[data-state="none"] svg')).not.toBeNull();
    expect(cam1.querySelector('img')).toBeNull();
  });

  it('filter by text and state', async () => {
    await signInAs('viewer');
    const user = userEvent.setup();
    renderUi(<StreamTable rows={ROWS} />);
    expect(names()).toEqual(['cam2', 'cam1', 'lobby', 'live-a', 'cam10']);

    await user.type(screen.getByRole('searchbox', { name: 'Filter streams' }), 'CAM1');
    await waitFor(() => expect(names()).toEqual(['cam1', 'cam10']));
    expect(screen.getByText('2 of 5 streams', { selector: 'p' })).toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox', { name: 'Filter streams' }));
    await user.type(screen.getByRole('searchbox', { name: 'Filter streams' }), 'pub');
    await waitFor(() => expect(names()).toEqual(['live-a']));

    await user.clear(screen.getByRole('searchbox', { name: 'Filter streams' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'no_input');
    await waitFor(() => expect(names()).toEqual(['cam2']));

    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'trouble');
    await waitFor(() => expect(names()).toEqual(['cam2', 'cam10']));

    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), '');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Kind' }), 'runtime');
    await waitFor(() => expect(names()).toEqual(['live-a']));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Kind' }), 'configured');
    await waitFor(() => expect(names()).toEqual(['cam2', 'cam1', 'lobby', 'cam10']));

    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'stopped');
    await waitFor(() => expect(screen.getByText('No stream matches this filter.')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Clear the filter' }));
    await waitFor(() => expect(names()).toHaveLength(5));
  });

  describe('titles and tags (server v2.0.1)', () => {
    const TITLED = [
      row('cam1', { title: 'Kênh Bóng Đá', tags: ['thể thao', 'HD'] }),
      row('cam2', { title: 'Phòng tin', tags: ['HD'] }),
      row('cam3', { tags: ['thể thao', 'a', 'b', 'c'] }),
      row('cam4'),
    ];
    const box = (name: RegExp) => screen.getByRole('checkbox', { name });

    it.each(['list', 'grid'] as const)('the %s shows the title with the name beside it, and the tags', async (view) => {
      await signInAs('viewer');
      renderUi(<StreamTable rows={TITLED} view={view} />);
      const link = screen.getByRole('link', { name: 'Kênh Bóng Đá cam1' });
      expect(link).toHaveAttribute('href', '/streams/cam1');
      const at = (name: string) => document.querySelector(`[data-name="${name}"]`) as HTMLElement;
      const tags = (name: string) => [...at(name).querySelectorAll('.st-tags > li')].map((li) => li.textContent);
      expect(tags('cam1')).toEqual(['thể thao', 'HD']);
      expect(tags('cam3')).toEqual(['thể thao', 'a', 'b', '+1 (c)']);
      // Without a title or a tag, as before.
      const plain = within(at('cam4')).getByRole('link', { name: 'cam4' });
      expect(plain).toHaveClass('mono');
      expect(tags('cam4')).toEqual([]);
    });

    it('the search finds the name, the title and a tag, without accents too', async () => {
      await signInAs('viewer');
      renderUi(<StreamTable rows={TITLED} />);
      const search = screen.getByRole('searchbox', { name: 'Filter streams' });
      const u = userEvent.setup();
      for (const [text, found] of [
        ['bong da', ['cam1']],
        ['Bóng Đá'.normalize('NFD'), ['cam1']],
        ['CAM2', ['cam2']],
        ['thể', ['cam1', 'cam3']],
      ] as const) {
        await u.clear(search);
        await u.type(search, text);
        await waitFor(() => expect(names()).toEqual(found));
      }
    });

    it('the tags filter together, and stay in the address', async () => {
      await signInAs('viewer');
      const { history } = renderUi(<StreamTable rows={TITLED} />, { path: '/streams?view=list' });
      const u = userEvent.setup();
      await u.click(screen.getByRole('button', { name: 'Tags' }));
      expect(screen.getAllByRole('checkbox').map((c) => c.closest('label')?.textContent)).toEqual([
        'a 1',
        'b 1',
        'c 1',
        'HD 2',
        'thể thao 2',
      ]);
      await u.click(box(/^thể thao/));
      expect(names()).toEqual(['cam1', 'cam3']);
      await u.click(box(/^HD/));
      expect(names()).toEqual(['cam1']);
      expect(screen.getByText('1 of 4 streams', { selector: 'p' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tags: 2' })).toHaveAttribute('aria-expanded', 'true');
      const query = new URLSearchParams(history.at(-1)?.split('?')[1]);
      expect(query.getAll('tag')).toEqual(['thể thao', 'HD']);
      expect(query.get('view')).toBe('list');
      await u.click(box(/^thể thao/));
      expect(names()).toEqual(['cam1', 'cam2']);
      // The tags are a filter, not a step: Back leaves the page.
      expect(history).toHaveLength(1);
    });

    it('a ticked tag announces the count politely', async () => {
      await signInAs('viewer');
      renderUi(<StreamTable rows={TITLED} />);
      const u = userEvent.setup();
      await u.click(screen.getByRole('button', { name: 'Tags' }));
      await u.click(box(/^HD/));
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('2 of 4 streams'));
    });

    it('an address opens the list filtered; a tag that no stream has can be cleared', async () => {
      await signInAs('viewer');
      const { history } = renderUi(<StreamTable rows={TITLED} />, { path: '/streams?tag=gone&tag=HD&view=grid' });
      expect(screen.getByText('No stream matches this filter.')).toBeInTheDocument();
      const u = userEvent.setup();
      await u.click(screen.getByRole('button', { name: 'Tags: 2' }));
      expect(box(/^gone 0/)).toBeChecked();
      await u.click(screen.getByRole('button', { name: 'Clear the filter' }));
      expect(names()).toEqual(['cam1', 'cam2', 'cam3', 'cam4']);
      expect(history.at(-1)).toBe('/streams?view=grid');
    });

    it('a list without tags has no tag filter', async () => {
      await signInAs('viewer');
      renderUi(<StreamTable rows={ROWS} />);
      expect(screen.queryByRole('button', { name: /^Tags/ })).toBeNull();
    });
  });

  it('a filter change announces the count politely', async () => {
    await signInAs('viewer');
    const user = userEvent.setup();
    renderUi(<StreamTable rows={ROWS} />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'no_input');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 of 5 streams'));
  });

  it('under StrictMode, mounting says nothing; a filter change says the count once', async () => {
    await signInAs('viewer');
    const user = userEvent.setup();
    renderUi(<StreamTable rows={ROWS} />, { strict: true });
    await act(async () => {});
    expect(screen.getByRole('status').textContent).toBe('');
    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'no_input');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 of 5 streams'));
  });

  it('sort by name and state', async () => {
    await signInAs('viewer');
    const user = userEvent.setup();
    renderUi(<StreamTable rows={ROWS} />);
    const header = (n: RegExp) => within(table()).getByRole('columnheader', { name: n });

    await user.click(within(header(/Name/)).getByRole('button'));
    expect(header(/Name/)).toHaveAttribute('aria-sort', 'ascending');
    expect(names()).toEqual(['cam1', 'cam2', 'cam10', 'live-a', 'lobby']);
    await user.click(within(header(/Name/)).getByRole('button'));
    expect(names()).toEqual(['lobby', 'live-a', 'cam10', 'cam2', 'cam1']);

    await user.click(within(header(/State/)).getByRole('button'));
    expect(header(/State/)).toHaveAttribute('aria-sort', 'ascending');
    expect(header(/Name/)).not.toHaveAttribute('aria-sort');
    expect(names()).toEqual(['cam2', 'cam10', 'cam1', 'live-a', 'lobby']);

    await user.click(within(header(/Viewers/)).getByRole('button'));
    await user.click(within(header(/Viewers/)).getByRole('button'));
    expect(header(/Viewers/)).toHaveAttribute('aria-sort', 'descending');
    expect(names()[0]).toBe('cam1');
  });

  it('runtime rows carry a Runtime badge and no Delete', async () => {
    await signInAs('editor');
    renderUi(<StreamTable rows={ROWS} />);
    const live = screen.getByRole('link', { name: 'live-a' }).closest('tr') as HTMLElement;
    expect(within(live).getByText('Runtime')).toBeInTheDocument();
    expect(within(live).queryByRole('button', { name: /Delete/ })).toBeNull();
    const cam1 = screen.getByRole('link', { name: 'cam1' }).closest('tr') as HTMLElement;
    expect(within(cam1).queryByText('Runtime')).toBeNull();
    expect(within(cam1).getByRole('button', { name: 'Delete cam1' })).toBeInTheDocument();
  });

  it('a viewer gets no Delete', async () => {
    await signInAs('viewer');
    renderUi(<StreamTable rows={ROWS} />);
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
  });

  it('Delete asks for the name, deletes, toasts and refreshes', async () => {
    await signInAs('editor');
    const user = userEvent.setup();
    const { calls } = mockFetch(() => new Response(null, { status: 204 }));
    renderUi(<StreamTable rows={ROWS} />);
    await user.click(screen.getByRole('button', { name: 'Delete cam1' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete cam1?' });
    expect(dialog).toHaveTextContent('Its viewers are cut off');
    const confirm = within(dialog).getByRole('button', { name: 'Delete' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox'), 'cam1');
    await user.click(confirm);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Deleted cam1'));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://10.0.0.5:8081/api/v1/streams/cam1');
    expect(calls[0]?.init.method).toBe('DELETE');
    expect(headerOf(calls[0]?.init ?? {}, 'If-Match')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a refused Delete keeps the dialog and shows why', async () => {
    await signInAs('editor');
    const user = userEvent.setup();
    mockFetch(() =>
      json(409, { error: { code: 'config_changed', message: 'the config file was edited: reload it first' } }),
    );
    renderUi(<StreamTable rows={ROWS} />);
    await user.click(screen.getByRole('button', { name: 'Delete cam1' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete cam1?' });
    await user.type(within(dialog).getByRole('textbox'), 'cam1');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('the config file was edited: reload it first');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => {});
  });
});
