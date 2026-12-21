import { type PointerEvent, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../api/client';
import {
  type DvrInfo,
  type DvrRange,
  type Stream,
  useDvr,
  useResolved,
  useSession,
  useStatus,
} from '../../api/queries';
import { redactText, redactUrl } from '../../lib/redact';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { formatBytes, formatCount, formatDateTime, formatDuration } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { useAnnounce } from '../../ui/Toasts';
import { useNow } from '../../ui/useNow';
import { detectSupport, type Support } from '../play/choose';
import { type Served, servedCodecs } from '../play/codecs';
import { Player } from '../play/Player';
import { liveBlockedText } from '../play/protocols';
import { dvrUrl, type Endpoints, mediaHost, playUrls } from '../play/urls';
import { type PlaybackPolicy, READING_POLICY, usePlaybackPolicy } from '../play/usePlaybackPolicy';
import { type PlayToken, usePlayToken } from '../play/usePlayToken';
import { NEEDS_TOKEN, PLAY_PREVIEW, PREVIEW_ENDED } from '../play/usePreviewToken';
import { ANCHOR_MS, DVR_LIMIT, MAX_DUR_SEC, type Selection, selectionOf, TEXT } from './limits';
import { type DvrRangeDoc, RangeTable } from './RangeTable';
import { scale } from './scale';
import '../play/play.css';
import './dvr.css';

export { DVR_LIMIT, MAX_DUR_SEC, NEEDS_TOKEN, type Selection, selectionOf, TEXT };

export type Preset = '1h' | '6h' | '24h' | 'all';
const PRESETS: readonly { id: Preset; label: string; sec?: number }[] = [
  { id: '1h', label: '1 h', sec: 3600 },
  { id: '6h', label: '6 h', sec: 6 * 3600 },
  { id: '24h', label: '24 h', sec: 24 * 3600 },
  { id: 'all', label: 'All' },
];

/** The clock of the view: a live read every 5 s within the minute's key (ANCHOR_MS). */
const NOW_MS = 5_000;
const DEFAULT_WIDTH = 960;
/** A press that moves less than this is a click, not a drag. */
const CLICK_PX = 4;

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

/** A local date-time field's value, to the second: "2026-12-07T10:05:00". */
function localValue(sec: number): string {
  return formatDateTime(new Date(sec * 1000)).replace(' ', 'T');
}

/** A datetime-local value as Unix seconds; NaN when unreadable. */
function parseLocal(v: string): number {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?/.exec(v);
  if (m === null) return Number.NaN;
  const [, y, mo, d, h, mi, s] = m;
  return Math.floor(new Date(+(y ?? 0), +(mo ?? 1) - 1, +(d ?? 1), +(h ?? 0), +(mi ?? 0), +(s ?? 0)).getTime() / 1000);
}

type RecState = 'off' | 'idle' | 'stalled' | 'recording';

function recState(info: DvrInfo): RecState {
  if (!info.enabled) return 'off';
  if (!info.attached) return 'idle';
  return info.recording ? 'recording' : 'stalled';
}

/** The recording's lamp (R-CN15): a shape, a colour and a word. */
function RecLamp({ state }: { state: RecState }) {
  const lamp: Record<RecState, { tone: string; word: string; draw: ReactNode }> = {
    recording: { tone: 'program', word: 'Recording', draw: <circle cx="6" cy="6" r="5" fill="currentColor" /> },
    stalled: {
      tone: 'tally',
      word: TEXT.noMedia,
      draw: (
        <>
          <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M4 4l4 4M8 4l-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      ),
    },
    idle: {
      tone: 'off',
      word: "Not recording: the stream isn't running",
      draw: <rect x="1.5" y="1.5" width="9" height="9" rx="1" fill="currentColor" />,
    },
    off: {
      tone: 'muted',
      word: 'DVR is off',
      draw: <rect x="1" y="5" width="10" height="2" rx="1" fill="currentColor" />,
    },
  };
  const l = lamp[state];
  return (
    <span className="lamp dvr-lamp" data-tone={l.tone} data-state={state}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        {l.draw}
      </svg>
      <span className="lamp-word">{l.word}</span>
    </span>
  );
}

/** One small stat card of the facts row: its label over its value. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="col-6 col-md-4 col-xl">
      <div className="card card-sm h-100">
        <div className="card-body">
          <div className="subheader mb-1">{label}</div>
          <div className="dvr-fact">{children}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * What the archive holds and how it is kept, as a row of small stat
 * cards: the recording's lamp, the size on disk (and its cap), how long it
 * is kept, the segments, and any dropped segments.
 */
function Facts({ info }: { info: DvrInfo }) {
  const dropped = info.dropped.queue + info.dropped.write + info.dropped.empty;
  const id = useId();
  return (
    <section className="dvr-facts" aria-labelledby={id}>
      <h2 id={id} className="visually-hidden">
        Recording facts
      </h2>
      <div className="row row-cards">
        <Fact label="Recording">
          <RecLamp state={recState(info)} />
        </Fact>
        <Fact label="On disk">
          {formatBytes(info.size_bytes)}
          {info.max_size_mb > 0 && (
            <span className="dvr-fact-sub"> of {formatBytes(info.max_size_mb * 1024 * 1024)}</span>
          )}
        </Fact>
        <Fact label="Kept for">{info.retention_hours > 0 ? `${formatCount(info.retention_hours)} h` : '—'}</Fact>
        <Fact label="Segments">{formatCount(info.segments)}</Fact>
        {dropped > 0 && (
          <Fact label="Dropped segments">
            {[
              info.dropped.queue > 0 && `${formatCount(info.dropped.queue)} behind`,
              info.dropped.write > 0 && `${formatCount(info.dropped.write)} write failed`,
              info.dropped.empty > 0 && `${formatCount(info.dropped.empty)} empty`,
            ]
              .filter(Boolean)
              .join(', ')}
          </Fact>
        )}
      </div>
    </section>
  );
}

interface Axis {
  from: number;
  to: number;
}

/**
 * The track: recorded ranges as solid bars, the holes between them
 * hatched, and, while the stream is attached and no media arrives, a
 * hollow tail from the newest media to now. A drag selects a span; a
 * click on a bar selects from there to the bar's end. It is pointer-only
 * and hidden from assistive tech: the range table and the selection
 * fields below do the same by keyboard (R-CN16).
 */
function Track({
  info,
  axis,
  now,
  selection,
  onSelect,
}: {
  info: DvrInfo;
  axis: Axis;
  now: number;
  selection: Selection | null;
  onSelect(s: Selection): void;
}) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const width = useWidth(el);
  const sc = useMemo(() => scale(new Date(axis.from), new Date(axis.to), width), [axis.from, axis.to, width]);
  const pct = (ms: number) => Math.max(0, Math.min(100, (sc.x(new Date(ms)) / width) * 100));
  const span = (a: number, b: number) => {
    const l = pct(a);
    return { left: `${l}%`, width: `${Math.max(0, pct(b) - l)}%` };
  };
  const inView = (a: number, b: number) => b > axis.from && a < axis.to;
  const drag = useRef<{ x: number; t: number; id: number } | null>(null);
  const [live, setLive] = useState<{ a: number; b: number } | null>(null);

  const timeAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = r.width > 0 ? Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) : 0;
    return { x: e.clientX, t: axis.from + f * (axis.to - axis.from) };
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const p = timeAt(e);
    drag.current = { ...p, id: e.pointerId };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d === null || d.id !== e.pointerId) return;
    const p = timeAt(e);
    if (Math.abs(p.x - d.x) >= CLICK_PX) setLive({ a: d.t, b: p.t });
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d === null || d.id !== e.pointerId) return;
    drag.current = null;
    setLive(null);
    const p = timeAt(e);
    if (Math.abs(p.x - d.x) >= CLICK_PX) {
      onSelect(selectionOf(d.t, p.t));
      return;
    }
    const hit = info.ranges.find((r) => Date.parse(r.from) <= p.t && p.t < Date.parse(r.to));
    if (hit !== undefined) onSelect(selectionOf(p.t, Date.parse(hit.to)));
  };
  const cancel = () => {
    drag.current = null;
    setLive(null);
  };

  const state = recState(info);
  const newest = info.newest === undefined ? axis.from : Math.max(axis.from, Date.parse(info.newest));
  const tailTo = Math.min(now, axis.to);
  const tail = state === 'stalled' && tailTo > newest;
  const sel =
    live !== null
      ? { a: Math.min(live.a, live.b), b: Math.max(live.a, live.b) }
      : selection !== null
        ? { a: selection.from * 1000, b: (selection.from + selection.dur) * 1000 }
        : null;

  return (
    <div className="dvr-track-wrap" aria-hidden="true">
      <div
        ref={setEl}
        className="dvr-track"
        data-testid="dvr-track"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
      >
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
        {tail && <span className="dvr-tail" data-kind="tail" style={span(newest, tailTo)} />}
        {sel !== null && inView(sel.a, sel.b) && (
          <span className="dvr-selection" data-kind="selection" style={span(sel.a, sel.b)} />
        )}
        {now >= axis.from && now <= axis.to && (
          <span className="dvr-now" data-kind="now" style={{ left: `${pct(now)}%` }} />
        )}
      </div>
      <div className="dvr-ticks">
        {sc.ticks.map((t) => (
          <span key={t.at.getTime()} className="dvr-tick" style={{ left: `${pct(t.at.getTime())}%` }}>
            {t.label}
          </span>
        ))}
      </div>
    </div>
  );
}

