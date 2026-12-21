/**
 * Which player plays a source (R-CN20, the user's ruling on I-2): hls.js,
 * dash.js or mpegts.js (HTTP-TS) wherever MediaSource or
 * ManagedMediaSource exists, even when canPlayType says HLS plays
 * natively (Chromium on Android says maybe). The native <video src> only
 * for HLS where neither exists (iOS before 17.1), and only for a stream
 * that needs no token: a token URL never goes into the DOM (R-CN9).
 */

import { videoOf } from './codecs';

/** What a source is: an HLS playlist, a DASH manifest or an HTTP-TS stream. */
export type PlayType = 'hls' | 'dash' | 'httpts';
export type Engine = 'hls.js' | 'dash.js' | 'mpegts.js' | 'native' | 'none';

/** A protected stream on a browser without MSE (R-CN20). */
export const EXTERNAL_ONLY = 'This browser can only play this stream in an external player.';
const NO_DASH = "This browser can't play DASH in the page: use HLS, or an external player.";
const NO_HLS = "This browser can't play this stream in the page: use an external player.";
const NO_HTTPTS = "This browser can't play HTTP-TS in the page: use HLS, or an external player.";

/**
 * Why nothing plays: the text shown in place of a player. codecs are the
 * names (codecName) of what this browser cannot decode, when that is why;
 * without any, it is the engine that is missing.
 */
export function noEngineText(type: PlayType, needsToken: boolean, codecs: readonly string[] = []): string {
  if (codecs.length > 0) return `This browser cannot play ${codecs.join(' or ')}.`;
  if (needsToken) return EXTERNAL_ONLY;
  if (type === 'dash') return NO_DASH;
  if (type === 'httpts') return NO_HTTPTS;
  return NO_HLS;
}

export interface Support {
  mse: boolean;
  managedMse: boolean;
  nativeHls: boolean;
  /** Whether MediaSource takes a codecs string ("avc1.64001F,mp4a.40.2"); false without MSE. */
  canPlay(codecs: string): boolean;
  /** Whether <video src> does, for the native engine. */
  canPlayNative(codecs: string): boolean;
}

/** Whether what plays here (MSE, else the video element) decodes a codecs string. */
export function codecsOk(s: Support, codecs: string): boolean {
  return s.mse || s.managedMse ? s.canPlay(codecs) : s.canPlayNative(codecs);
}

export function chooseEngine(o: {
  type: PlayType;
  mse: boolean;
  managedMse: boolean;
  nativeHls: boolean;
  needsToken: boolean;
}): Engine {
  const mse = o.mse || o.managedMse;
  if (o.type === 'dash') return mse ? 'dash.js' : 'none';
  if (o.type === 'httpts') return mse ? 'mpegts.js' : 'none';
  if (mse) return 'hls.js';
  return o.nativeHls && !o.needsToken ? 'native' : 'none';
}

/** The MIME type of a codecs string: audio/mp4 when it holds no video. */
const mimeOf = (codecs: string) => `${videoOf(codecs) === null ? 'audio' : 'video'}/mp4; codecs="${codecs}"`;

/** What this browser has. */
export function detectSupport(): Support {
  type Source = { isTypeSupported(type: string): boolean };
  const w = window as unknown as { MediaSource?: Source; ManagedMediaSource?: Source };
  const mse = typeof w.MediaSource === 'function' || (typeof w.MediaSource === 'object' && w.MediaSource !== null);
  const managedMse = typeof w.ManagedMediaSource === 'function';
  const source = mse ? w.MediaSource : managedMse ? w.ManagedMediaSource : undefined;
  const video = document.createElement('video');
  const nativeHls = video.canPlayType('application/vnd.apple.mpegurl') !== '';
  return {
    mse,
    managedMse,
    nativeHls,
    canPlay: (codecs) => source?.isTypeSupported(mimeOf(codecs)) ?? false,
    canPlayNative: (codecs) => video.canPlayType(mimeOf(codecs)) !== '',
  };
}
