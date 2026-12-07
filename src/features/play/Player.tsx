import { type JSX, useEffect, useMemo, useRef, useState } from 'react';
import { redactText } from '../../lib/redact';
import { Icon } from '../../ui/icons';
import { chooseEngine, detectSupport } from './choose';
import { type Fail, type Stop, startDash, startHls } from './engines';
import './play.css';

/** A protected stream on a browser without MSE (R-CN20). */
export const EXTERNAL_ONLY = 'This browser can only play this stream in an external player.';
const NO_DASH = "This browser can't play DASH in the page: use HLS, or an external player.";
const NO_HLS = "This browser can't play this stream in the page: use an external player.";
const NATIVE_FAILED = "The browser couldn't play this stream.";
const LOAD_FAILED = "The player couldn't be loaded. Reload the page and try again.";

/**
 * One in-page player (R-CN20). hls.js or dash.js wherever MSE exists; the
 * native <video src> only for an open stream on a browser without it; and
 * no <video> at all for a protected stream there, so a token URL never
 * reaches the DOM (R-CN9). Unmounting destroys the player: no MediaSource
 * or fetch outlives it. Errors are redacted before they are shown or
 * passed to onError.
 */
export function Player(p: {
  src: { type: 'hls' | 'dash'; url: string };
  needsToken: boolean;
  label: string;
  onError?(m: string): void;
}): JSX.Element {
  const { src, needsToken, label } = p;
  const support = useMemo(detectSupport, []);
  const engine = chooseEngine({ type: src.type, needsToken, ...support });
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const onError = useRef(p.onError);
  onError.current = p.onError;

  useEffect(() => {
    const v = video.current;
    if (v === null || engine === 'none') return;
    setError(null);
    const fail: Fail = (m) => {
      const text = redactText(m);
      setError(text);
      onError.current?.(text);
    };
    // AirPlay would hand the device the source URL; a MediaSource has none to give.
    v.disableRemotePlayback = true;
    const ac = new AbortController();
    let stop: Stop | null = null;

    if (engine === 'native') {
      // Only an open stream gets here (chooseEngine): its URL holds no token.
      const onNativeError = () => fail(NATIVE_FAILED);
      v.addEventListener('error', onNativeError);
      v.src = src.url;
      stop = () => {
        v.removeEventListener('error', onNativeError);
        v.removeAttribute('src');
        v.load();
      };
    } else {
      const start = engine === 'hls.js' ? startHls : startDash;
      start(v, src.url, fail, ac.signal).then(
        (s) => {
          if (ac.signal.aborted) s();
          else stop = s;
        },
        () => {
          if (!ac.signal.aborted) fail(LOAD_FAILED);
        },
      );
    }
    return () => {
      ac.abort();
      stop?.();
    };
  }, [engine, src.url]);

  if (engine === 'none') {
    const why = needsToken ? EXTERNAL_ONLY : src.type === 'dash' ? NO_DASH : NO_HLS;
    return (
      <div className="player player--none">
        <p className="player-note">
          <Icon name="info" />
          <span>{why}</span>
        </p>
      </div>
    );
  }
  return (
    <div className="player">
      <video ref={video} className="player-video" aria-label={label} controls muted autoPlay playsInline />
      {error !== null && (
        <p className="player-error" role="alert">
          <Icon name="warn" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