const READING_STREAM = 'Reading the stream…';

/** Why a selection cannot play in the page, or null when it can. */
function blockedOf(o: {
  info: DvrInfo;
  resolved: Stream | undefined;
  resolvedFailed: boolean;
  /** Whether its playback policy is still being read, and whether it or play_auth needs a token. */
  policyWaiting: boolean;
  needsToken: boolean;
  support: Support;
  editor: boolean;
  host: string;
  endpoints: Endpoints;
  name: string;
  pageHttps: boolean;
  /** Whether its status is still being read for the first time: which codecs it has is not known yet. */
  statusWaiting: boolean;
  /** What the recording carries: the stream's own name's codecs; null when nothing says. */
  presentation: Served | null;
}): string | null {
  if (!o.info.enabled) return TEXT.off;
  if (o.resolved === undefined) return o.resolvedFailed ? TEXT.noResolved : READING_STREAM;
  if (o.resolved.outputs?.hls !== true) return TEXT.noHls;
  if (o.policyWaiting) return READING_POLICY;
  const needsToken = o.needsToken;
  if (needsToken && !o.editor) return NEEDS_TOKEN;
  if (o.statusWaiting) return READING_STREAM;
  const cannot = liveBlockedText({ id: 'hls-fmp4', served: o.presentation, support: o.support, needsToken });
  if (cannot !== null) return cannot;
  const http = playUrls({
    host: o.host,
    endpoints: o.endpoints,
    name: o.name,
    served: ['hls'],
    pageHttps: o.pageHttps,
  });
  const first = http[0];
  if (first === undefined) return TEXT.noHttp;
  return first.blockedReason ?? null;
}

