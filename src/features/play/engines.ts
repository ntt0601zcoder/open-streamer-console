import type Mpegts from 'mpegts.js';
import { bufferEdge, liveEdge } from './live';

/**
 * hls.js, dash.js and mpegts.js behind one shape (R-CN20). Each loads
 * lazily, so the players stay out of the entry chunk (R-CN14), gets the
 * URL in memory only, and attaches a MediaSource whose blob: URL is all
 * the <video> ever holds (R-CN9). None logs: hls.js runs with debug false,
 * dash.js at LOG_LEVEL_NONE, and mpegts.js with every log level off. Their
 * messages pass through redactText in Player before anyone sees them.
 */

/** Stops a player: its loaders, its MediaSource and its object URL. Idempotent. */
export type Stop = () => void;
/**
 * Reports an engine that stopped on an error. retry is false when trying
 * again can't help (the server refused the stream: HTTP 401 or 403); a
 * lost connection, a missing playlist or a decode error may pass. status
 * is the HTTP status the server answered, when one is known.
 */
export type Fail = (message: string, retry?: boolean, status?: number) => void;

/**
 * Where an engine plays a live source: how many seconds behind the live edge
 * it keeps itself, and how to go back there. It never goes past the media
 * that the source has: right at the edge there is nothing to play until the
 * next segment comes.
 */
export interface LivePoint {
  delay: number;
  go(): void;
}

/**
 * A running engine: how to stop it, the wall-clock time it is playing
 * where its source says, the height of the level it picks by itself from a
 * master with several (hls.js only), else null, and its live point, null
 * while it knows none (before its first playlist, a recording, once it has
 * stopped).
 */
export interface Handle {
  stop: Stop;
  playingDate(): Date | null;
  autoLevel(): number | null;
  live(): LivePoint | null;
}

const none = () => null;
const stopped: Handle = { stop: () => {}, playingDate: none, autoLevel: none, live: none };

/** Whether an HTTP status says the server refused: retrying can't help. */
export const refused = (code: number | undefined): code is 401 | 403 => code === 401 || code === 403;

/** An HTTP status, or undefined for what the libraries give without one (0, -1 or nothing). */
const statusOf = (code: number | undefined) => (code !== undefined && code > 0 ? code : undefined);

interface HlsErrorData {
  fatal: boolean;
  type: string;
  details: string;
  response?: { code?: number };
}

const DECODE_FAILED = "The browser couldn't decode this stream.";
/** What a 403 says when nothing more is known. */
export const REFUSED = 'The media server refused this stream (HTTP 403).';

/** hls.js and mpegts.js detail codes in words; a code with none stays as it is. */
const DETAIL_WORDS: Record<string, string> = {
  manifestLoadError: "its playlist didn't arrive",
  manifestLoadTimeOut: "its playlist didn't arrive",
  manifestParsingError: "its playlist couldn't be read",
  levelLoadError: "a rendition's playlist didn't arrive",
  levelLoadTimeOut: "a rendition's playlist didn't arrive",
  levelEmptyError: "a rendition's playlist is empty",
  fragLoadError: "a segment didn't arrive",
  fragLoadTimeOut: "a segment didn't arrive",
  Exception: 'the connection failed',
  ConnectingTimeout: 'the connection timed out',
  EarlyEof: 'the connection closed early',
  UnrecoverableEarlyEof: 'the connection closed early',
};

/** What a load failure tells the user: the HTTP status if there is one, else its detail in words. */
function loadMessage(code: number | undefined, detail: string): string {
  if (code === 403) return REFUSED;
  if (code !== undefined && code > 0) return `The stream couldn't be loaded (HTTP ${code}).`;
  const words = Object.hasOwn(DETAIL_WORDS, detail) ? DETAIL_WORDS[detail] : undefined;
  return words === undefined
    ? `The stream couldn't be loaded (${detail}).`
    : `The stream couldn't be loaded: ${words}.`;
}

/** What a fatal hls.js error tells the user; no URL is in it. */
export function hlsMessage(d: HlsErrorData, mediaError: string): string {
  if (d.type === mediaError) return DECODE_FAILED;
  return loadMessage(d.response?.code, d.details);
}

