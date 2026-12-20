import { act, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POLL_MS } from '../api/queries';
import { signOut } from '../api/session';
import { DVR_FAMILY, DVR_RECORDING_FAMILY } from '../features/dvr/dvrStreams';
import { json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { status, streamList } from '../test/streams';
import { DvrIndex } from './DvrIndex';

afterEach(() => {
  vi.useRealTimers();
  signOut('user');
});

const text = (body: string) =>
  new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' } });

const METRICS = [
  `# HELP ${DVR_FAMILY} Bytes on disk.`,
  `# TYPE ${DVR_FAMILY} gauge`,
  `${DVR_FAMILY}{stream="cam1"} 2048`,
  `${DVR_FAMILY}{stream="lobby"} 4096`,
  `# HELP ${DVR_RECORDING_FAMILY} Recording now.`,
  `# TYPE ${DVR_RECORDING_FAMILY} gauge`,
  `${DVR_RECORDING_FAMILY}{stream="cam1"} 1`,
  `${DVR_RECORDING_FAMILY}{stream="lobby"} 0`,
  '',
].join('\n');

function serve({ list = streamList([]), metrics = METRICS as string | null } = {}) {
  return mockFetch((url) => {
    const path = new URL(url).pathname;
    if (path === '/api/v1/streams') return json(200, list);
    if (path === '/api/v1/status')
      return json(200, { streams: [status('cam1'), status('lobby', { state: 'no_input', template: 'studio' })] });
    if (path === '/metrics')
      return metrics === null ? json(500, { error: { code: 'internal', message: 'metrics failed' } }) : text(metrics);
    return json(404, { error: { code: 'not_found', message: 'no' } });
  });
}

const LIST = streamList([
  { name: 'cam1', dvr: { retention_hours: 24 } },
  { name: 'lobby', template: 'studio' },
  { name: 'quiet', template: 'studio' },
]);

describe('DvrIndex', () => {
  it('lists the streams that record with a link to each DVR page', async () => {
    await signInAs('viewer');
    serve({ list: LIST });
    renderUi(<DvrIndex />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'DVR' });
    expect(h1.closest('.page-header')?.querySelector('.page-pretitle')).toHaveTextContent('Library');
    const table = await screen.findByRole('table', { name: 'Streams that record' });
    expect(table.closest('.card')).not.toBeNull();
    expect(table.closest('.card-body')).toBeNull();
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Name', 'State', 'DVR', 'Recording']);
    await within(table).findByRole('link', { name: 'lobby' });
    const [cam1, lobby, ...rest] = within(table).getAllByRole('row').slice(1) as HTMLElement[];
    expect(rest).toHaveLength(0);
    const link = within(cam1 as HTMLElement).getByRole('link', { name: 'cam1' });
    expect(link).toHaveAttribute('href', '/dvr/cam1');
    expect(link).toHaveClass('mono');
    expect(within(cam1 as HTMLElement).getByText('running')).toBeInTheDocument();
    expect(cam1).toHaveTextContent('Own setting');
    expect(cam1).toHaveTextContent('Recording');
    expect(within(lobby as HTMLElement).getByRole('link', { name: 'lobby' })).toHaveAttribute('href', '/dvr/lobby');
    expect(within(lobby as HTMLElement).getByText('no input')).toBeInTheDocument();
    expect(lobby).toHaveTextContent('From template studio');
    expect(lobby).toHaveTextContent('Idle');
    expect(
      screen.getByText('Streams that inherit DVR from a template show here while their recording is open.'),
    ).toHaveClass('text-secondary');
  });

  it('reads /metrics once', async () => {
    await signInAs('viewer');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const { calls } = serve({ list: LIST });
    renderUi(<DvrIndex />);
    const reads = (p: string) => calls.filter((c) => new URL(c.url).pathname === p).length;
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(reads('/metrics')).toBe(1);
    // The streams and their states stay live; the recordings are read once.
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 4));
    expect(reads('/api/v1/status')).toBeGreaterThan(1);
    expect(reads('/metrics')).toBe(1);
  });

  it('with /metrics unreadable, only own rows and the note says why', async () => {
    await signInAs('viewer');
    serve({ list: LIST, metrics: null });
    renderUi(<DvrIndex />);
    const table = await screen.findByRole('table', { name: 'Streams that record' });
    await screen.findByText(
      "Only streams with their own DVR setting are listed: the server's metrics couldn't be read.",
    );
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(1);
    expect(within(table).queryByRole('link', { name: 'lobby' })).toBeNull();
  });

  it('with none, the empty state', async () => {
    await signInAs('viewer');
    serve({ list: streamList([{ name: 'plain' }]), metrics: '' });
    renderUi(<DvrIndex />);
    expect(await screen.findByRole('heading', { name: 'No stream records.' })).toBeInTheDocument();
    expect(screen.getByText('Set dvr.retention_hours on a stream or its template.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('while the first reads run, placeholder rows stand in, busy', async () => {
    await signInAs('viewer');
    mockFetch(() => new Promise<Response>(() => {}));
    renderUi(<DvrIndex />);
    expect(await screen.findByText('Reading the streams…')).toBeInTheDocument();
    expect(document.querySelectorAll('tr.table-ghost')).toHaveLength(5);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});
