import { type JSX, useEffect, useState } from 'react';
import { Icon } from '../../ui/icons';
import type { LivePoint } from './engines';
import { behindLive, driftLimit, liveEdge } from './live';

/** How often Go live is checked between timeupdates (a stalled player sends none). */
const CHECK_MS = 2000;

/** The bar's play/pause and mute buttons, for the live and DVR bars alike. */
export function PlayControls(p: {
  playing: boolean;
  muted: boolean;
  showPlay: boolean;
  onPlayPause(): void;
  onMute(): void;
}): JSX.Element {
  return (
    <>
      {p.showPlay && (
        <button
          type="button"
          className="btn btn-icon player-btn"
          aria-label={p.playing ? 'Pause' : 'Play'}
          title={p.playing ? 'Pause' : 'Play'}
          onClick={p.onPlayPause}
        >
          <Icon name={p.playing ? 'pause' : 'play'} />
        </button>
      )}
      <button
        type="button"
        className="btn btn-icon player-btn player-mute"
        aria-label={p.muted ? 'Unmute' : 'Mute'}
        title={p.muted ? 'Unmute' : 'Mute'}
        onClick={p.onMute}
      >
        <Icon name={p.muted ? 'volume-off' : 'volume'} />
      </button>
    </>
  );
}

/**
 * The bar's Full screen button, for the live and DVR bars alike: it puts
 * the stage (the video and its bar) in full screen, or takes it out. Null
 * where the browser has no Fullscreen API for it.
 */
export function FullScreenButton({ stage }: { stage: HTMLDivElement | null }): JSX.Element | null {
  if (stage === null || typeof stage.requestFullscreen !== 'function' || document.fullscreenEnabled !== true)
    return null;
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void stage.requestFullscreen().catch(() => {});
  };
  return (
    <button
      type="button"
      className="btn btn-icon player-btn"
      aria-label="Full screen"
      title="Full screen"
      onClick={toggle}
    >
      <Icon name="maximize" />
    </button>
  );
}

/**
 * The live bar (issue open-streamer#61): play/pause, mute, a Live badge
 * (not while the player reconnects or has given up: onAir false),
 * Go live while the player has fallen further behind the edge than its engine
 * keeps itself (driftLimit), which takes it back there, the level hls.js picked for itself from a master ("Auto · 720p"),
 * and full screen where the browser has it. It has no slider, no progress
 * and no key handler: a live source is not seekable here.
 */
export function LiveBar(p: {
  video: HTMLVideoElement | null;
  stage: HTMLDivElement | null;
  /** The running engine's live point, asked afresh each time; null while there is none. The same function throughout. */
  live(): LivePoint | null;
  level?: number | null;
  onAir?: boolean;
  playing: boolean;
  muted: boolean;
  showPlay: boolean;
  onPlayPause(): void;
  onMute(): void;
}): JSX.Element {
  const { video, stage, live } = p;
  const [behind, setBehind] = useState(false);

  useEffect(() => {
    if (video === null) return;
    const check = () => {
      const point = live();
      setBehind(point !== null && behindLive(liveEdge(video), video.currentTime, driftLimit(point.delay)));
    };
    video.addEventListener('timeupdate', check);
    const timer = setInterval(check, CHECK_MS);
    return () => {
      video.removeEventListener('timeupdate', check);
      clearInterval(timer);
    };
  }, [video, live]);

  const goLive = () => {
    const point = live();
    if (point === null) return;
    point.go();
    setBehind(false);
  };

  return (
    <>
      <PlayControls {...p} />
      {p.onAir !== false && <span className="badge player-live">Live</span>}
      {p.level != null && (
        <span className="player-level" title="The player picks the quality for this connection">
          {`Auto · ${p.level}p`}
        </span>
      )}
      {behind && (
        <button type="button" className="btn btn-sm player-btn player-golive" onClick={goLive}>
          <Icon name="go-live" />
          Go live
        </button>
      )}
      <span className="player-bar-fill" />
      <FullScreenButton stage={stage} />
    </>
  );
}