/**
 * Plays url on video with hls.js. Its transmuxing runs in hls.js's own
 * worker file, served from this origin (worker-src 'self'). A media error
 * is recovered once; any other fatal error stops the player and calls fail,
 * which may retry unless the server refused the stream.
 */
export async function startHls(video: HTMLVideoElement, url: string, fail: Fail, signal: AbortSignal): Promise<Handle> {
  const [{ default: Hls }, { default: workerPath }] = await Promise.all([
    import('hls.js'),
    import('hls.js/dist/hls.worker.js?url'),
  ]);
  if (signal.aborted) return stopped;
  const hls = new Hls({ debug: false, enableWorker: true, workerPath, preferManagedMediaSource: true });
  let done = false;
  let recovered = false;
  const stop = () => {
    if (done) return;
    done = true;
    hls.destroy();
  };
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (!data.fatal || done) return;
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
      recovered = true;
      hls.recoverMediaError();
      return;
    }
    stop();
    const code = data.response?.code;
    fail(hlsMessage(data, Hls.ErrorTypes.MEDIA_ERROR), !refused(code), statusOf(code));
  });
  hls.loadSource(url);
  hls.attachMedia(video);
  return {
    stop,
    playingDate: () => hls.playingDate,
    autoLevel: () => {
      if (!hls.autoLevelEnabled || hls.levels.length < 2) return null;
      return hls.levels[hls.currentLevel]?.height ?? null;
    },
    live: () => {
      const delay = done ? null : hls.targetLatency;
      const at = done ? null : hls.liveSyncPosition;
      if (delay === null || at === null) return null;
      return {
        delay,
        go: () => {
          video.currentTime = at;
        },
      };
    },
  };
}

interface DashErrorEvent {
  error?: { message?: unknown; data?: { response?: { status?: unknown } } | null } | string;
}

/**
 * What a dash.js error tells the user, whether a retry may help, and the
 * HTTP status: a download failure carries the response's (403 is a refusal,
 * as for hls.js); anything else says what dash.js said, redacted later.
 */
export function dashFailure(e: DashErrorEvent): { message: string; retry: boolean; status?: number } {
  const err = e.error;
  if (typeof err === 'object' && err !== null) {
    const status = err.data?.response?.status;
    if (typeof status === 'number' && status > 0)
      return { message: loadMessage(status, ''), retry: !refused(status), status };
  }
  const m = typeof err === 'string' ? err : err?.message;
  return {
    message: typeof m === 'string' && m !== '' ? `DASH playback failed: ${m}` : 'DASH playback failed.',
    retry: true,
  };
}

/**
 * Plays url on video with dash.js; any error it reports stops the player
 * and calls fail, which may retry unless the server refused the stream.
 *
 * It resolves once dash.js has read its manifest, stopped or failed. Only
 * from then does dash.js hear the video: told to play before, the video sends
 * its play event to no one, and dash.js, which thinks it paused, never reads a
 * live manifest again and runs dry after a few segments.
 */
export async function startDash(
  video: HTMLVideoElement,
  url: string,
  fail: Fail,
  signal: AbortSignal,
): Promise<Handle> {
  const dashjs = await import('dashjs');
  if (signal.aborted) return stopped;
  const player = dashjs.MediaPlayer().create();
  player.updateSettings({
    debug: { logLevel: dashjs.Debug.LOG_LEVEL_NONE },
    // On by default, each keeps dashjs_* keys in localStorage, where only the console's own entries belong.
    streaming: { lastBitrateCachingInfo: { enabled: false }, lastMediaSettingsCachingInfo: { enabled: false } },
  });
  let done = false;
  let settled = () => {};
  const ready = new Promise<void>((resolve) => {
    settled = resolve;
  });
  const stop = () => {
    if (done) return;
    done = true;
    player.destroy();
    settled();
  };
  signal.addEventListener('abort', stop, { once: true });
  player.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => settled());
  player.on(dashjs.MediaPlayer.events.ERROR, (e: DashErrorEvent) => {
    if (done) return;
    stop();
    const { message, retry, status } = dashFailure(e);
    fail(message, retry, status);
  });
  player.initialize(video, url, true);
  await ready;
  return {
    stop,
    playingDate: none,
    autoLevel: none,
    live: () => {
      if (done || !player.isDynamic()) return null;
      // 0 until the manifest is read.
      const delay = player.getTargetLiveDelay();
      return delay > 0 ? { delay, go: () => player.seekToOriginalLive() } : null;
    },
  };
}

