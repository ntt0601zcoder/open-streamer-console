import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DvrInfo } from '../../api/queries';
import { formatDateTime } from '../../ui/format';
import { DvrBar } from './DvrBar';

const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);
const MIN = 60_000;
const at = (m: number) => new Date(T0 + m * MIN).toISOString();
const WIN = { from: T0, to: T0 + 120 * MIN };
const SEC = { from: WIN.from / 1000, to: WIN.to / 1000 };

function info(over: Partial<DvrInfo> = {}): DvrInfo {
  return {
    enabled: true,
    attached: true,
    recording: false,
    size_bytes: 0,
    retention_hours: 24,
    max_size_mb: 0,
    oldest: at(0),
    newest: at(120),
    ranges: [
      { from: at(0), to: at(60) },
      { from: at(70), to: at(120) },
    ],
    gaps: [{ start: at(60), end: at(70) }],
    truncated: false,
    segments: 100,
    dropped: { queue: 0, write: 0, empty: 0 },
    ...over,
  };
}

function bar(playhead = T0 + 60 * MIN, onSeek = vi.fn()) {
  const r = render(<DvrBar info={info()} window={WIN} playhead={playhead} onSeek={onSeek} />);
  return { ...r, onSeek, slider: screen.getByRole('slider', { name: 'Recording position' }) };
}

