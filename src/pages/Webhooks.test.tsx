import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../api/session';
import { settle } from '../test/feed';
import { headerOf, json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { stateOf, TEST_REREAD_MS, TEXT, Webhooks } from './Webhooks';

afterEach(() => {
  vi.useRealTimers();
  signOut('user');
});

const STATUS = {
  events: { published: 1204, dropped: 3 },
  targets: [
    {
      name: 'ops',
      kind: 'http',
      target: 'https://hooks.example.net',
      disabled: false,
      queued: 2,
      delivered: 410,
      failures: 7,
      dropped: 1,
      last_delivered_at: '2026-12-07T08:00:00Z',
      last_error: 'status 503 from https://u:pw@hooks.example.net',
      last_error_at: '2026-12-07T09:00:00Z',
    },
    {
      name: 'archive',
      kind: 'file',
      target: 'events/all.jsonl',
      disabled: false,
      queued: 0,
      delivered: 9,
      failures: 0,
      dropped: 0,
      last_delivered_at: '2026-12-07T09:00:00Z',
    },
    {
      name: 'old',
      kind: 'http',
      target: 'http://10.0.0.9:9000',
      disabled: true,
      queued: 0,
      delivered: 0,
      failures: 0,
      dropped: 0,
    },
  ],
};

function serve(test: () => Response = () => json(202, { id: 'b-99' })) {
  return mockFetch((url, init) => {
    const path = new URL(url).pathname;
    if (path === '/api/v1/webhooks') return json(200, STATUS);
    if (path.startsWith('/api/v1/webhooks/') && init.method === 'POST') return test();
    return json(404, { error: { code: 'not_found', message: 'no' } });
  });
}

const row = (name: string) => screen.getByRole('rowheader', { name }).closest('tr') as HTMLElement;

describe('Webhooks', () => {
  it('targets with state, queued, failures, last error; Send test (editor) toasts "Test queued"; bus counters', async () => {
    await signInAs('editor');
    const { calls } = serve();
    const user = userEvent.setup();
    renderUi(<Webhooks />);
    expect(await screen.findByRole('rowheader', { name: 'ops' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Name',
      'Target',
      'State',
      'Queued',
      'Delivered',
      'Failures',
      'Dropped',
      'Last error',
      'Actions',
    ]);
    const ops = within(row('ops')).getAllByRole('cell');
    expect(ops.map((c) => c.textContent)).toEqual([
      'https://hooks.example.net',
      expect.stringContaining('Failing'),
      '2',
      '410',
      '7',
      '1',
      expect.stringContaining('status 503 from https://xxxxx@hooks.example.net'),
      'Send test',
    ]);
    expect(row('ops')).not.toHaveTextContent('pw@');
    expect(row('archive')).toHaveTextContent('File events/all.jsonl');
    expect(row('archive')).toHaveTextContent('Delivering');
    expect(row('old')).toHaveTextContent('Disabled');
    expect(within(row('old')).getByRole('button', { name: 'Send test to old' })).toBeDisabled();

    // The bus's counters.
    const bus = screen.getByRole('region', { name: 'Event bus' });
    expect(within(bus).getByText('Events published').nextSibling).toHaveTextContent('1,204');
    expect(within(bus).getByText('Dropped before any target').nextSibling).toHaveTextContent('3');

    await user.click(within(row('ops')).getByRole('button', { name: 'Send test to ops' }));
    expect(await screen.findByText(TEXT.queued)).toBeInTheDocument();
    expect(TEXT.queued).toBe('Test queued');
    const post = calls.find((c) => c.init.method === 'POST');
    expect(new URL(post?.url ?? '').pathname).toBe('/api/v1/webhooks/ops/test');
    expect(headerOf(post?.init ?? {}, 'X-Requested-By')).toBe('open-streamer-console');
    // The state is read again, so the test's delivery shows.
    await waitFor(() => expect(calls.filter((c) => new URL(c.url).pathname === '/api/v1/webhooks')).toHaveLength(2));
  });

  it('Admin › Webhooks: bus stat cards, a flush card table with state badges, and Edit in Config', async () => {
    await signInAs('editor');
    serve();
    renderUi(<Webhooks />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'Webhooks' });
    expect(h1.closest('.page-header')?.querySelector('.page-pretitle')).toHaveTextContent('Admin');
    const table = await screen.findByRole('table', { name: 'Webhook targets' });
    // A flush card: the table runs to the card's edges, under the card's header.
    expect(table).toHaveClass('card-table');
    const card = screen.getByRole('region', { name: 'Targets' });
    expect(card).toHaveClass('card');
    expect(card.querySelector('.card-body')).toBeNull();
    expect(within(card).getByText('3 targets')).toBeInTheDocument();
    // Each state is a badge: shape, colour and word, never colour alone.
    const states = [
      ['ops', 'tally', 'ring-cross', 'Failing'],
      ['archive', 'program', 'filled-circle', 'Delivering'],
      ['old', 'muted', 'dash', 'Disabled'],
    ] as const;
    for (const [name, tone, shape, word] of states) {
      const lamp = row(name).querySelector('.lamp.badge');
      expect(lamp).toHaveAttribute('data-tone', tone);
      expect(lamp?.querySelector('svg')).toHaveAttribute('data-shape', shape);
      expect(lamp?.querySelector('.lamp-word')).toHaveTextContent(word);
    }
    // A date never breaks at its hyphens: each is a nowrap <time> with its machine value.
    const delivered = row('ops').querySelector('.wh-state time');
    expect(delivered).toHaveClass('nowrap');
    expect(delivered).toHaveAttribute('dateTime', '2026-12-07T08:00:00Z');
    const failed = row('ops').querySelector('.wh-error time');
    expect(failed).toHaveClass('nowrap');
    expect(failed).toHaveAttribute('dateTime', '2026-12-07T09:00:00Z');
    // The bus's counters are small stat cards.
    const bus = screen.getByRole('region', { name: 'Event bus' });
    expect(within(bus).getByText('Events published').closest('.card')).not.toBeNull();
    // Targets are edited in the config: the header's action opens it at the webhooks section.
    const edit = screen.getByRole('link', { name: 'Edit in Config' });
    expect(edit.getAttribute('href')).toMatch(/\/config\?section=webhooks$/);
    expect(edit.closest('.page-header')).not.toBeNull();
  });

  it('a viewer sees no Send test', async () => {
    await signInAs('viewer');
    serve();
    renderUi(<Webhooks />);
    expect(await screen.findByRole('rowheader', { name: 'ops' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send test/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Edit in Config' })).toBeNull();
  });

  it('a full queue or a gone target says so', async () => {
    await signInAs('editor');
    let answer = () => json(503, { error: { code: 'unavailable', message: "the target's queue is full; try again" } });
    serve(() => answer());
    const user = userEvent.setup();
    renderUi(<Webhooks />);
    await user.click(await screen.findByRole('button', { name: 'Send test to ops' }));
    expect(await screen.findByText(TEXT.full)).toBeInTheDocument();
    answer = () => json(404, { error: { code: 'not_found', message: 'no target' } });
    await user.click(screen.getByRole('button', { name: 'Send test to archive' }));
    expect(await screen.findByText(TEXT.gone)).toBeInTheDocument();
    // The other 503s (stopping, logins waiting) are not a full queue.
    for (const message of ['the server is stopping', 'too many logins are waiting']) {
      answer = () => json(503, { error: { code: 'unavailable', message } });
      await user.click(screen.getByRole('button', { name: 'Send test to ops' }));
      expect(await screen.findByText(TEXT.busy)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: `Dismiss: ${TEXT.busy}` }));
    }
    expect(screen.getAllByText(TEXT.full)).toHaveLength(1);
  });

  it('a queued test reads the state again a few seconds later, to show its delivery', async () => {
    await signInAs('editor');
    const { calls } = serve();
    renderUi(<Webhooks />);
    const button = await screen.findByRole('button', { name: 'Send test to ops' });
    const reads = () => calls.filter((c) => new URL(c.url).pathname === '/api/v1/webhooks').length;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // fireEvent: userEvent waits on timers this test now drives.
    act(() => fireEvent.click(button));
    await act(() => settle(60));
    expect(screen.getByText(TEXT.queued)).toBeInTheDocument();
    // Once at once (queued), then once more after TEST_REREAD_MS (delivered or failed).
    const afterQueued = reads();
    expect(afterQueued).toBe(2);
    await act(() => vi.advanceTimersByTimeAsync(TEST_REREAD_MS - 1));
    await act(() => settle(60));
    expect(reads()).toBe(afterQueued);
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(() => settle(60));
    expect(reads()).toBe(afterQueued + 1);
  });

  it('no targets: where to add them', async () => {
    await signInAs('editor');
    mockFetch(() => json(200, { events: { published: 0, dropped: 0 }, targets: [] }));
    renderUi(<Webhooks />);
    expect(await screen.findByText('No webhook targets.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Config' }).getAttribute('href')).toMatch(
      /\/config\?section=webhooks$/,
    );
    // The empty state carries the one way there: no second link in the header.
    expect(screen.queryByRole('link', { name: 'Edit in Config' })).toBeNull();
  });

  it('state of a target', () => {
    const t = STATUS.targets[2] as Parameters<typeof stateOf>[0];
    expect(stateOf({ ...t, disabled: false })).toBe('idle');
    expect(
      stateOf({
        ...t,
        disabled: false,
        last_delivered_at: '2026-12-07T09:00:00Z',
        last_error_at: '2026-12-07T08:00:00Z',
      }),
    ).toBe('ok');
  });
});
