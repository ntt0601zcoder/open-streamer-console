import { type JSX, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { redactText } from '../../lib/redact';
import { Icon } from '../../ui/icons';
import { chooseEngine, detectSupport, noEngineText, type PlayType } from './choose';
import { type Fail, type Handle, refused, startDash, startHls, startHttpTs } from './engines';
import { FullScreenButton, LiveBar, PlayControls } from './LiveBar';
import { retryDelay } from './live';
import { useActiveWhileVisible } from './useVisibility';
import './play.css';

export { EXTERNAL_ONLY } from './choose';

/** Which controls the player shows: the browser's own, the live bar, or the DVR bar (its children). */
export type Bar = 'native' | 'live' | 'dvr';

const NATIVE_FAILED = "The browser couldn't play this stream.";
const LOAD_FAILED = "The player couldn't be loaded. Reload the page and try again.";
const PAUSED_HIDDEN = 'Paused while this tab was hidden.';
const CONNECTING = 'Connecting…';
const RECONNECTING = 'Reconnecting…';
const COULDNT_PLAY = "Couldn't play";

/** Where the engine is: loading, playing, waiting to retry after an error, or given up. */
type Phase = 'connecting' | 'playing' | 'reconnecting' | 'failed';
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
 * outlives it. Errors are redacted before they are shown or passed on:
 * onError hears every error, a retried one too; onFailed only the one it
 * gives up on; onRefused, once, that the server refused the stream (HTTP
 * 401 or 403), whose reason refusal then replaces: a page that knows the
 * stream's playback policy says more than the status; onPlaying each time
 * the picture plays (again); onStart each time the engine starts, before
 * it asks the server for anything.
 *
 * It says "Connecting…" until the picture plays. An engine that stops on
 * an error is retried on its own (3 s, then 5 s, then every 10 s, for a
 * minute: retryDelay), only while the tab is visible, under "Reconnecting…"
 * with the reason and a Retry button; a recording resumes where it was.
 * After that minute, or at once when the server refused the stream, it
 * says it couldn't play, with Retry. A retry reuses the src it was given:
 * it never mints a token. While it reconnects or has given up the live
 * bar shows no Live badge. A stalled playhead is the engines' to nudge
 * (hls.js's nudge, dash.js's gap jumps, mpegts.js's edge chasing); an
 * engine that gives up on a stall reports an error and is retried here.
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
  onFailed?(m: string): void;
  onRefused?(status: 401 | 403): void;
  /** Why the server refused the stream, shown in place of the engine's words; it may change while shown. */
  refusal?: string | undefined;
  onStart?(): void;
  onPlaying?(): void;
  onTime?(wallMs: number): void;
  onEnded?(): void;
  children?: ReactNode;
  /** Drawn over the picture inside the stage, so full screen shows it too (the DVR tab's caught-up notice). */
  overlay?: ReactNode;
}): JSX.Element {
  const { src, needsToken, label, bar = 'native', autoStart = true, recorded = false, restartKey = 0 } = p;
  const support = useMemo(detectSupport, []);
  const engine = chooseEngine({ type: src.type, needsToken, ...support });
  const { active, pausedHidden } = useActiveWhileVisible();
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [requested, setRequested] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [phase, setPhase] = useState<Phase>('connecting');
  const [reason, setReason] = useState<string | null>(null);
  // Whether that reason is a refusal, which p.refusal words better.
  const [wasRefused, setWasRefused] = useState(false);
  // A pending retry: a new object each time, so two equal waits still schedule two.
  const [retryIn, setRetryIn] = useState<{ ms: number } | null>(null);
  // Each retry, on its own or by the button, restarts the engine on the same src.
  const [tries, setTries] = useState(0);
  const [level, setLevel] = useState<number | null>(null);
  // Failures since the picture last played: which wait the next retry takes.
  const failures = useRef(0);
  // Whether the engine's next start is a retry made on its own (it keeps "Reconnecting…").
  const autoRetry = useRef(false);
  // The last position the video reported, for a recording's resume after a retry.
  const pos = useRef(0);
  const handle = useRef<Handle | null>(null);
  const saved = useRef<Saved | null>(null);
  // Whether this engine's end was reported: a new engine (or a seek) may end again.
  const endReported = useRef(false);

  // What the engine reads but never restarts for.
  const callbacks = () => ({
    onError: p.onError,
    onFailed: p.onFailed,
    onRefused: p.onRefused,
    onStart: p.onStart,
    onPlaying: p.onPlaying,
    onTime: p.onTime,
    onEnded: p.onEnded,
    startMs: p.startMs,
    recorded,
  });
  const live = useRef(callbacks());
  live.current = callbacks();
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

  // Whether the user pressed Retry and the picture hasn't played since: a failure then brings focus back to Retry.
  const retried = useRef(false);

  // The picture plays: the next failure starts the waits afresh.
  const played = useCallback(() => {
    failures.current = 0;
    retried.current = false;
    setPhase('playing');
    setReason(null);
    live.current.onPlaying?.();
  }, []);

  // The engine follows src.type (each type has its own), src.url and restartKey.
  // biome-ignore lint/correctness/useExhaustiveDependencies: tries is each retry's restart of the same src.
  useEffect(() => {
    const v = video;
    if (v === null || engine === 'none' || !run) return;
    setBlocked(false);
    setLevel(null);
    if (autoRetry.current) autoRetry.current = false;
    else {
      // A new source, a restart or the Retry button: the waits start afresh.
      failures.current = 0;
      setPhase('connecting');
      setReason(null);
      setRetryIn(null);
    }
    endReported.current = false;
    live.current.onStart?.();
    const ac = new AbortController();
    const url = src.url;
    const key = restartKey;
    const fail: Fail = (m, retry = true, status) => {
      if (ac.signal.aborted) return;
      const text = redactText(m);
      setReason(text);
      setWasRefused(refused(status));
      live.current.onError?.(text);
      // A recording picks up where it was when the retry starts it again.
      if (live.current.recorded) saved.current = { url, restartKey: key, at: pos.current };
      const wait = retry ? retryDelay(failures.current) : null;
      failures.current += 1;
      setPhase(wait === null ? 'failed' : 'reconnecting');
      setRetryIn(wait === null ? null : { ms: wait });
      if (wait === null) live.current.onFailed?.(text);
      if (refused(status)) live.current.onRefused?.(status);
    };
    // AirPlay would hand the device the source URL; a MediaSource has none to give.
    v.disableRemotePlayback = true;

    // A recording stopped by a hidden spell, or by an error it is retried after, resumes at its position, once.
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
          if (ac.signal.aborted) return;
          setPlaying(true);
          played();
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
        autoLevel: () => null,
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
  }, [video, engine, src.url, restartKey, run, tries, played]);

  // A pending retry: after its wait, and only while the tab is visible (else on its return).
  useEffect(() => {
    if (retryIn === null) return;
    const go = () => {
      autoRetry.current = true;
      setRetryIn(null);
      setTries((t) => t + 1);
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', onVisible);
      go();
    };
    const timer = setTimeout(() => {
      if (document.visibilityState === 'visible') go();
      else document.addEventListener('visibilitychange', onVisible);
    }, retryIn.ms);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [retryIn]);

  // The clock, the end, and the state the bars show.
  useEffect(() => {
    if (video === null) return;
    const onTime = () => {
      pos.current = video.currentTime;
      setLevel(handle.current?.autoLevel() ?? null);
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
    const onPlaying = () => played();
    const onPause = () => setPlaying(false);
    const onVolume = () => setMuted(video.muted);
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('ended', onEnded);
    video.addEventListener('emptied', onSource);
    video.addEventListener('seeking', onSource);
    video.addEventListener('play', onPlay);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onPause);
    video.addEventListener('volumechange', onVolume);
    return () => {
      video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('emptied', onSource);
      video.removeEventListener('seeking', onSource);
      clearInterval(stall);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('volumechange', onVolume);
    };
  }, [video, played]);

  // Retry goes away with its box: focus moves to the bar's mute button (always there), not to the page.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current || phase === 'reconnecting' || phase === 'failed') return;
    refocus.current = false;
    stage?.querySelector<HTMLElement>('.player-mute')?.focus();
  });

  // A Retry that failed again: Retry is back, and focus with it, unless the user has since moved it elsewhere.
  useEffect(() => {
    if (!retried.current || (phase !== 'reconnecting' && phase !== 'failed')) return;
    retried.current = false;
    const at = document.activeElement;
    if (at === null || at === document.body || at.classList.contains('player-mute'))
      stage?.querySelector<HTMLElement>('.player-retry')?.focus();
  }, [phase, stage]);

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
  const trouble = phase === 'reconnecting' || phase === 'failed';
  const why = wasRefused && p.refusal !== undefined ? p.refusal : reason;
  const playOverlay = !pausedHidden && !trouble && (waiting || blocked);
  const connecting = run && !pausedHidden && !playOverlay && phase === 'connecting';
  const retryNow = () => {
    refocus.current = true;
    retried.current = true;
    setTries((t) => t + 1);
  };
  const controls = {
    playing,
    muted,
    // Nothing to pause while it reconnects or has given up: Retry is the action then.
    showPlay: !playOverlay && !trouble,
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
        {playOverlay && (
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
        {connecting && (
          <p className="player-note player-connecting" role="status">
            <span className="spinner-border spinner-border-sm" aria-hidden="true" />
            <span>{CONNECTING}</span>
          </p>
        )}
        {!pausedHidden && phase === 'reconnecting' && (
          <div className="player-trouble" role="status">
            <p className="player-trouble-title">
              <span className="spinner-border spinner-border-sm" aria-hidden="true" />
              <span>{RECONNECTING}</span>
            </p>
            {reason !== null && <p className="player-trouble-reason">{reason}</p>}
            <button type="button" className="btn btn-sm player-btn player-retry" onClick={retryNow}>
              <Icon name="refresh" />
              Retry
            </button>
          </div>
        )}
        {phase === 'failed' && (
          <div className="player-trouble player-trouble--failed" role="alert">
            <p className="player-trouble-title">
              <Icon name="warn" />
              <span>{COULDNT_PLAY}</span>
            </p>
            {why !== null && <p className="player-trouble-reason">{why}</p>}
            <button type="button" className="btn btn-sm player-btn player-retry" onClick={retryNow}>
              <Icon name="refresh" />
              Retry
            </button>
          </div>
        )}
        {p.overlay}
        {bar === 'live' && (
          <div className="player-bar">
            <LiveBar video={video} stage={stage} level={level} onAir={!trouble} {...controls} />
          </div>
        )}
        {bar === 'dvr' && (
          <div className="player-bar">
            <PlayControls {...controls} />
            {p.children}
            <span className="player-bar-fill" />
            <FullScreenButton stage={stage} />
          </div>
        )}
      </div>
    </div>
  );
}