const readout = () => document.querySelector('output.dvr-time')?.textContent;
const fmt = (ms: number) => formatDateTime(new Date(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 1000,
    bottom: 20,
    width: 1000,
    height: 20,
    toJSON: () => ({}),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('DvrBar', () => {
  it('a slider named Recording position with min, max, now and a wall-clock valuetext', () => {
    const { slider } = bar(T0 + 30 * MIN);
    expect(slider).toHaveAttribute('tabindex', '0');
    expect(slider).toHaveAttribute('aria-valuemin', String(SEC.from));
    expect(slider).toHaveAttribute('aria-valuemax', String(SEC.to));
    expect(slider).toHaveAttribute('aria-valuenow', String(SEC.from + 30 * 60));
    expect(slider).toHaveAttribute('aria-valuetext', fmt(T0 + 30 * MIN));
    expect(readout()).toBe(fmt(T0 + 30 * MIN));
    expect(document.querySelector('div.dvr-bar')?.contains(slider)).toBe(true);
  });

  it('ranges and gaps are drawn', () => {
    const { slider } = bar();
    const ranges = slider.querySelectorAll('[data-kind="range"]');
    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toHaveClass('dvr-range');
    const gaps = slider.querySelectorAll('[data-kind="gap"]');
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toHaveClass('dvr-gap');
    expect((gaps[0] as HTMLElement).style.left).toBe('50%');
    expect(slider.querySelectorAll('[data-kind="playhead"]')).toHaveLength(1);
    expect(slider.querySelectorAll('.dvr-bar-tick').length).toBeGreaterThan(1);
  });

  it('a click seeks once to the time under the pointer', () => {
    const { slider, onSeek } = bar();
    fireEvent.pointerDown(slider, { clientX: 500, button: 0, pointerId: 1 });
    expect(onSeek).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider, { clientX: 500, button: 0, pointerId: 1 });
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(WIN.from + (WIN.to - WIN.from) / 2);
  });

  it('a drag previews under the pointer and seeks once where it ends', () => {
    const { slider, onSeek } = bar();
    fireEvent.pointerDown(slider, { clientX: 100, button: 0, pointerId: 1 });
    fireEvent.pointerMove(slider, { clientX: 250, pointerId: 1 });
    expect(readout()).toBe(fmt(WIN.from + (WIN.to - WIN.from) / 4));
    expect(slider).toHaveAttribute('aria-valuenow', String(SEC.from + 30 * 60));
    fireEvent.pointerUp(slider, { clientX: 250, pointerId: 1 });
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(WIN.from + (WIN.to - WIN.from) / 4);
  });

  it('hovering shows the time under the pointer, and never seeks', () => {
    const p = T0 + 30 * MIN;
    const { slider, onSeek } = bar(p);
    const hover = () => slider.querySelector('.dvr-hover');
    expect(hover()).toBeNull();
    fireEvent.pointerMove(slider, { clientX: 750, buttons: 0, pointerId: 1, pointerType: 'mouse' });
    expect(hover()).toHaveTextContent(fmt(WIN.from + (WIN.to - WIN.from) * 0.75));
    expect(hover()).toHaveAttribute('aria-hidden', 'true');
    // The slider's value and the readout stay on the playhead: hovering is not a preview.
    expect(slider).toHaveAttribute('aria-valuetext', fmt(p));
    expect(slider).toHaveAttribute('aria-valuenow', String(p / 1000));
    expect(readout()).toBe(fmt(p));
    fireEvent.pointerMove(slider, { clientX: 100, buttons: 0, pointerId: 1, pointerType: 'mouse' });
    expect(hover()).toHaveTextContent(fmt(WIN.from + (WIN.to - WIN.from) * 0.1));
    fireEvent.pointerLeave(slider, { pointerId: 1, pointerType: 'mouse' });
    expect(hover()).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('a touch shows no hover readout: it only moves while pressed', () => {
    const { slider, onSeek } = bar();
    const hover = () => slider.querySelector('.dvr-hover');
    fireEvent.pointerMove(slider, { clientX: 300, buttons: 0, pointerId: 1, pointerType: 'touch' });
    expect(hover()).toBeNull();
    // A pen hovers as a mouse does.
    fireEvent.pointerMove(slider, { clientX: 300, buttons: 0, pointerId: 2, pointerType: 'pen' });
    expect(hover()).not.toBeNull();
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('a press hides the hover readout: the drag preview takes over', () => {
    const { slider, onSeek } = bar();
    const hover = () => slider.querySelector('.dvr-hover');
    fireEvent.pointerMove(slider, { clientX: 300, buttons: 0, pointerId: 1, pointerType: 'mouse' });
    expect(hover()).not.toBeNull();
    fireEvent.pointerDown(slider, { clientX: 300, button: 0, pointerId: 1 });
    expect(hover()).toBeNull();
    fireEvent.pointerMove(slider, { clientX: 400, buttons: 1, pointerId: 1 });
    expect(hover()).toBeNull();
    expect(readout()).toBe(fmt(WIN.from + (WIN.to - WIN.from) * 0.4));
    fireEvent.pointerUp(slider, { clientX: 400, pointerId: 1 });
    expect(onSeek).toHaveBeenCalledTimes(1);
  });

  it('arrow keys move the readout at once and seek once after 500 ms', () => {
    const p = T0 + 60 * MIN;
    const { slider, onSeek } = bar(p);
    for (let i = 0; i < 3; i++) fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(readout()).toBe(fmt(p + 30_000));
    expect(slider).toHaveAttribute('aria-valuenow', String(p / 1000 + 30));
    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(onSeek).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(p + 30_000);
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onSeek).toHaveBeenLastCalledWith(p - 10_000);
  });

  it("PageUp/PageDown move 60 s; Home and End jump to the window's ends", () => {
    const p = T0 + 60 * MIN;
    const { slider, onSeek, rerender } = bar(p);
    fireEvent.keyDown(slider, { key: 'PageUp' });
    expect(readout()).toBe(fmt(p + 60_000));
    fireEvent.keyDown(slider, { key: 'PageDown' });
    fireEvent.keyDown(slider, { key: 'PageDown' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onSeek).toHaveBeenLastCalledWith(p - 60_000);
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(readout()).toBe(fmt(WIN.from));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onSeek).toHaveBeenLastCalledWith(WIN.from);
    fireEvent.keyDown(slider, { key: 'End' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onSeek).toHaveBeenLastCalledWith(WIN.to);
    // A key past an end stays at the end.
    rerender(<DvrBar info={info()} window={WIN} playhead={WIN.to} onSeek={onSeek} />);
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onSeek).toHaveBeenLastCalledWith(WIN.to);
    expect(onSeek).toHaveBeenCalledTimes(4);
  });

  it('aria-valuenow is always set and inside the window', () => {
    const { slider, rerender } = bar(WIN.from - 3600_000);
    expect(slider).toHaveAttribute('aria-valuenow', String(SEC.from));
    expect(slider).toHaveAttribute('aria-valuetext', fmt(WIN.from));
    rerender(<DvrBar info={info()} window={WIN} playhead={WIN.to + 3600_000} onSeek={() => {}} />);
    expect(slider).toHaveAttribute('aria-valuenow', String(SEC.to));
    expect(slider).toHaveAttribute('aria-valuetext', fmt(WIN.to));
  });
});
