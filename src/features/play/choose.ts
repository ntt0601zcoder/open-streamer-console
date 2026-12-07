/**
 * Which player plays a source (R-CN20, the user's ruling on I-2): hls.js
 * or dash.js wherever MediaSource or ManagedMediaSource exists, even when
 * canPlayType says HLS plays natively (Chromium on Android says maybe).
 * The native <video src> only where neither exists (iOS before 17.1), and
 * only for a stream that needs no token: a token URL never goes into the
 * DOM (R-CN9).
 */

export type Engine = 'hls.js' | 'dash.js' | 'native' | 'none';

export interface Support {
  mse: boolean;
  managedMse: boolean;
  nativeHls: boolean;
}

export function chooseEngine(o: {
  type: 'hls' | 'dash';
  mse: boolean;
  managedMse: boolean;
  nativeHls: boolean;
  needsToken: boolean;
}): Engine {
  const mse = o.mse || o.managedMse;
  if (o.type === 'dash') return mse ? 'dash.js' : 'none';
  if (mse) return 'hls.js';
  return o.nativeHls && !o.needsToken ? 'native' : 'none';
}

/** What this browser has. */
export function detectSupport(): Support {
  const w = window as unknown as { MediaSource?: unknown; ManagedMediaSource?: unknown };
  const mse = typeof w.MediaSource === 'function' || (typeof w.MediaSource === 'object' && w.MediaSource !== null);
  const managedMse = typeof w.ManagedMediaSource === 'function';
  const nativeHls = document.createElement('video').canPlayType('application/vnd.apple.mpegurl') !== '';
  return { mse, managedMse, nativeHls };
}
