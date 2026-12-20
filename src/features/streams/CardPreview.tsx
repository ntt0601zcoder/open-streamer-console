import { type JSX, useCallback, useEffect, useRef, useState } from 'react';
import { chooseEngine, detectSupport, type PlayType } from '../play/choose';
import { type Fail, type Handle, startDash, startHls, startHttpTs } from '../play/engines';

/** Where the preview is: waiting for its first picture, playing, or given up. */
type Phase = 'connecting' | 'playing' | 'failed';

const none = () => null;

/**
 * A grid card's live preview: a muted <video> with no controls over the
 * card's thumbnail, shown once its picture plays. It reuses the player's
 * engines (engines.ts), which load hls.js, dash.js or mpegts.js only now,
 * and only ever gets an open stream's URL (previewSource): no token. It
 * does not retry: a failure says so (and onFail is called) and the thumbnail stays. Unmounting
 * stops the engine, so no MediaSource or fetch outlives the hover.
 */
export function CardPreview({
  src,
  label,
  onFail,
}: {
  src: { type: PlayType; url: string };
  label: string;
  /** Called once a preview gives up, to say so (the card's polite announcement). */
  onFail?(): void;
}): JSX.Element {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [phase, setPhase] = useState<Phase>('connecting');
  const failed = useRef(onFail);
  failed.current = onFail;

  // Muted as a property before any engine attaches, so the first play() is allowed.
  const ref = useCallback((v: HTMLVideoElement | null) => {
    if (v !== null) {
      v.muted = true;
      v.defaultMuted = true;
      v.disableRemotePlayback = true;
    }
    setVideo(v);
  }, []);

  useEffect(() => {
    const v = video;
    if (v === null) return;
    setPhase('connecting');
    const ac = new AbortController();
    let handle: Handle | null = null;
    let gaveUp = false;
    const fail: Fail = () => {
      if (ac.signal.aborted || gaveUp) return;
      gaveUp = true;
      handle?.stop();
      setPhase('failed');
      failed.current?.();
    };
    const onPlaying = () => {
      if (!ac.signal.aborted) setPhase('playing');
    };
    v.addEventListener('playing', onPlaying);
    const play = () => {
      v.play().catch(() => {});
    };
    const engine = chooseEngine({ type: src.type, needsToken: false, ...detectSupport() });
    if (engine === 'native') {
      const onError = () => fail('');
      v.addEventListener('error', onError);
      v.src = src.url;
      handle = {
        stop: () => {
          v.removeEventListener('error', onError);
          v.removeAttribute('src');
          v.load();
        },
        playingDate: none,
        autoLevel: none,
      };
      play();
    } else if (engine !== 'none') {
      const start = engine === 'hls.js' ? startHls : engine === 'dash.js' ? startDash : startHttpTs;
      start(v, src.url, fail, ac.signal).then(
        (h) => {
          if (ac.signal.aborted) {
            h.stop();
            return;
          }
          handle = h;
          play();
        },
        () => fail(''),
      );
    } else fail('');
    return () => {
      ac.abort();
      v.removeEventListener('playing', onPlaying);
      handle?.stop();
    };
  }, [video, src.type, src.url]);

  return (
    <div className="card-preview" data-phase={phase}>
      <video
        ref={ref}
        className="card-preview-video"
        aria-label={label}
        muted
        autoPlay
        playsInline
        onContextMenu={(e) => e.preventDefault()}
      />
      {phase === 'connecting' && (
        <span className="card-preview-wait" aria-hidden="true">
          <span className="spinner-border spinner-border-sm" />
        </span>
      )}
      {phase === 'failed' && <p className="card-preview-note">Couldn't play the preview</p>}
    </div>
  );
}
