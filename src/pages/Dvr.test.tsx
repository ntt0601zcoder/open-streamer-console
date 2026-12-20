import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DvrInfo } from '../api/queries';
import { signOut } from '../api/session';
import { json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { Dvr } from './Dvr';

const NOW = Date.UTC(2026, 11, 7, 12, 0, 30);
const iso = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 7, h, m)).toISOString();

const INFO: DvrInfo = {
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
  dropped: { queue: 2, write: 0, empty: 0 },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubGlobal('MediaSource', vi.fn());
});

/** Signs in as a viewer (which answers /me), then serves the DVR and the resolved stream. */
async function serve() {
  await signInAs('viewer');
  mockFetch((url) => {
    const path = new URL(url).pathname;
    if (path === '/api/v1/streams/cam1/dvr') return json(200, INFO);
    if (path === '/api/v1/streams/cam1/resolved') return json(200, { name: 'cam1', outputs: { hls: true } });
    return json(404, { error: { code: 'not_found', message: 'no' } });
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  signOut('user');
});

describe('Dvr page', () => {
  it('a Library page header with "{name} DVR" and Back to the stream', async () => {
    await serve();
    renderUi(<Dvr name="cam1" />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'cam1 DVR' });
    const header = h1.closest('.page-header') as HTMLElement;
    expect(header.querySelector('.page-pretitle')).toHaveTextContent('Library');
    // .page-title is a flex box: one wrapping span keeps the space before "DVR".
    expect(h1.children).toHaveLength(1);
    expect(h1.firstElementChild).toHaveTextContent('cam1 DVR');
    expect(within(header).getByRole('link', { name: 'Back to the stream' })).toHaveAttribute('href', '/streams/cam1');
  });

  it('the facts are a row of small stat cards; the timeline, the stage and the ranges each sit in a card', async () => {
    await serve();
    renderUi(<Dvr name="cam1" />);
    const ranges = await screen.findByRole('table', { name: 'Recorded ranges, newest first' });
    const facts = screen.getByRole('region', { name: 'Recording facts' });
    expect(facts.querySelector('.row.row-cards')).not.toBeNull();
    const cards = [...facts.querySelectorAll('.card.card-sm')];
    expect(cards.map((c) => c.querySelector('.subheader')?.textContent)).toEqual([
      'Recording',
      'On disk',
      'Kept for',
      'Segments',
      'Dropped segments',
    ]);
    expect(within(facts).getByText('Recording', { selector: '.lamp-word' })).toBeInTheDocument();
    expect(within(facts).getByText('2 behind')).toBeInTheDocument();
    const timeline = screen.getByRole('region', { name: 'Timeline' });
    expect(timeline).toHaveClass('card');
    expect(within(timeline).getByTestId('dvr-track')).toBeInTheDocument();
    expect(within(timeline).getByRole('group', { name: 'Time span' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Play a span' })).toHaveClass('card');
    expect(ranges.closest('.card')).not.toBeNull();
    expect(ranges.closest('.card-body')).toBeNull();
  });
});
