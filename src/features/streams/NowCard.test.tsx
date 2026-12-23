import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Status, Stream } from '../../api/queries';
import { signOut } from '../../api/session';
import { mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { status } from '../../test/streams';
import { inputStat, renditionStat, statsStatus } from '../../test/v201';
import { formatDateTime } from '../../ui/format';
import { inputWords } from './InputDots';
import { NowCard } from './NowCard';

afterEach(() => {
  signOut('user');
  vi.useRealTimers();
});

const RESOLVED: Stream = { name: 'cam1', inputs: [{ url: 'a' }, { url: 'b' }, { url: 'c' }] };

const card = () => screen.getByRole('region', { name: 'Now' });

describe('NowCard', () => {
  it('input dots: one per input, the active one marked, "Input 2 of 3"', async () => {
    await signInAs('viewer');
    const st = status('cam1', {
      inputs: ['rtmp://u:pw@one.example/live/a', 'rtsp://two.example/b', 'srt://three.example:9000'],
      active_input: 1,
      input_switches: 3,
    });
    renderUi(<NowCard name="cam1" status={st} statusAt={1} statusFailed={false} failed={[]} resolved={RESOLVED} />);
    const group = within(card()).getByRole('img', { name: 'Input 2 of 3 · 3 switches' });
    const dots = group.querySelectorAll('.input-dot');
    expect(dots).toHaveLength(3);
    expect([...dots].map((d) => d.getAttribute('data-active'))).toEqual(['false', 'true', 'false']);
    expect(dots[0]).toHaveAttribute('title', 'Input 1: rtmp://xxxxx@one.example/live/a');
    expect(card()).toHaveTextContent('Input 2 of 3 · 3 switches');
    expect(card().innerHTML).not.toContain('pw@');
  });

  it('no input in use says so', async () => {
    await signInAs('viewer');
    renderUi(
      <NowCard
        name="cam1"
        status={status('cam1', { active_input: -1, state: 'no_input', since: null })}
        statusAt={1}
        statusFailed={false}
        failed={[]}
        resolved={RESOLVED}
      />,
    );
    expect(card()).toHaveTextContent('No input in use');
    expect(card()).toHaveTextContent('between runs');
    expect(within(card()).getByRole('img', { name: 'No input in use · 0 of 1 failed' })).toBeInTheDocument();
  });

  it('a viewers sparkline after two status reads', async () => {
    await signInAs('viewer');
    const one = status('cam1', { sessions: { hls: 3, dash: 1 } });
    const { rerender } = renderUi(
      <NowCard name="cam1" status={one} statusAt={1000} statusFailed={false} failed={[]} resolved={RESOLVED} />,
    );
    expect(card()).toHaveTextContent('HLS 3, DASH 1');
    expect(within(card()).getByText('4')).toBeInTheDocument();
    // One point is not a line yet.
    expect(within(card()).queryByRole('img', { name: /^Viewers, last/ })).toBeNull();
    // The same read again (no new dataUpdatedAt) adds nothing.
    rerender(<NowCard name="cam1" status={one} statusAt={1000} statusFailed={false} failed={[]} resolved={RESOLVED} />);
    expect(within(card()).queryByRole('img', { name: /^Viewers, last/ })).toBeNull();
    const two = status('cam1', { sessions: { hls: 5 } });
    rerender(<NowCard name="cam1" status={two} statusAt={6000} statusFailed={false} failed={[]} resolved={RESOLVED} />);
    expect(within(card()).getByRole('img', { name: 'Viewers, last 2 reads' })).toBeInTheDocument();
    expect(within(card()).queryByText('stale')).toBeNull();
  });

  it('a failed status read marks the sparkline "stale" and pushes no point', async () => {
    await signInAs('viewer');
    const st = (n: number) => status('cam1', { sessions: { hls: n } });
    const { rerender } = renderUi(
      <NowCard name="cam1" status={st(1)} statusAt={1} statusFailed={false} failed={[]} resolved={RESOLVED} />,
    );
    rerender(<NowCard name="cam1" status={st(2)} statusAt={2} statusFailed={false} failed={[]} resolved={RESOLVED} />);
    // The read failed: react-query keeps the last data and its time.
    rerender(<NowCard name="cam1" status={st(2)} statusAt={2} statusFailed failed={[]} resolved={RESOLVED} />);
    expect(within(card()).getByRole('img', { name: 'Viewers, last 2 reads' })).toBeInTheDocument();
    const badge = within(card()).getByText('stale');
    expect(badge.closest('.badge')).toHaveAttribute(
      'title',
      'The last status read failed: the line stops at the last good read.',
    );
  });

  it('tracks as chips with an icon and the words: "Video H.264", "Audio AAC"', async () => {
    await signInAs('viewer');
    const st = status('cam1', {
      tracks: [
        { track: 0, kind: 'video', codec: 'h264' },
        { track: 1, kind: 'audio', codec: 'aac' },
      ],
    });
    renderUi(<NowCard name="cam1" status={st} statusAt={1} statusFailed={false} failed={[]} resolved={RESOLVED} />);
    const chips = [...card().querySelectorAll('.badge.os-chip')];
    expect(chips.map((c) => c.textContent)).toEqual(['Video H.264', 'Audio AAC']);
    for (const c of chips) expect(c.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('without tracks: "No tracks yet"; the generation line', async () => {
    await signInAs('viewer');
    renderUi(
      <NowCard
        name="cam1"
        status={status('cam1', { generation: 7, rebuilds: 2, restarts: 4 })}
        statusAt={1}
        statusFailed={false}
        failed={[]}
        resolved={RESOLVED}
      />,
    );
    expect(card()).toHaveTextContent('No tracks yet');
    expect(card()).toHaveTextContent('7 · 2 rebuilt for edits · 4 restarted after failures');
  });

  it('the last error shows its part, its redacted text and its time', async () => {
    await signInAs('viewer');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T08:05:00Z'));
    const st: Status = status('cam1', {
      last_error: 'input 1: rtmp://u:secret@src.example/live failed',
      last_error_at: '2026-12-07T08:00:00Z',
    });
    renderUi(<NowCard name="cam1" status={st} statusAt={1} statusFailed={false} failed={[]} resolved={RESOLVED} />);
    expect(within(card()).getByText('Input 2')).toHaveClass('badge', 'os-chip');
    expect(card()).toHaveTextContent('rtmp://xxxxx@src.example/live failed');
    const ago = within(card()).getByText('5 min ago');
    expect(ago).toHaveAttribute('title', formatDateTime('2026-12-07T08:00:00Z'));
    expect(card().innerHTML).not.toContain('secret');
  });

  it('no last error: "No error"', async () => {
    await signInAs('viewer');
    renderUi(
      <NowCard name="cam1" status={status('cam1')} statusAt={1} statusFailed={false} failed={[]} resolved={RESOLVED} />,
    );
    expect(card()).toHaveTextContent('No error');
  });

  it('the input dots mark a failed input', async () => {
    await signInAs('viewer');
    const st = status('cam1', {
      state: 'no_input',
      inputs: ['rtmp://one.example/a', 'rtsp://two.example/b', 'srt://three.example:9000'],
      active_input: -1,
    });
    renderUi(<NowCard name="cam1" status={st} statusAt={1} statusFailed={false} failed={[1]} resolved={RESOLVED} />);
    expect(within(card()).getByRole('img', { name: 'No input in use · 1 of 3 failed' })).toBeInTheDocument();
    const dots = [...card().querySelectorAll('.input-dot')];
    expect(dots.map((d) => d.hasAttribute('data-failed'))).toEqual([false, true, false]);
    expect(dots[1]).toHaveAttribute('title', 'Input 2: rtsp://two.example/b, failed');
  });

  it('the thumbnail shows when the stream makes one', async () => {
    await signInAs('viewer');
    mockFetch(() => new Response(null, { status: 404 }));
    renderUi(
      <NowCard
        name="cam1"
        status={status('cam1')}
        statusAt={1}
        statusFailed={false}
        failed={[]}
        resolved={{ ...RESOLVED, thumbnail: { interval_sec: 10 } }}
      />,
    );
    expect(await screen.findByText('No thumbnail yet.')).toBeInTheDocument();
  });

  describe('the Ingest item (a v2.0.1 status)', () => {
    const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
    const ingest = () => {
      const t = within(card()).getByText('Ingest', { selector: '.datagrid-title' });
      const item = t.closest('.datagrid-item');
      if (!(item instanceof HTMLElement)) throw new Error('no Ingest item');
      return item;
    };
    const at = (kbps: number, since = ago(60_000)) =>
      statsStatus('cam1', { since, input_stats: [inputStat(0, { state: 'active', bitrate_kbps: kbps })] });

    it("the Ingest item shows the active input's rate", async () => {
      await signInAs('viewer');
      renderUi(
        <NowCard
          name="cam1"
          status={statsStatus('cam1', { since: ago(60_000) })}
          statusAt={Date.now()}
          statusFailed={false}
          failed={[]}
          resolved={RESOLVED}
        />,
      );
      expect(within(ingest()).getByText('4.5 Mbit/s')).toHaveClass('now-figure');
    });

    it('a new generation says Measuring…, not an amber dash', async () => {
      await signInAs('viewer');
      renderUi(
        <NowCard
          name="cam1"
          status={at(0)}
          measuring
          statusAt={Date.now()}
          statusFailed={false}
          failed={[]}
          resolved={RESOLVED}
        />,
      );
      expect(ingest()).toHaveTextContent('Measuring…');
      expect(card().querySelector('.now-ingest--none')).toBeNull();
    });

    it('a rate in the first 10 s shows the rate, not Measuring…', async () => {
      await signInAs('viewer');
      renderUi(
        <NowCard
          name="cam1"
          status={at(4500)}
          measuring
          statusAt={Date.now()}
          statusFailed={false}
          failed={[]}
          resolved={RESOLVED}
        />,
      );
      expect(within(ingest()).getByText('4.5 Mbit/s')).toHaveClass('now-figure');
      expect(ingest()).not.toHaveTextContent('Measuring…');
    });

    it('a running stream whose active input delivers nothing shows an amber dash', async () => {
      await signInAs('viewer');
      renderUi(
        <NowCard
          name="cam1"
          status={at(0)}
          statusAt={Date.now()}
          statusFailed={false}
          failed={[]}
          resolved={RESOLVED}
        />,
      );
      const dash = within(ingest()).getByText('—');
      expect(dash).toHaveAttribute('title', 'No media from the active input');
      expect(dash.closest('.now-ingest--none')).not.toBeNull();
      // A screen reader hears the words, not the dash.
      expect(dash).toHaveAttribute('aria-hidden', 'true');
      expect(ingest().querySelector('.now-ingest--none .visually-hidden')).toHaveTextContent(
        'No media from the active input',
      );
      expect(ingest()).not.toHaveTextContent('Measuring…');
    });

    it('a stream that is not running shows no dash and no rate', async () => {
      await signInAs('viewer');
      renderUi(
        <NowCard
          name="cam1"
          status={statsStatus('cam1', { state: 'no_input', active_input: -1, since: null })}
          statusAt={Date.now()}
          statusFailed={false}
          failed={[]}
          resolved={RESOLVED}
        />,
      );
      expect(ingest()).toHaveTextContent('No input in use');
      expect(card().querySelector('.now-ingest--none')).toBeNull();
      expect(ingest()).not.toHaveTextContent('Measuring…');
    });

    it('one ingest point per new read', async () => {
      await signInAs('viewer');
      const t0 = Date.now();
      const el = (kbps: number, t: number) => (
        <NowCard name="cam1" status={at(kbps)} statusAt={t} statusFailed={false} failed={[]} resolved={RESOLVED} />
      );
      const { rerender } = renderUi(el(1000, t0));
      expect(within(card()).queryByRole('img', { name: /^Ingest bitrate/ })).toBeNull();
      rerender(el(2000, t0 + 5000));
      rerender(el(3000, t0 + 10_000));
      const spark = within(card()).getByRole('img', { name: 'Ingest bitrate, last 3 reads' });
      // Green, as the dashboard's ingest card; the viewers line is azure.
      expect(spark.querySelector('.sparkline-area')).toHaveAttribute('fill', 'var(--tblr-green)');
      // The same read again adds nothing.
      rerender(el(3000, t0 + 10_000));
      expect(within(card()).getByRole('img', { name: 'Ingest bitrate, last 3 reads' })).toBeInTheDocument();
    });

    it('a failed status read marks the ingest line stale, as the viewers line', async () => {
      await signInAs('viewer');
      const t0 = Date.now();
      const el = (kbps: number, t: number, failedRead: boolean) => (
        <NowCard name="cam1" status={at(kbps)} statusAt={t} statusFailed={failedRead} failed={[]} resolved={RESOLVED} />
      );
      const { rerender } = renderUi(el(1000, t0, false));
      rerender(el(2000, t0 + 5000, false));
      rerender(el(9000, t0 + 10_000, true));
      const spark = within(card()).getByRole('img', { name: 'Ingest bitrate, last 2 reads' });
      const badge = spark.closest('.now-spark')?.querySelector('.now-stale');
      expect(badge).toHaveTextContent('stale');
      expect(badge).toHaveAttribute('title', 'The last status read failed: the line stops at the last good read.');
      rerender(el(3000, t0 + 15_000, false));
      expect(within(card()).getByRole('img', { name: 'Ingest bitrate, last 3 reads' })).toBeInTheDocument();
      expect(within(card()).queryByText('stale')).toBeNull();
    });

    it('no in-and-out line at 0 while the generation is measuring', async () => {
      await signInAs('viewer');
      const el = (kbps: number, out: number, measuring: boolean) => (
        <NowCard
          name="cam1"
          measuring={measuring}
          status={{ ...at(kbps), renditions: [renditionStat('720p', { bitrate_kbps: out })] }}
          statusAt={Date.now()}
          statusFailed={false}
          failed={[]}
          resolved={RESOLVED}
        />
      );
      const flow = () => card().querySelector('.media-flow')?.textContent ?? null;
      const { rerender } = renderUi(el(0, 0, true));
      expect(ingest()).toHaveTextContent('Measuring…');
      expect(flow()).toBeNull();
      // One side is known before the other: still no 0 beside it.
      rerender(el(4500, 0, true));
      expect(flow()).toBeNull();
      rerender(el(4500, 2400, true));
      expect(flow()).toBe('4.5 Mbit/s in → 2.4 Mbit/s out');
      // Past the measuring window a 0 is a fact.
      rerender(el(0, 0, false));
      expect(flow()).toBe('0 kbit/s in → 0 kbit/s out');
    });

    it("the Tracks item becomes v1's media summary", async () => {
      await signInAs('viewer');
      renderUi(
        <NowCard
          name="cam1"
          status={statsStatus('cam1', { since: ago(60_000) })}
          statusAt={Date.now()}
          statusFailed={false}
          failed={[]}
          resolved={RESOLVED}
        />,
      );
      expect(within(card()).getByRole('heading', { name: 'Input media' })).toBeInTheDocument();
      expect(within(card()).queryByText('Tracks', { selector: '.datagrid-title' })).toBeNull();
    });
  });

  it("an older server's status shows no stats", async () => {
    await signInAs('viewer');
    const st = status('cam1', {
      tracks: [
        { track: 0, kind: 'video', codec: 'h264' },
        { track: 1, kind: 'audio', codec: 'aac' },
      ],
    });
    renderUi(
      <NowCard name="cam1" status={st} statusAt={Date.now()} statusFailed={false} failed={[]} resolved={RESOLVED} />,
    );
    expect(within(card()).queryByText('Ingest')).toBeNull();
    expect(within(card()).queryByRole('heading', { name: 'Input media' })).toBeNull();
    expect(within(card()).getByText('Tracks', { selector: '.datagrid-title' })).toBeInTheDocument();
    expect([...card().querySelectorAll('.badge.os-chip')].map((c) => c.textContent)).toEqual([
      'Video H.264',
      'Audio AAC',
    ]);
  });

  it('reading its status: a busy note', async () => {
    await signInAs('viewer');
    renderUi(
      <NowCard name="cam1" status={undefined} statusAt={0} statusFailed={false} failed={[]} resolved={RESOLVED} />,
    );
    expect(card()).toHaveTextContent('Reading its status…');
  });

  it('the Inputs item holds the Switch input menu for an editor', async () => {
    await signInAs('editor');
    const st = statsStatus('cam1', { inputs: ['rtmp://a.example/a', 'rtmp://b.example/b'] });
    const { unmount } = renderUi(
      <NowCard name="cam1" status={st} statusAt={Date.now()} statusFailed={false} failed={[]} resolved={RESOLVED} />,
    );
    const inputs = within(card()).getByText('Inputs', { selector: '.datagrid-title' }).parentElement as HTMLElement;
    expect(within(inputs).getByRole('button', { name: 'Switch input' })).toBeInTheDocument();
    unmount();
    signOut('user');
    await signInAs('viewer');
    renderUi(
      <NowCard name="cam1" status={st} statusAt={Date.now()} statusFailed={false} failed={[]} resolved={RESOLVED} />,
    );
    expect(within(card()).queryByRole('button', { name: 'Switch input' })).toBeNull();
  });

  it('inputWords says pinned', () => {
    const st = statsStatus('cam1', {
      inputs: ['rtmp://a', 'rtmp://b', 'rtmp://c'],
      active_input: 1,
      pinned_input: 1,
      input_switches: 4,
    });
    expect(inputWords(st, [])).toBe('Input 2 of 3 · pinned · 4 switches');
    // Pinned to an input not yet in use: not pinned in the words (the menu says Switching…).
    expect(inputWords({ ...st, active_input: 0 }, [])).toBe('Input 1 of 3 · 4 switches');
  });
});
