import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { status } from '../../test/streams';
import { inputStat, renditionStat, statsStatus, trackStat } from '../../test/v201';
import { IngestRate, LadderChip, QualityChip } from './StatChips';

describe('IngestRate', () => {
  it('shows the active input rate', () => {
    const { container } = render(<IngestRate status={statsStatus('cam1')} measuring={false} />);
    const rate = container.querySelector('span.input-rate');
    expect(rate).toHaveTextContent(/^Ingest 4\.5 Mbit\/s$/);
    // The word is for a screen reader: a grid card has no column to say what the rate is.
    expect(screen.getByText('Ingest')).toHaveClass('visually-hidden');
    expect(rate).not.toHaveClass('input-rate--none');
  });

  it('says Measuring… while the row is measuring and nothing has arrived', () => {
    const st = statsStatus('cam1', { input_stats: [inputStat(0, { state: 'active', bitrate_kbps: 0 })] });
    const { container } = render(<IngestRate status={st} measuring />);
    expect(container.querySelector('span.input-rate')).toHaveTextContent(/^Measuring…$/);
    expect(container.querySelector('.input-rate--none')).toBeNull();
  });

  it('an amber dash for a running stream at 0 once it is no longer measuring', () => {
    const st = statsStatus('cam1', { input_stats: [inputStat(0, { state: 'active', bitrate_kbps: 0 })] });
    const { container } = render(<IngestRate status={st} measuring={false} />);
    const none = container.querySelector('span.input-rate.input-rate--none');
    expect(none).not.toBeNull();
    expect(none).toHaveAttribute('title', 'No media from the active input');
    expect(none?.querySelector('[aria-hidden="true"]')).toHaveTextContent(/^—$/);
    expect(screen.getByText('No media from the active input')).toHaveClass('visually-hidden');
  });

  it('nothing without stats, without an active input, or for a stream not live', () => {
    const cases = [
      status('cam1'),
      undefined,
      statsStatus('cam1', { active_input: -1 }),
      statsStatus('cam1', { state: 'stopped', input_stats: [inputStat(0, { state: 'active', bitrate_kbps: 0 })] }),
    ];
    for (const st of cases) {
      const { container, unmount } = render(<IngestRate status={st} measuring={false} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
});

describe('QualityChip', () => {
  it('names the tallest source video, its size in the title', () => {
    render(<QualityChip status={statsStatus('cam1')} />);
    const chip = screen.getByText('FHD');
    expect(chip).toHaveClass('badge', 'os-chip');
    expect(chip).toHaveAttribute('title', '1920×1080');
    expect(chip).toHaveTextContent(/^FHD \(1920×1080\)$/);
    expect(screen.getByText('(1920×1080)')).toHaveClass('visually-hidden');
  });

  it('a 720-line source is HD', () => {
    render(<QualityChip status={statsStatus('cam1', { tracks: [trackStat({ width: 1280, height: 720 })] })} />);
    expect(screen.getByText('HD')).toHaveAttribute('title', '1280×720');
  });

  it('nothing with only audio, without stats, or without a status', () => {
    for (const st of [statsStatus('cam1', { tracks: [trackStat({ kind: 'audio' })] }), status('cam1'), undefined]) {
      const { container, unmount } = render(<QualityChip status={st} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
});

describe('LadderChip', () => {
  it('counts the renditions, their labels in the title', () => {
    const st = statsStatus('cam1', {
      renditions: [renditionStat('1080p'), renditionStat('720p'), renditionStat('480p')],
    });
    render(<LadderChip status={st} />);
    const chip = screen.getByText('3 renditions');
    expect(chip).toHaveClass('badge', 'os-chip');
    expect(chip).toHaveAttribute('title', '1080p, 720p, 480p');
    expect(chip).toHaveTextContent(/^3 renditions \(1080p, 720p, 480p\)$/);
  });

  it('one rendition is singular', () => {
    render(<LadderChip status={statsStatus('cam1', { renditions: [renditionStat('720p')] })} />);
    expect(screen.getByText('1 rendition')).toHaveAttribute('title', '720p');
  });

  it('nothing without a ladder, without stats, or without a status', () => {
    for (const st of [statsStatus('cam1'), statsStatus('cam1', { renditions: [] }), status('cam1'), undefined]) {
      const { container, unmount } = render(<LadderChip status={st} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
});