/**
 * Turns every mpegts.js log level off. Only the enableAll setter: its
 * applyConfig assigns every field from its argument, so a partial config
 * would wipe the global tag.
 */
export function quietMpegts(m: typeof Mpegts): void {
  m.LoggingControl.enableAll = false;
}

/** What an mpegts.js error tells the user, as hlsMessage does; no URL is in it. */
export function httpTsMessage(type: string, detail: string, info?: { code?: number }): string {
  const code = info?.code;
  if (type === 'MediaError' && !(code !== undefined && code > 0)) return DECODE_FAILED;
  return loadMessage(code, detail);
}

/**
 * Plays an HTTP-TS url on video with mpegts.js, live, chasing the edge
 * (at most 3 s behind). It runs on the page's thread: no worker for
 * transmuxing or MSE (worker-src stays 'self' blob: for hls.js only). Its
 * logging is off before the player exists. Any error it reports stops the
 * player and calls fail.
 */
export async function startHttpTs(
  video: HTMLVideoElement,
  url: string,
  fail: Fail,
  signal: AbortSignal,
): Promise<Handle> {
  // Its main is a UMD bundle, so the module is its default export.
  const { default: mpegts } = await import('mpegts.js');
  quietMpegts(mpegts);
  if (signal.aborted) return stopped;
  const player = mpegts.createPlayer(
    { type: 'mpegts', isLive: true, url },
    {
      enableWorker: false,
      enableWorkerForMSE: false,
      lazyLoad: false,
      liveBufferLatencyChasing: true,
      liveBufferLatencyMaxLatency: 3,
      liveBufferLatencyMinRemain: 0.5,
    },
  );
  let done = false;
  const stop = () => {
    if (done) return;
    done = true;
    player.unload();
    player.detachMediaElement();
    player.destroy();
  };
  player.on(mpegts.Events.ERROR, (type: string, detail: string, info?: { code?: number }) => {
    if (done) return;
    stop();
    fail(httpTsMessage(type, detail, info), !refused(info?.code), statusOf(info?.code));
  });
  player.attachMediaElement(video);
  player.load();
  return {
    stop,
    playingDate: none,
    autoLevel: none,
    // It asks for no segments: what it holds is all there is, and it plays to the end of that.
    live: () => {
      const at = done ? null : bufferEdge(video.buffered);
      if (at === null) return null;
      return {
        delay: 0,
        go: () => {
          video.currentTime = at;
        },
      };
    },
  };
}

/** The most a browser's own HLS player is taken to keep behind the edge: three of the longest segments (10 s) and one more. */
const NATIVE_DELAY_MAX = 40;

/**
 * Plays url as the browser's own HLS player does, with no library. It says
 * nothing of where it plays live, so its live point is the delay that it
 * started with: read with its metadata, and again at its first timeupdate,
 * when it may have moved to its live position. The smaller counts, and at
 * most NATIVE_DELAY_MAX, so a video that waited for Play does not take the
 * wait for its delay. fail is told of any error of video's.
 */
export function startNative(video: HTMLVideoElement, url: string, fail: () => void): Handle {
  let delay: number | null = null;
  const measure = () => {
    const edge = liveEdge(video);
    if (edge === null) return;
    delay = Math.min(delay ?? NATIVE_DELAY_MAX, Math.max(0, edge - video.currentTime));
  };
  const onTime = () => {
    measure();
    if (delay !== null) video.removeEventListener('timeupdate', onTime);
  };
  video.addEventListener('loadedmetadata', measure, { once: true });
  video.addEventListener('timeupdate', onTime);
  video.addEventListener('error', fail);
  video.src = url;
  return {
    stop: () => {
      video.removeEventListener('loadedmetadata', measure);
      video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('error', fail);
      video.removeAttribute('src');
      video.load();
    },
    playingDate: none,
    autoLevel: none,
    live: () => {
      const edge = liveEdge(video);
      if (delay === null || edge === null) return null;
      const at = edge - delay;
      return {
        delay,
        go: () => {
          video.currentTime = at;
        },
      };
    },
  };
}
