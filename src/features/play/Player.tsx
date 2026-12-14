import { type JSX, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { redactText } from '../../lib/redact';
import { Icon } from '../../ui/icons';
import { chooseEngine, detectSupport, noEngineText, type PlayType } from './choose';
import { type Fail, type Handle, startDash, startHls, startHttpTs } from './engines';
import { LiveBar, PlayControls } from './LiveBar';
import { useActiveWhileVisible } from './useVisibility';
import './play.css';

export { EXTERNAL_ONLY } from './choose';

/** Which controls the player shows: the browser's own, the live bar, or the DVR bar (its children). */
export type Bar = 'native' | 'live' | 'dvr';

const NATIVE_FAILED = "The browser couldn't play this stream.";
const LOAD_FAILED = "The player couldn't be loaded. Reload the page and try again.";
const PAUSED_HIDDEN = 'Paused while this tab was hidden.';
/** A recording stalled this close to its end, for END_STALL_MS, has ended. */
const END_SLACK_SEC = 0.5;
const END_STALL_MS = 1500;
const END_CHECK_MS = 500;

/** Where a recording was when a hidden spell stopped its engine. */
interface Saved {
  url: string;
  restartKey: number;
  at: number;
}

/**
 * One in-page player (R-CN20, issue open-streamer#61). hls.js, dash.js or
 * mpegts.js wherever MSE exists; the native <video src> only for an open
 * HLS stream on a browser without it; and no <video> at all for a
 * protected stream there, so a token URL never reaches the DOM (R-CN9).
 *
 * The video starts muted, and the engine starts only while the page is
 * visible (useActiveWhileVisible): after a minute hidden it stops, so no
 * media session outlives a forgotten tab, and it starts again on return.
 * A recorded source resumes where it was; a live one at its edge. The
 * engine restarts only for a new src or restartKey, never for a new
 * callback or startMs. Unmounting destroys it: no MediaSource or fetch
 * outlives it. Errors are redacted before they are shown or passed to
 * onError.
 */
export function Player(p: {
  src: { type: PlayType; url: string };
  needsToken: boolean;
  label: string;
  bar?: Bar;
  autoStart?: boolean;
  startMs?: number;
  recorded?: boolean;
  restartKey?: number;
  onError?(m: string): void;
  onTime?(wallMs: number): void;
  onEnded?(): void;
  children?: ReactNode;
}): JSX.Element {
  const { src, needsToken, label, bar = 'native', autoStart = true, recorded = false, restartKey = 0 } = p;
  const support = useMemo(detectSupport, []);
  const engine = chooseEngine({ type: src.type, needsToken, ...support });
  const { active, pausedHidden } = useActiveWhileVisible();
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requested, setRequested] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const handle = useRef<Handle | null>(null);
  const saved = useRef<Saved | null>(null);
  // Whether this engine's end was reported: a new engine (or a seek) may end again.
  const endReported = useRef(false);

  // What the engine reads but never restarts for.
  const live = useRef({ onError: p.onError, onTime: p.onTime, onEnded: p.onEnded, startMs: p.startMs, recorded });
  live.current = { onError: p.onError, onTime: p.onTime, onEnded: p.onEnded, startMs: p.startMs, recorded };
  // Read by the engine's cleanup, which runs after this render: whether this stop is a hidden spell's.
  const stoppingHidden = useRef(false);
  stoppingHidden.current = pausedHidden;

  const run = active && (autoStart || requested);

  // React writes muted as a property after mount at best, never as the
  // attribute; set it here, before any engine attaches, so the first
  // play() is muted.
  const videoRef = useCallback((v: HTMLVideoElement | null) => {
    if (v !== null) {
      v.muted = true;
      v.defaultMuted = true;
    }
    setVideo(v);
  }, []);

  // The engine follows src.type (each type has its own), src.url and restartKey.
  useEffect(() => {
    const v = video;
    if (v === null || engine === 'none' || !run) return;
    setError(null);
    setBlocked(false);
    endReported.current = false;
    const fail: Fail = (m) => {
      const text = redactText(m);
      setError(text);
      live.current.onError?.(text);
    };
    // AirPlay would hand the device the source URL; a MediaSource has none to give.
    v.disableRemotePlayback = true;
    const ac = new AbortController();
    const url = src.url;
    const key = restartKey;

    // A recording stopped by a hidden spell resumes at its position, once.
    const resume = saved.current;
    saved.current = null;
    let onMeta: (() => void) | null = null;
    if (live.current.recorded && resume !== null && resume.url === url && resume.restartKey === key) {
      const at = resume.at;
      onMeta = () => {
        v.currentTime = at;
      };
      v.addEventListener('loadedmetadata', onMeta, { once: true });
    }

    const autoplay = () => {
      v.play().then(
        () => {
          if (!ac.signal.aborted) setPlaying(true);
        },
        (e: unknown) => {
          if (!ac.signal.aborted && e instanceof DOMException && e.name === 'NotAllowedError') setBlocked(true);
        },
      );
    };

    if (engine === 'native') {
      // Only an open stream gets here (chooseEngine): its URL holds no token.
      const onNativeError = () => fail(NATIVE_FAILED);
      v.addEventListener('error', onNativeError);
      v.src = url;
      handle.current = {
        stop: () => {
          v.removeEventListener('error', onNativeError);
          v.removeAttribute('src');
          v.load();
        },
        playingDate: () => null,
      };
      autoplay();
    } else {
      const start = engine === 'hls.js' ? startHls : engine === 'dash.js' ? startDash : startHttpTs;
      start(v, url, fail, ac.signal).then(
        (h) => {
          if (ac.signal.aborted) {
            h.stop();
            return;
          }
          handle.current = h;
          autoplay();
        },
        () => {
          if (!ac.signal.aborted) fail(LOAD_FAILED);
        },
      );
    }
    return () => {
      ac.abort();
      if (onMeta !== null) v.removeEventListener('loadedmetadata', onMeta);
      if (stoppingHidden.current) saved.current = { url, restartKey: key, at: v.currentTime };
      handle.current?.stop();
      handle.current = null;
      setPlaying(false);
    };
  }, [video, engine, src.url, restartKey, run]);

  // The clock, the end, and the state the bars show.
  useEffect(() => {
    if (video === null) return;
    const onTime = () => {
      const { onTime: report, startMs } = live.current;
      if (report === undefined) return;
      const date = handle.current?.playingDate()?.getTime();
      if (date !== undefined) report(date);
      else if (startMs !== undefined) report(startMs + video.currentTime * 1000);
    };
    // A recording's audio and video can end a few frames apart; playback then stops just short of the
    // duration and the browser never fires ended. Such a stall is the end, reported once per source.
    let last = -1;
    let stuck = 0;
    const onEnded = () => {
      if (endReported.current) return;
      endReported.current = true;
      live.current.onEnded?.();
    };
    const onSource = () => {
      endReported.current = false;
      stuck = 0;
    };
    const stall = setInterval(() => {
      const d = video.duration;
      const t = video.currentTime;
      const near = live.current.recorded && !video.paused && Number.isFinite(d) && d - t <= END_SLACK_SEC;
      stuck = near && t === last ? stuck + END_CHECK_MS : 0;
      last = t;
      if (stuck >= END_STALL_MS) onEnded();
    }, END_CHECK_MS);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onVolume = () => setMuted(video.muted);
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('ended', onEnded);
    video.addEventListener('emptied', onSource);
    video.addEventListener('seeking', onSource);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('volumechange', onVolume);
    return () => {
      video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('emptied', onSource);
      video.removeEventListener('seeking', onSource);
      clearInterval(stall);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('volumechange', onVolume);
    };
  }, [video]);

  const play = () => {
    video?.play().then(
      () => {
        setBlocked(false);
        setPlaying(true);
      },
      () => {},
    );
  };
  const playPause = () => {
    if (video === null) return;
    if (playing) {
      video.pause();
      setPlaying(false);
    } else play();
  };
  const toggleMute = () => {
    if (video === null) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };

  if (engine === 'none') {
    const why = noEngineText(src.type, needsToken);
    return (
      <div className="player player--none">
        <p className="player-note">
          <Icon name="info" />
          <span>{why}</span>
        </p>
      </div>
    );
  }

  const waiting = !autoStart && !requested;
  const overlay = !pausedHidden && (waiting || blocked);
  const controls = {
    playing,
    muted,
    showPlay: !overlay,
    onPlayPause: playPause,
    onMute: toggleMute,
  };
  return (
    <div className="player">
      <div ref={setStage} className={`player-stage player-stage--${bar}`}>
        <video
          ref={videoRef}
          className="player-video"
          aria-label={label}
          controls={bar === 'native'}
          muted
          autoPlay
          playsInline
          // A live or DVR source keeps its own bar: no "Show controls" to bring the browser's seek bar back.
          onContextMenu={bar === 'native' ? undefined : (e) => e.preventDefault()}
        />
        {overlay && (
          <button
            type="button"
            className="player-overlay"
            aria-label="Play"
            onClick={() => {
              if (waiting) setRequested(true);
              else play();
            }}
          >
            <Icon name="play" />
          </button>
        )}
        {pausedHidden && (
          <p className="player-paused" role="status">
            {PAUSED_HIDDEN}
          </p>
        )}
        {bar === 'live' && (
          <div className="player-bar">
            <LiveBar video={video} stage={stage} {...controls} />
          </div>
        )}
        {bar === 'dvr' && (
          <div className="player-bar">
            <PlayControls {...controls} />
            {p.children}
          </div>
        )}
      </div>
      {error !== null && (
        <p className="player-error" role="alert">
          <Icon name="warn" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