/**
 * One playback of a selection. A protected stream plays on the page's one
 * preview token (usePlayToken, held by Timeline): it is minted only by an
 * editor's Play preview, then reused by every selection of the visit, and
 * Play again mints anew once it has expired. The page shows the URL
 * redacted.
 */
function DvrPreview(p: {
  name: string;
  sel: Selection;
  needsToken: boolean;
  token: PlayToken;
  host: string;
  endpoints: Endpoints;
  pageHttps: boolean;
  onReplay(): void;
  policy: PlaybackPolicy;
}) {
  const t = p.token;
  const [failed, setFailed] = useState(false);
  if (t.state === 'forbidden' || t.state === 'error') {
    return (
      <div className="play-ended">
        <p className="player-error" role="alert">
          <Icon name="warn" />
          <span>{t.error}</span>
        </p>
        {t.state === 'error' && <Button onClick={t.mint}>Try again</Button>}
      </div>
    );
  }
  if (t.state === 'expired') {
    return (
      <div className="play-ended" role="status">
        <p>{PREVIEW_ENDED}</p>
        <Button variant="primary" onClick={t.mint}>
          Play again
        </Button>
      </div>
    );
  }
  if (t.state === 'idle') {
    return (
      <div className="play-ended">
        <Button variant="primary" icon="play" onClick={t.mint}>
          {PLAY_PREVIEW}
        </Button>
        <p className="field-hint">The token lasts 15 minutes, is shown nowhere, and serves every span on this page.</p>
      </div>
    );
  }
  if (t.state === 'minting') {
    return (
      <p className="page-note" role="status">
        Minting a preview token…
      </p>
    );
  }
  const url = dvrUrl({
    host: p.host,
    endpoints: p.endpoints,
    name: p.name,
    from: p.sel.from,
    dur: p.sel.dur,
    pageHttps: p.pageHttps,
    ...(t.token === undefined ? {} : { token: t.token }),
  });
  return (
    <div className="play-preview">
      <Player
        src={{ type: 'hls', url }}
        needsToken={p.needsToken}
        recorded
        label={`Recording of ${p.name} from ${formatDateTime(new Date(p.sel.from * 1000))}`}
        onFailed={() => setFailed(true)}
        onStart={p.policy.onStart}
        onPlaying={() => {
          setFailed(false);
          p.policy.onPlaying();
        }}
        onRefused={p.policy.onRefused}
        refusal={p.policy.refusal}
      />
      <p className="play-now">
        <span>{failed ? 'Stopped:' : 'Playing'}</span> <code className="dvr-url">{redactUrl(url)}</code>
      </p>
      {p.needsToken && <p className="field-hint">The preview's token lasts 15 minutes and is shown nowhere.</p>}
      {failed && <Button onClick={p.onReplay}>Play again</Button>}
    </div>
  );
}

/** The From and Length fields: the keyboard's way to choose any span (R-CN16). */
function SelectionFields({ sel, onChange }: { sel: Selection | null; onChange(s: Selection): void }) {
  const fromId = useId();
  const lenId = useId();
  const [from, setFrom] = useState('');
  const [len, setLen] = useState('');
  // A selection the fields made leaves the fields as typed ("1." stays "1.").
  const own = useRef<Selection | null>(null);
  useEffect(() => {
    if (sel === null || sel === own.current) return;
    setFrom(localValue(sel.from));
    setLen(String(Math.round((sel.dur / 60) * 10) / 10));
  }, [sel]);
  const apply = (f: string, l: string) => {
    const at = parseLocal(f);
    const min = Number(l);
    if (!Number.isFinite(at) || !Number.isFinite(min) || min <= 0) return;
    const s = selectionOf(at * 1000, (at + min * 60) * 1000);
    own.current = s;
    onChange(s);
  };
  return (
    <div className="dvr-fields">
      <div className="field">
        <label className="field-label" htmlFor={fromId}>
          From
        </label>
        <input
          id={fromId}
          type="datetime-local"
          step={1}
          className="input"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            apply(e.target.value, len);
          }}
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={lenId}>
          Length in minutes
        </label>
        <input
          id={lenId}
          type="number"
          inputMode="decimal"
          min={1}
          max={MAX_DUR_SEC / 60}
          step="any"
          className="input dvr-len"
          value={len}
          onChange={(e) => {
            setLen(e.target.value);
            apply(from, e.target.value);
          }}
        />
      </div>
    </div>
  );
}

