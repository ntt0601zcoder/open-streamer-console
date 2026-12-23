import { type JSX, type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { DvrInfo } from '../../api/queries';
import { formatDateTime } from '../../ui/format';
import { scale } from '../dvr/scale';
import '../dvr/dvr.css';
import './play.css';

/** How long after the last key a key seek is made. */
const KEY_SEEK_MS = 500;
const STEP_MS = 10_000;
const PAGE_MS = 60_000;
const DEFAULT_WIDTH = 640;

/** The track's width in pixels, for the tick density; a fixed width where nothing measures (tests). */
function useWidth(el: HTMLElement | null): number {
  const [w, setW] = useState(DEFAULT_WIDTH);
  useEffect(() => {
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const cw = entries[0]?.contentRect.width;
      if (cw !== undefined && cw > 0) setW(cw);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return w;
}

/** Which way the hover readout leans at x % along the track, so it never leaves the stage. */
function edgeOf(x: number): 'start' | 'end' | undefined {
  if (x < 12) return 'start';
  if (x > 88) return 'end';
  return undefined;
}

/**
 * The DVR tab's seek bar (issue open-streamer#61): the recorded ranges in
 * the window, the gaps between them hatched, the playhead, and round local
 * times. The track itself is the slider, so the pointer and the keys act
 * on one element. A press or a drag previews; letting go seeks once. Arrow
 * keys move 10 s, Page keys 60 s, Home and End to the window's ends; the
 * preview moves at once and the seek follows 500 ms after the last key.
 * The readout shows the preview, else the playhead, as wall-clock time.
 * A mouse hovering over the track shows the time under it in a small
 * tooltip (hidden from assistive tech: the slider's value is unchanged);
 * hovering never seeks.
 */
export function DvrBar(p: {
  info: DvrInfo;
  window: { from: number; to: number };
  playhead: number;
  onSeek(t: number): void;
}): JSX.Element {
  const { info, window: w, playhead } = p;
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const width = useWidth(el);
  const [preview, setPreview] = useState<number | null>(null);
  // The time under a hovering pointer (no button pressed): shown, never sought.
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onSeek = useRef(p.onSeek);
  onSeek.current = p.onSeek;

  useEffect(() => () => clearTimeout(keyTimer.current), []);

  const sc = useMemo(() => scale(new Date(w.from), new Date(w.to), width), [w.from, w.to, width]);
  const clamp = (t: number) => Math.max(w.from, Math.min(w.to, t));
  const pct = (t: number) => ((clamp(t) - w.from) / Math.max(1, w.to - w.from)) * 100;
  const span = (a: number, b: number) => ({ left: `${pct(a)}%`, width: `${Math.max(0, pct(b) - pct(a))}%` });
  const inView = (a: number, b: number) => b > w.from && a < w.to;

  const shown = clamp(preview ?? playhead);
  const min = Math.floor(w.from / 1000);
  const max = Math.max(min, Math.floor(w.to / 1000));
  const now = Math.max(min, Math.min(max, Math.floor(shown / 1000)));

  const timeAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = r.width > 0 ? Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) : 0;
    return w.from + f * (w.to - w.from);
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    clearTimeout(keyTimer.current);
    drag.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setHover(null);
    setPreview(timeAt(e));
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current === null) {
      // A touch only moves while pressed; a mouse or pen may hover.
      if (e.buttons === 0 && e.pointerType !== 'touch') setHover(timeAt(e));
      return;
    }
    if (drag.current !== e.pointerId) return;
    setPreview(timeAt(e));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current !== e.pointerId) return;
    drag.current = null;
    setPreview(null);
    onSeek.current(timeAt(e));
  };
  const cancel = () => {
    drag.current = null;
    setPreview(null);
  };

  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = preview ?? clamp(playhead);
    let to: number;
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        to = from - STEP_MS;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        to = from + STEP_MS;
        break;
      case 'PageDown':
        to = from - PAGE_MS;
        break;
      case 'PageUp':
        to = from + PAGE_MS;
        break;
      case 'Home':
        to = w.from;
        break;
      case 'End':
        to = w.to;
        break;
      default:
        return;
    }
    e.preventDefault();
    const t = clamp(to);
    setPreview(t);
    clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(() => {
      keyTimer.current = undefined;
      setPreview(null);
      onSeek.current(t);
    }, KEY_SEEK_MS);
  };

  return (
    <div className="dvr-bar">
      <div
        ref={setEl}
        className="dvr-bar-track"
        role="slider"
        tabIndex={0}
        aria-label="Recording position"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={now}
        aria-valuetext={formatDateTime(new Date(shown))}
        data-previewing={preview !== null ? 'true' : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onPointerLeave={() => setHover(null)}
        onKeyDown={key}
      >
        <span className="dvr-bar-rail" aria-hidden="true">
          {info.gaps.map(
            (g) =>
              inView(Date.parse(g.start), Date.parse(g.end)) && (
                <span
                  key={`g${g.start}`}
                  className="dvr-gap"
                  data-kind="gap"
                  style={span(Date.parse(g.start), Date.parse(g.end))}
                />
              ),
          )}
          {info.ranges.map(
            (r) =>
              inView(Date.parse(r.from), Date.parse(r.to)) && (
                <span
                  key={`r${r.from}`}
                  className="dvr-range"
                  data-kind="range"
                  style={span(Date.parse(r.from), Date.parse(r.to))}
                />
              ),
          )}
        </span>
        <span className="dvr-bar-playhead" data-kind="playhead" aria-hidden="true" style={{ left: `${pct(shown)}%` }} />
        {hover !== null && (
          <div
            className="dvr-hover"
            aria-hidden="true"
            data-edge={edgeOf(pct(hover))}
            style={{ left: `${pct(hover)}%` }}
          >
            {formatDateTime(new Date(hover))}
          </div>
        )}
        <span className="dvr-bar-ticks" aria-hidden="true">
          {/* A label cut by the track's edge reads as noise: the ends keep none. */}
          {sc.ticks
            .filter((t) => pct(t.at.getTime()) > 4 && pct(t.at.getTime()) < 96)
            .map((t) => (
              <span key={t.at.getTime()} className="dvr-bar-tick" style={{ left: `${pct(t.at.getTime())}%` }}>
                {t.label}
              </span>
            ))}
        </span>
      </div>
      <output className="dvr-time">{formatDateTime(new Date(preview ?? playhead))}</output>
    </div>
  );
}
