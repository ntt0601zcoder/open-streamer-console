import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../api/session';
import { headerOf, json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { stateOf, TEXT, Webhooks } from './Webhooks';

afterEach(() => signOut('user'));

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

  it('a viewer sees no Send test', async () => {
    await signInAs('viewer');
    serve();
    renderUi(<Webhooks />);
    expect(await screen.findByRole('rowheader', { name: 'ops' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send test/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).toBeNull();
  });

  it('a full queue or a gone target says so', async () => {
    await signInAs('editor');
    let answer = () => json(503, { error: { code: 'unavailable', message: 'queue full' } });
    serve(() => answer());
    const user = userEvent.setup();
    renderUi(<Webhooks />);
    await user.click(await screen.findByRole('button', { name: 'Send test to ops' }));
    expect(await screen.findByText(TEXT.full)).toBeInTheDocument();
    answer = () => json(404, { error: { code: 'not_found', message: 'no target' } });
    await user.click(screen.getByRole('button', { name: 'Send test to archive' }));
    expect(await screen.findByText(TEXT.gone)).toBeInTheDocument();
  });

  it('no targets: where to add them', async () => {
    await signInAs('editor');
    mockFetch(() => json(200, { events: { published: 0, dropped: 0 }, targets: [] }));
    renderUi(<Webhooks />);
    expect(await screen.findByText('No webhook targets.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Config' })).toHaveAttribute('href', '/config');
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