/**
 * A stream's DVR (R-CN13, M6.2's hand-over): the recording's state, its
 * timeline in a 1 h, 6 h or 24 h view, or all of it, and playback of a
 * chosen span over /dvr/<name>/index.m3u8?from=&dur= (dur at most 6 h).
 * Each read asks for the view's from and to and at most 1000 ranges, and
 * is read again on the feed's recording events (every 5 s while the feed
 * is down) while the tab is visible. Recordings age out by
 * retention: there is no delete.
 */
export function Timeline({ name }: { name: string }) {
  const session = useSession();
  const announce = useAnnounce();
  const now = useNow(NOW_MS);
  const [preset, setPreset] = useState<Preset>('6h');
  const sec = PRESETS.find((p) => p.id === preset)?.sec;
  const anchor = Math.ceil(now / ANCHOR_MS) * ANCHOR_MS;
  const range = useMemo<DvrRange>(
    () =>
      sec === undefined ? { limit: DVR_LIMIT } : { from: anchor / 1000 - sec, to: anchor / 1000, limit: DVR_LIMIT },
    [sec, anchor],
  );
  const dvr = useDvr(name, range, { live: true });
  const resolved = useResolved(name);
  // For the codecs alone, which change only with a rebuild: not a live read.
  const status = useStatus(name);
  const policy = usePlaybackPolicy(resolved.data?.playback_policy ?? '');
  const needsToken = resolved.data?.outputs?.play_auth === true || policy.requiresToken;
  // One token for the visit: every selection and Play again reuse it, and only Play preview mints.
  const token = usePlayToken(name, needsToken);
  const [selection, setSelection] = useState<Selection | null>(null);
  // 0 while stopped; each Play takes the next number, so Play again remounts the player (on the same token).
  const [run, setRun] = useState(0);
  const support = useMemo(detectSupport, []);

  const select = useCallback((s: Selection) => {
    setSelection(s);
    setRun(0);
  }, []);
  const playRange = useCallback((r: DvrRangeDoc) => {
    setSelection(selectionOf(Date.parse(r.from), Date.parse(r.to)));
    setRun((n) => n + 1);
  }, []);

  // A new span or minute is a new key: until its read lands, the last one stays drawn.
  const last = useRef<DvrInfo | undefined>(undefined);
  if (dvr.data !== undefined) last.current = dvr.data;
  const info = dvr.data ?? last.current;
  const axis = useMemo<Axis | null>(() => {
    if (info === undefined) return null;
    if (sec !== undefined) return { from: anchor - sec * 1000, to: anchor };
    const first = info.ranges[0]?.from ?? info.oldest;
    const last = info.newest === undefined ? now : Math.max(now, Date.parse(info.newest));
    const from = first === undefined ? last - 3600_000 : Date.parse(first);
    return { from, to: Math.max(last, from + 60_000) };
  }, [info, sec, anchor, now]);

  const choose = (p: Preset) => {
    setPreset(p);
    announce(`Showing ${p === 'all' ? 'all of the recording' : `the last ${PRESETS.find((x) => x.id === p)?.label}`}`);
  };

  if (session === null) return null;
  const notFound = dvr.error instanceof ApiError && dvr.error.status === 404;
  const host = mediaHost(session.server);
  const pageHttps = location.protocol === 'https:';
  const editor = session.role === 'editor';
  // Why nothing can play here, or null: it gates the stage and the table's Play buttons alike.
  const blocked =
    info === undefined
      ? null
      : blockedOf({
          info,
          resolved: resolved.data,
          resolvedFailed: resolved.error !== null,
          policyWaiting: policy.waiting,
          needsToken,
          support,
          editor,
          host,
          endpoints: session.endpoints,
          name,
          pageHttps,
          // A try that failed gates nothing, and neither does the next read after it.
          statusWaiting: status.isPending && status.failureCount === 0 && status.errorUpdateCount === 0,
          presentation: servedCodecs(status.data)[0] ?? null,
        });

  return (
    <div className="dvr">
      {dvr.error !== null &&
        (notFound ? (
          <ErrorBanner
            error={`No stream named ${name} is configured or running. A runtime stream's recordings are served only while it runs.`}
          />
        ) : (
          <ErrorBanner error={dvr.error} onRetry={() => void dvr.refetch()} />
        ))}
      {info === undefined || axis === null ? (
        dvr.error === null && (
          <p className="page-note" aria-busy="true">
            Reading the recording…
          </p>
        )
      ) : (
        <>
          <Facts info={info} />
          {info.last_error !== undefined && (
            <div className="alert alert-danger dvr-error m-0">
              <div className="d-flex gap-2">
                <Icon name="warn" />
                <span>
                  Last error
                  {info.last_error_at !== undefined && ` at ${formatDateTime(info.last_error_at)}`}:{' '}
                  {redactText(info.last_error)}
                </span>
              </div>
            </div>
          )}

          <Card
            title="Timeline"
            subtitle={`${formatCount(info.ranges.length)} ${info.ranges.length === 1 ? 'range' : 'ranges'}, ${formatCount(info.gaps.length)} ${info.gaps.length === 1 ? 'gap' : 'gaps'}`}
            className="dvr-timeline"
            actions={
              // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form fieldset.
              <div className="nav nav-segmented dvr-presets" role="group" aria-label="Time span">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`nav-link dvr-preset${preset === p.id ? ' active' : ''}`}
                    aria-pressed={preset === p.id}
                    onClick={() => choose(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            }
          >
            <figure className="dvr-figure">
              <Track info={info} axis={axis} now={now} selection={selection} onSelect={select} />
              <figcaption className="dvr-legend">
                <span className="visually-hidden">
                  {`The recording from ${formatDateTime(new Date(axis.from))} to ${formatDateTime(new Date(axis.to))}. The table below lists its ranges. `}
                </span>
                <span className="dvr-key">
                  <span className="dvr-swatch dvr-range" aria-hidden="true" /> Recorded
                </span>
                <span className="dvr-key">
                  <span className="dvr-swatch dvr-gap" aria-hidden="true" /> Nothing recorded
                </span>
                {recState(info) === 'stalled' && (
                  <span className="dvr-key">
                    <span className="dvr-swatch dvr-tail" aria-hidden="true" />{' '}
                    {info.newest === undefined ? TEXT.noMedia : `${TEXT.noMedia} since ${formatDateTime(info.newest)}`}
                  </span>
                )}
                <span className="dvr-key dvr-key-hint">Drag across the timeline to choose a span, or click a bar.</span>
              </figcaption>
            </figure>
            {info.ranges.length === 0 && <p className="text-secondary mt-3 mb-0">{TEXT.empty}</p>}
            {info.truncated && (
              <p className="banner mt-3 mb-0" data-tone="warn">
                <Icon name="info" />
                <span>
                  {`More than ${DVR_LIMIT} ranges match, so only the newest ${DVR_LIMIT} are shown. Choose a shorter span to see the older ones.`}
                </span>
              </p>
            )}
          </Card>

          <Card title="Play a span" className="play-stage dvr-stage">
            <div className="dvr-stage-body">
              <SelectionFields sel={selection} onChange={select} />
              {selection?.cut === true && <p className="field-hint">{TEXT.cut}</p>}
              <Stage
                name={name}
                blocked={blocked}
                needsToken={needsToken}
                token={token}
                host={host}
                endpoints={session.endpoints}
                pageHttps={pageHttps}
                selection={selection}
                run={run}
                onRun={() => setRun((n) => n + 1)}
                onStop={() => setRun(0)}
                policy={policy}
              />
            </div>
          </Card>

          <Card title="Recorded ranges" subtitle="Newest first" className="dvr-ranges-card" flush>
            <RangeTable ranges={info.ranges} gaps={info.gaps} canPlay={blocked === null} onPlay={playRange} />
          </Card>
        </>
      )}
    </div>
  );
}

function Stage(p: {
  name: string;
  blocked: string | null;
  needsToken: boolean;
  token: PlayToken;
  host: string;
  endpoints: Endpoints;
  pageHttps: boolean;
  selection: Selection | null;
  run: number;
  onRun(): void;
  onStop(): void;
  policy: PlaybackPolicy;
}) {
  const blocked = p.blocked;
  if (blocked !== null) {
    return (
      <p className="player-note">
        <Icon name="info" />
        <span>{blocked}</span>
      </p>
    );
  }
  const sel = p.selection;
  if (sel === null) {
    return <p className="page-note">Choose a span on the timeline, in the fields above, or in the table below.</p>;
  }
  const needsToken = p.needsToken;
  // Stop only once something can play: before that the preview's own screen holds the action (Play preview, Try again).
  const playable = p.token.state === 'open' || p.token.state === 'ready';
  return (
    <>
      <div className="play-controls">
        <p>
          {`${formatDateTime(new Date(sel.from * 1000))} to ${formatDateTime(new Date((sel.from + sel.dur) * 1000))}, ${formatDuration(sel.dur)}`}
        </p>
        {p.run === 0 ? (
          <Button variant="primary" onClick={p.onRun}>
            Play
          </Button>
        ) : (
          playable && <Button onClick={p.onStop}>Stop</Button>
        )}
      </div>
      {p.run > 0 && (
        <DvrPreview
          key={p.run}
          name={p.name}
          sel={sel}
          needsToken={needsToken}
          token={p.token}
          host={p.host}
          endpoints={p.endpoints}
          pageHttps={p.pageHttps}
          onReplay={p.onRun}
          policy={p.policy}
        />
      )}
    </>
  );
}
