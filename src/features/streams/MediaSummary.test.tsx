import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renditionStat, statsStatus, trackStat } from '../../test/v201';
import { MediaSummary } from './MediaSummary';

const column = (name: string) => {
  const h = screen.getByRole('heading', { name, level: 3 });
  const s = h.closest('section');
  if (s === null) throw new Error(`no section for ${name}`);
  return s;
};

const lines = (s: HTMLElement) =>
  within(s)
    .getAllByRole('listitem')
    .map((li) => li.textContent);

describe('MediaSummary', () => {
  it('two columns, Input media and Output media', () => {
    render(<MediaSummary measuring={false} status={statsStatus('cam1', { renditions: [renditionStat('720p')] })} />);
    expect(lines(column('Input media'))).toEqual([
      'H.264 · 1920×1080 · 29.97 fps · 4.5 Mbit/s',
      'AAC · 48 kHz · 2 ch · 128 kbit/s',
    ]);
    expect(lines(column('Output media'))).toEqual(['720p · H.264 · 1280×720 · 29.97 fps · 2.4 of 2.5 Mbit/s · 1.00×']);
    for (const li of screen.getAllByRole('listitem'))
      expect(li.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('without a ladder the output is the source', () => {
    render(<MediaSummary measuring={false} status={statsStatus('cam1')} />);
    expect(column('Output media')).toHaveTextContent('The source, as it comes.');
    render(<MediaSummary measuring={false} status={statsStatus('cam2', { renditions: [] })} />);
    expect(screen.getAllByText('The source, as it comes.')).toHaveLength(2);
  });

  it('the quality badge names the tallest source video', () => {
    const { unmount } = render(
      <MediaSummary
        measuring={false}
        status={statsStatus('cam1', {
          tracks: [trackStat({ width: 1280, height: 720 }), trackStat({ track: 2 }), trackStat({ kind: 'audio' })],
        })}
      />,
    );
    const badge = within(column('Input media')).getByText('FHD');
    expect(badge).toHaveClass('badge', 'os-chip');
    expect(badge).toHaveAttribute('title', '1920×1080');
    unmount();
    render(<MediaSummary measuring={false} status={statsStatus('cam1', { tracks: [trackStat({ kind: 'audio' })] })} />);
    expect(column('Input media').querySelector('.badge')).toBeNull();
  });

  it('in and out', () => {
    const ladder = [renditionStat('720p'), renditionStat('480p', { bitrate_kbps: 1000 })];
    const { unmount } = render(<MediaSummary measuring={false} status={statsStatus('cam1', { renditions: ladder })} />);
    expect(screen.getByText('4.5 Mbit/s in → 3.4 Mbit/s out')).toBeInTheDocument();
    unmount();
    render(<MediaSummary measuring={false} status={statsStatus('cam1', { renditions: [renditionStat('720p')] })} />);
    expect(screen.getByText('4.5 Mbit/s in → 2.4 Mbit/s out')).toBeInTheDocument();
  });

  it('no in-and-out line without a ladder', () => {
    render(<MediaSummary measuring={false} status={statsStatus('cam1')} />);
    expect(screen.queryByText(/ in → /)).toBeNull();
  });

  it('no tracks yet', () => {
    render(<MediaSummary measuring={false} status={statsStatus('cam1', { tracks: [] })} />);
    expect(column('Input media')).toHaveTextContent('No tracks yet');
    expect(within(column('Input media')).queryByRole('listitem')).toBeNull();
  });
});
