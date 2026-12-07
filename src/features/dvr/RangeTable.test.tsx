import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RangeTable } from './RangeTable';

const GAPS = [
  { start: '2026-12-07T11:00:00.000Z', end: '2026-12-07T11:10:00.000Z' },
  { start: '2026-12-07T11:58:30.000Z', end: '2026-12-07T12:00:00.000Z' },
];

const RANGES = [
  { from: '2026-12-07T10:00:00.000Z', to: '2026-12-07T11:00:00.000Z' },
  { from: '2026-12-07T11:10:00.000Z', to: '2026-12-07T11:58:30.000Z' },
  { from: '2026-12-07T12:00:00.000Z', to: '2026-12-07T12:00:20.000Z' },
];

describe('RangeTable', () => {
  it('a row per range with Play from start, keyboard reachable', async () => {
    const onPlay = vi.fn();
    const user = userEvent.setup();
    render(<RangeTable ranges={RANGES} gaps={GAPS} canPlay onPlay={onPlay} />);
    const table = screen.getByRole('table', { name: 'Recorded ranges, newest first' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    // Newest first, with the server's hole before each range.
    expect(rows[0]).toHaveTextContent('20 s');
    expect(rows[0]).toHaveTextContent('1 min');
    expect(rows[1]).toHaveTextContent('48 min');
    expect(rows[1]).toHaveTextContent('10 min');
    expect(rows[2]).toHaveTextContent('1 h');
    const buttons = within(table).getAllByRole('button', { name: /Play from start/ });
    expect(buttons).toHaveLength(3);
    expect(buttons[0]).toHaveTextContent('Play from start');

    await user.tab();
    expect(buttons[0]).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onPlay).toHaveBeenLastCalledWith(RANGES[2]);
    await user.tab();
    expect(buttons[1]).toHaveFocus();
    await user.keyboard(' ');
    expect(onPlay).toHaveBeenLastCalledWith(RANGES[1]);
  });

  it('the gap comes from the server: none listed, none shown', () => {
    render(<RangeTable ranges={RANGES} gaps={[]} canPlay onPlay={() => {}} />);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[1]).not.toHaveTextContent('10 min');
  });

  it('no Play while nothing can play, and an empty span says so', () => {
    const { rerender } = render(<RangeTable ranges={RANGES} gaps={GAPS} canPlay={false} onPlay={() => {}} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    rerender(<RangeTable ranges={[]} gaps={[]} canPlay onPlay={() => {}} />);
    expect(screen.getByText('Nothing is recorded in this span.')).toBeInTheDocument();
  });
});
