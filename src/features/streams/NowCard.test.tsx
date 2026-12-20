import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Status, Stream } from '../../api/queries';
import { signOut } from '../../api/session';
import { mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { status } from '../../test/streams';
import { formatDateTime } from '../../ui/format';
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

  it('reading its status: a busy note', async () => {
    await signInAs('viewer');
    renderUi(
      <NowCard name="cam1" status={undefined} statusAt={0} statusFailed={false} failed={[]} resolved={RESOLVED} />,
    );
    expect(card()).toHaveTextContent('Reading its status…');
  });
});
