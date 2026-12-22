import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedEvent } from '../../api/feedHub';
import { signOut } from '../../api/session';
import { Events, PER_TAB_NOTE } from '../../pages/Events';
import { FakeChannels, FakeLocks, makeTab, settle, streamResponse } from '../../test/feed';
import { json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { ANNOUNCE_MS, EventTable, FAMILIES, familiesOf, filterOf, summaryOf } from './EventTable';
import { setLiveFeedEnv } from './useLiveFeed';

const E = (id: number, type: string, data: object = {}, stream?: string): FeedEvent => ({
  id: `b-${id}`,
  type,
  time: '2026-12-07T09:05:03Z',
  data,
  ...(stream === undefined ? {} : { stream }),
});

/** The table fed by a test: push adds events newest first, as the feed does. */
function Fed({ initial, onFilter }: { initial: FeedEvent[]; onFilter?(f: string[]): void }) {
  const [events, setEvents] = useState(initial);
  const [total, setTotal] = useState(initial.length);
  const [filter, setFilter] = useState<string[]>(['*']);
  push = (more) => {
    setEvents((es) => [...more.reverse(), ...es]);
    setTotal((t) => t + more.length);
  };
  return (
    <EventTable
      events={events}
      total={total}
      filter={filter}
      onFilter={(f) => {
        setFilter(f);
        onFilter?.(f);
      }}
    />
  );
}
let push: (more: FeedEvent[]) => void = () => {};

beforeEach(async () => {
  await signInAs('viewer');
});

afterEach(() => {
  vi.useRealTimers();
  setLiveFeedEnv(null);
  signOut('user');
});

const rows = () => screen.getAllByRole('row').slice(1);

describe('EventTable', () => {
  it('time, type, stream, summary', () => {
    renderUi(
      <Fed
        initial={[
          E(
            2,
            'input.failed',
            { input: 1, url: 'rtmp://u:pw@cam/live/key', error: 'dial rtmp://u:pw@cam: timeout' },
            'cam7',
          ),
          E(1, 'config.applied', { source: 'api', etag: '"v2"', restart_required: ['server.api.listen'] }),
        ]}
      />,
    );
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Time',
      'Type',
      'Stream',
      'Summary',
    ]);
    const [first, second] = rows();
    const cells = within(first as HTMLElement).getAllByRole('cell');
    expect(cells[0]?.querySelector('time')).toHaveAttribute('dateTime', '2026-12-07T09:05:03Z');
    expect(cells[1]).toHaveTextContent('input.failed');
    expect(within(cells[2] as HTMLElement).getByRole('link', { name: 'cam7' })).toHaveAttribute(
      'href',
      '/streams/cam7',
    );
    // No secret reaches the page, even one the server failed to hide.
    expect(cells[3]).toHaveTextContent('Input 1 failed: dial rtmp://xxxxx@cam: timeout');
    expect(first).not.toHaveTextContent('pw');
    expect(second).toHaveTextContent('Config applied through the API; a restart is needed for server.api.listen');
  });

  it('summaries for every family', () => {
    const cases: [FeedEvent, string][] = [
      [E(1, 'server.started', { version: '2.0.0' }), 'Server 2.0.0 started'],
      [E(1, 'server.stopping'), 'Server stopping'],
      [E(1, 'config.applied', { source: 'file', restart_required: [] }), 'Config applied from the file'],
      [E(1, 'config.reload_failed', { error: 'bad yaml' }), 'Config reload failed: bad yaml'],
      [E(1, 'tls.reload_failed', { error: 'no file' }), 'Certificate reload failed: no file'],
      [E(1, 'stream.created', { disabled: true }), 'Created, disabled'],
      [E(1, 'stream.created', { runtime: true, template: 'pub' }), 'Runtime stream started from template pub'],
      [E(1, 'stream.updated', { applied: 'rebuild' }), 'Edited: applied as rebuild'],
      [E(1, 'stream.deleted', { runtime: true, reason: 'idle' }), 'Runtime stream ended: idle'],
      [E(1, 'stream.deleted'), 'Deleted'],
      [E(1, 'stream.failed', { error: 'exit 1', restarts: 2, retry_in_ms: 30000 }), 'Failed: exit 1; restarts in 30 s'],
      [
        E(1, 'input.active', { input: 0, url: 'srt://h:9000?passphrase=abc' }),
        'Input 0 active: srt://h:9000?passphrase=xxxxx',
      ],
      [E(1, 'input.switched', { from: 0, to: 1, url: 'udp://x:1' }), 'Switched from input 0 to input 1: udp://x:1'],
      [
        E(1, 'input.switched', { from: -1, to: 1, url: 'udp://x:1' }),
        'Switched to input 1 (the active input was removed)',
      ],
      [
        E(1, 'input.switched', { from: 0, to: 1, url: 'udp://x:1', reason: 'manual' }),
        'Switched from input 0 to input 1 by hand: udp://x:1',
      ],
      [
        E(1, 'input.switched', { from: 0, to: 1, url: 'udp://x:1', reason: 'failover' }),
        'Switched from input 0 to input 1 after a failure: udp://x:1',
      ],
      [
        E(1, 'input.switched', { from: 1, to: 0, url: 'udp://x:1', reason: 'failback' }),
        'Switched from input 1 to input 0 back to a preferred input: udp://x:1',
      ],
      [
        E(1, 'input.switched', { from: 0, to: 1, url: 'udp://x:1', reason: 'edit' }),
        'Switched from input 0 to input 1 after an edit: udp://x:1',
      ],
      [
        E(1, 'input.switched', { from: 0, to: 1, url: 'udp://x:1', reason: 'unknown-later' }),
        'Switched from input 0 to input 1: udp://x:1',
      ],
      [
        E(1, 'input.switched', { from: -1, to: 1, url: 'udp://x:1', reason: 'edit' }),
        'Switched to input 1 (the active input was removed): udp://x:1',
      ],
      [
        E(1, 'input.switched', { to: 1, url: 'udp://x:1', reason: 'manual' }),
        'Switched to input 1 (the active input was removed): udp://x:1',
      ],
      [E(1, 'transcoder.started', { child: 'thumbnailer', pid: 9, spawns: 3 }), 'Thumbnailer started again (start 3)'],
      [E(1, 'transcoder.exited', { child: 'transcoder', pid: 9, error: 'signal' }), 'Transcoder exited: signal'],
      [
        E(1, 'push.failed', { push: 'yt', target: 'rtmp://a/live/KEY', error: 'refused' }),
        'Push yt to rtmp://a/live/KEY failed',
      ],
      [E(1, 'webhook.test', { target: 'ops' }), 'Test sent to ops'],
      [E(1, 'recording.stopped', { reason: 'dvr_off' }), 'Recording stopped: dvr_off'],
      [
        E(1, 'session.ended', {
          direction: 'play',
          output: 'hls',
          remote: '10.0.0.9',
          reason: 'idle',
          bytes: 2048,
          duration_ms: 61000,
        }),
        'Play hls from 10.0.0.9 ended: idle, 1 min, 2.0 KiB',
      ],
      [
        E(1, 'session.started', { direction: 'play', output: 'hls', remote: '10.0.0.9', country: 'VN' }),
        'Play hls from 10.0.0.9 (Vietnam)',
      ],
      [
        E(1, 'session.ended', {
          direction: 'publish',
          output: 'rtmp',
          remote: '10.0.0.9:5000',
          country: 'DE',
          reason: 'listener_closed',
        }),
        'Publish rtmp from 10.0.0.9:5000 (Germany) ended: its listener was closed or changed',
      ],
      [E(1, 'stream.restarted', { reason: 'operator' }), 'Restarted by hand'],
      [E(1, 'stream.restarted', { reason: 'moon_phase' }), 'Restarted: moon_phase'],
      [E(1, 'future.thing'), ''],
    ];
    for (const [e, want] of cases) expect(summaryOf(e)).toContain(want);
  });

  it('session.refused says why', () => {
    const refused = (o: object) =>
      summaryOf(
        E(1, 'session.refused', {
          served: 'cam1',
          output: 'hls',
          remote: '192.0.2.4',
          timeshift: false,
          reason: 'country_not_allowed',
          policy: 'geo-vn',
          ...o,
        }),
      );
    expect(refused({})).toBe('Refused hls play of cam1 from 192.0.2.4: country not allowed (policy geo-vn)');
    expect(refused({ timeshift: true })).toBe(
      'Refused hls play of cam1 from 192.0.2.4: country not allowed (policy geo-vn) (DVR)',
    );
    // The server leaves timeshift out when it is false.
    expect(refused({ timeshift: undefined })).not.toContain('DVR');
    expect(refused({ reason: 'held', policy: '' })).toBe(
      'Refused hls play of cam1 from 192.0.2.4: kicked a moment ago',
    );
    // A player limit, and where the viewer is.
    expect(refused({ reason: 'address_limit', policy: '', country: 'VN' })).toBe(
      'Refused hls play of cam1 from 192.0.2.4 (Vietnam): too many players from its address',
    );
    expect(refused({ reason: 'stream_limit', policy: '' })).toContain('too many players on the stream');
    expect(refused({ reason: 'server_limit', policy: '' })).toContain('too many players on the server');
    // A reason of a newer server shows as the server names it.
    expect(refused({ reason: 'moon_phase', policy: '' })).toBe('Refused hls play of cam1 from 192.0.2.4: moon_phase');
    // A URL's credentials in what the server names are never shown.
    for (const k of ['served', 'policy', 'output', 'remote', 'country']) {
      const line = refused({ [k]: 'rtmp://u:secret@h/x' });
      expect(line, k).toMatch(/^Refused /);
      expect(line, k).not.toContain('secret');
    }
    // Its family is the opt-in one.
    expect(familiesOf(['*']).has('session')).toBe(false);
  });

  it('pause and resume', async () => {
    const user = userEvent.setup();
    renderUi(<Fed initial={[E(1, 'stream.started', {}, 'cam1')]} />);
    expect(screen.getByText('1 event shown')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    act(() => push([E(2, 'stream.stopped', {}, 'cam1'), E(3, 'stream.started', {}, 'cam1')]));
    // Held: the rows stay as they were, and a count says what came.
    expect(rows()).toHaveLength(1);
    expect(screen.getByText('Paused with 1 event shown; 2 new since.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    expect(rows()).toHaveLength(3);
    expect(rows()[0]).toHaveTextContent('stream.started');
    expect(screen.getByText('3 events shown')).toBeInTheDocument();
  });

  it('family checkboxes', async () => {
    const user = userEvent.setup();
    const seen: string[][] = [];
    renderUi(<Fed initial={[]} onFilter={(f) => seen.push(f)} />);
    const group = screen.getByRole('group', { name: 'Show' });
    const boxes = within(group).getAllByRole('checkbox');
    expect(boxes).toHaveLength(FAMILIES.length);
    // Every family but sessions, which are opt-in.
    const sessions = within(group).getByRole('checkbox', { name: /Sessions/ });
    expect(sessions).not.toBeChecked();
    expect(boxes.filter((b) => b !== sessions).every((b) => (b as HTMLInputElement).checked)).toBe(true);
    await user.click(sessions);
    expect(seen.at(-1)).toEqual(['*', 'session.*']);
    await user.click(within(group).getByRole('checkbox', { name: 'Config' }));
    expect(seen.at(-1)).toEqual([
      'stream.*',
      'input.*',
      'transcoder.*',
      'push.*',
      'recording.*',
      'webhook.*',
      'tls.*',
      'server.*',
      'session.*',
    ]);
    expect(within(group).getByRole('checkbox', { name: 'Config' })).not.toBeChecked();
    // The two directions agree.
    expect(filterOf(familiesOf(['*']))).toEqual(['*']);
    expect([...familiesOf(['stream.*', 'session.*'])]).toEqual(['stream', 'session']);
  });

  it('family filters stay checkboxes', async () => {
    const user = userEvent.setup();
    const seen: string[][] = [];
    renderUi(<Fed initial={[]} onFilter={(f) => seen.push(f)} />);
    const group = screen.getByRole('group', { name: 'Show' });
    // Tabler's select group, pills that are checkboxes underneath.
    expect(group.querySelector('.form-selectgroup.form-selectgroup-pills')).not.toBeNull();
    for (const f of FAMILIES) {
      const box = within(group).getByRole('checkbox', { name: f.label });
      expect(box).toHaveClass('form-selectgroup-input');
      expect(box.closest('label')).toHaveClass('form-selectgroup-item');
    }
    // The opt-in hint describes the box without changing its name.
    expect(within(group).getByRole('checkbox', { name: 'Sessions' })).toHaveAccessibleDescription(
      'every play and publish',
    );
    // A box is ticked from the keyboard, too.
    within(group).getByRole('checkbox', { name: 'Sessions' }).focus();
    await user.keyboard(' ');
    expect(seen.at(-1)).toEqual(['*', 'session.*']);
  });

  it('the table is dense, in a flush card with the filters and Pause in its header', () => {
    renderUi(<Fed initial={[E(1, 'stream.started', {}, 'cam1')]} />);
    const table = screen.getByRole('table', { name: 'Events, newest first' });
    expect(table).toHaveClass('table-sm', 'card-table');
    const card = table.closest('.card') as HTMLElement;
    expect(table.closest('.card-body')).toBeNull();
    const header = card.querySelector(':scope > .card-header') as HTMLElement;
    expect(within(header).getByRole('group', { name: 'Show' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(within(header).getByText('1 event shown')).toBeInTheDocument();
  });

  it('not aria-live; a polite count', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    renderUi(<Fed initial={[]} />);
    const table = screen.getByRole('table');
    expect(table.closest('[aria-live]')).toBeNull();
    expect(table).not.toHaveAttribute('aria-live');
    const region = document.querySelector('[aria-live="polite"]') as HTMLElement;
    act(() => push([E(1, 'stream.started'), E(2, 'stream.stopped')]));
    act(() => push([E(3, 'stream.started')]));
    expect(region).not.toHaveTextContent('new');
    act(() => {
      vi.advanceTimersByTime(ANNOUNCE_MS);
    });
    // One line for the three, not one per event.
    expect(region).toHaveTextContent('3 events new');
    act(() => push([E(4, 'stream.started')]));
    act(() => {
      vi.advanceTimersByTime(ANNOUNCE_MS);
    });
    expect(region).toHaveTextContent('1 event new');
  });
});

describe('Events page', () => {
  it('the per-tab note shows when this tab feeds itself, as plain info', async () => {
    const world = { locks: new FakeLocks(), channels: new FakeChannels() };
    const tab = makeTab(world);
    tab.env.locks = { request: () => Promise.reject(new DOMException('no', 'SecurityError')) };
    setLiveFeedEnv(tab.env);
    mockFetch((url, init) =>
      new URL(url).pathname === '/api/v1/events'
        ? streamResponse(init).res
        : json(404, { error: { code: 'not_found', message: 'no' } }),
    );
    const { unmount } = renderUi(<Events />);
    const note = await screen.findByText(PER_TAB_NOTE);
    expect(PER_TAB_NOTE).toBe('Live updates in this tab use their own connection.');
    // Not a warning: no alert role, no warn tone.
    expect(note.closest('[role="alert"], [data-tone="warn"]')).toBeNull();
    expect(await screen.findByText('Live: new events appear at the top.')).toBeInTheDocument();
    unmount();
    await settle();
  });

  it('no note while the tab shares the feed', async () => {
    const world = { locks: new FakeLocks(), channels: new FakeChannels() };
    setLiveFeedEnv(makeTab(world).env);
    mockFetch((url, init) =>
      new URL(url).pathname === '/api/v1/events'
        ? streamResponse(init).res
        : json(404, { error: { code: 'not_found', message: 'no' } }),
    );
    const { unmount } = renderUi(<Events />);
    expect(await screen.findByText('Live: new events appear at the top.')).toBeInTheDocument();
    expect(screen.queryByText(PER_TAB_NOTE)).toBeNull();
    // Tabler's page header: the Live group as the pretitle, the h1 as before.
    const h1 = screen.getByRole('heading', { level: 1, name: 'Events' });
    expect(h1.closest('.page-header')?.querySelector('.page-pretitle')).toHaveTextContent('Live');
    unmount();
    await settle();
  });
});
