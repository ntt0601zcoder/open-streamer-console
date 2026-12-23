import { type JSX, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { type DvrInfo, type DvrRange, useDvr } from '../../api/queries';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/icons';
import { useNow } from '../../ui/useNow';
import { ANCHOR_MS, DVR_LIMIT, MAX_DUR_SEC, type Selection, selectionOf } from '../dvr/limits';
import { DvrBar } from './DvrBar';
import {
  afterEnd,
  DVR_START_BACK_MS,
  type DvrPlay,
  dvrReadText,
  dvrWindow,
  lastEnd,
  pruneMargin,
  READING,
  seekTarget,
} from './dvrWindow';
import { Player } from './Player';
import { dvrUrl, type Endpoints } from './urls';
import type { PlaybackPolicy } from './usePlaybackPolicy';

/** The bar's clock: how often the window's end follows now while recording. */
const NOW_MS = 5_000;

export const CAUGHT_UP = 'Caught up with the recording.';
export const END_OF_RECORDING = 'End of the recording.';

/**
 * The DVR tab's stage (issue open-streamer#61): the last 6 h of the
 * recording in the panel's player, with a seekable bar. /dvr is read every
 * 5 s and under a new key each minute, but the read and the clock feed only
 * the bar: the engine plays one frozen request (from, dur), made at the
 * first play, a seek, or a continuation at the end, each with the next seq
 * so that even a seek to the same point restarts it. A seek at or past the
 * latest read's end reads /dvr afresh first. At the end of a request the
 * stage reads again and continues from the playhead when at least 30 s
 * more is recorded; otherwise it shows that it caught up, with Go live. The
 * last seek always wins: each asynchronous step takes a number from op and
 * applies its result only while that number is the newest.
 */
export function DvrStage(p: {
  name: string;
  as: string;
  needsToken: boolean;
  token: string | undefined;
  host: string;
  endpoints: Endpoints;
  pageHttps: boolean;
  /** How long the stream's segments last, in seconds. */
  segmentSec: number;
  resumeAt?: number | null;
  onPlayhead?(ms: number): void;
  onGoLive?(): void;
  /** The stream's playback policy: it hears the player, and says why a play was refused. */
  policy: PlaybackPolicy;
}): JSX.Element {
  const { name, as, needsToken, token, host, endpoints, pageHttps, segmentSec } = p;
  const now = useNow(NOW_MS);
  const anchor = Math.ceil(now / ANCHOR_MS) * ANCHOR_MS;
  const range = useMemo<DvrRange>(
    () => ({ from: anchor / 1000 - MAX_DUR_SEC, to: anchor / 1000, limit: DVR_LIMIT }),
    [anchor],
  );
  const dvr = useDvr(name, range, { live: true });

  // A new minute's key loads afresh: until it lands, the last read stays drawn.
  const last = useRef<DvrInfo | undefined>(undefined);
  if (dvr.data !== undefined) last.current = dvr.data;
  const info = dvr.data ?? last.current;
  const win = info === undefined ? null : dvrWindow(info, now);

  const [play, setPlay] = useState<DvrPlay | null>(null);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [caughtUp, setCaughtUp] = useState(false);
  const seq = useRef(0);
  const op = useRef(0);
  // What the asynchronous steps read when they land: the newest values, not those of their render.
  const latest = useRef({ info, play, playhead, refetch: dvr.refetch, onPlayhead: p.onPlayhead });
  latest.current = { info, play, playhead, refetch: dvr.refetch, onPlayhead: p.onPlayhead };

  const start = useCallback((s: Selection) => {
    seq.current += 1;
    setPlay({ ...s, seq: seq.current });
  }, []);

  // Unmounting outdates every step in flight.
  useEffect(
    () => () => {
      op.current += 1;
    },
    [],
  );

  // The first play: resumeAt when it is in the window, else 5 min before its end.
  const resumeAt = p.resumeAt;
  const winFrom = win?.from;
  const winTo = win?.to;
  useEffect(() => {
    if (play !== null || info === undefined || winFrom === undefined || winTo === undefined) return;
    const at = resumeAt != null && resumeAt >= winFrom && resumeAt <= winTo ? resumeAt : winTo - DVR_START_BACK_MS;
    const t = seekTarget(info.ranges, at, info.recording ? pruneMargin(segmentSec) : 0);
    if (t !== null) start(selectionOf(t, winTo));
  }, [play, info, winFrom, winTo, resumeAt, segmentSec, start]);

  /** A seek the user asked for: End (or past the end) reads /dvr afresh first; anything else plays at once. */
  const seek = useCallback(
    (t: number) => {
      const my = ++op.current;
      setCaughtUp(false);
      setPlayhead(t);
      const cur = latest.current.info;
      if (cur === undefined) return;
      const end = lastEnd(cur);
      const resolve = (i: DvrInfo, at: number) => {
        const w = dvrWindow(i, Date.now());
        if (w === null) return;
        const target = seekTarget(i.ranges, Math.min(at, w.to), i.recording ? pruneMargin(segmentSec) : 0);
        if (target !== null) start(selectionOf(target, w.to));
      };
      if (end !== null && t >= end) {
        void latest.current.refetch().then((r) => {
          if (op.current !== my) return;
          const fresh = r.data ?? latest.current.info;
          if (fresh !== undefined) resolve(fresh, t);
        });
      } else resolve(cur, t);
    },
    [segmentSec, start],
  );

  const onTime = useCallback((ms: number) => {
    setPlayhead(ms);
    latest.current.onPlayhead?.(ms);
  }, []);

  /** The end of the request: continue from the playhead with 30 s more recorded, else caught up. */
  const ended = useCallback(() => {
    const my = ++op.current;
    const { play: cur, playhead: at } = latest.current;
    if (cur === null) return;
    const ph = at ?? (cur.from + cur.dur) * 1000;
    void latest.current.refetch().then((r) => {
      if (op.current !== my) return;
      const fresh = r.data ?? latest.current.info;
      if (fresh === undefined) return;
      const next = afterEnd(fresh, ph, Date.now());
      if (next.kind === 'continue') start(next.sel);
      else setCaughtUp(true);
    });
  }, [start]);

  // The URL follows the request and the token only: never a read, the clock or the window.
  const from = play?.from;
  const dur = play?.dur;
  const url = useMemo(
    () =>
      from === undefined || dur === undefined
        ? ''
        : dvrUrl({
            host,
            endpoints,
            name,
            from,
            dur,
            pageHttps,
            ...(token === undefined ? {} : { token }),
          }),
    [from, dur, token, host, endpoints, name, pageHttps],
  );

  const text = dvrReadText({ info, failed: dvr.isError });
  if (text !== null || info === undefined || win === null || play === null) {
    return (
      <div className="play-screen">
        <p className="player-note play-screen-text" role="status">
          <Icon name="info" />
          <span>{text ?? READING}</span>
        </p>
      </div>
    );
  }

  return (
    <div className="dvr-play">
      <Player
        bar="dvr"
        recorded
        restartKey={play.seq}
        needsToken={needsToken}
        label={`Recording of ${as}`}
        src={{ type: 'hls', url }}
        startMs={play.from * 1000}
        onTime={onTime}
        onEnded={ended}
        onStart={p.policy.onStart}
        onPlaying={p.policy.onPlaying}
        onRefused={p.policy.onRefused}
        refusal={p.policy.refusal}
        overlay={
          caughtUp && (
            <div className="dvr-caught-up-layer">
              <div className="player-caught-up" role="status">
                <p>{info.recording ? CAUGHT_UP : END_OF_RECORDING}</p>
                {p.onGoLive !== undefined && (
                  <Button variant="primary" size="sm" icon="go-live" onClick={p.onGoLive}>
                    Go live
                  </Button>
                )}
              </div>
            </div>
          )
        }
      >
        <DvrBar info={info} window={win} playhead={playhead ?? play.from * 1000} onSeek={seek} />
      </Player>
      <p className="dvr-play-more">
        <Link href={`/dvr/${encodeURIComponent(name)}`}>Open the DVR page</Link>
        <span>for recordings older than 6 h.</span>
      </p>
    </div>
  );
}
