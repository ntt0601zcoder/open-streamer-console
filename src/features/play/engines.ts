/**
 * hls.js and dash.js behind one shape (R-CN20). Each loads lazily, so the
 * players stay out of the entry chunk (R-CN14), gets the URL in memory
 * only, and attaches a MediaSource whose blob: URL is all the <video>
 * ever holds (R-CN9). Neither logs: hls.js runs with debug false, dash.js
 * at LOG_LEVEL_NONE. Their messages pass through redactText in Player
 * before anyone sees them.
 */

/** Stops a player: its loaders, its MediaSource and its object URL. Idempotent. */
export type Stop = () => void;
export type Fail = (message: string) => void;

const noop: Stop = () => {};

interface HlsErrorData {
  fatal: boolean;
  type: string;
  details: string;
  response?: { code?: number };
}

/** What a fatal hls.js error tells the user; no URL is in it. */
export function hlsMessage(d: HlsErrorData, mediaError: string): string {
  const code = d.response?.code;
  if (d.type === mediaError) return `The browser couldn't decode this stream (${d.details}).`;
  if (code === 403) return 'The media server refused this stream (HTTP 403).';
  if (code !== undefined && code > 0) return `The stream couldn't be loaded (HTTP ${code}).`;
  return `The stream couldn't be loaded (${d.details}).`;
}

/**
 * Plays url on video with hls.js. Its transmuxing runs in hls.js's own
 * worker file, served from this origin (worker-src 'self'). A media error
 * is recovered once; any other fatal error stops the player and calls fail.
 */
export async function startHls(video: HTMLVideoElement, url: string, fail: Fail, signal: AbortSignal): Promise<Stop> {
  const [{ default: Hls }, { default: workerPath }] = await Promise.all([
    import('hls.js'),
    import('hls.js/dist/hls.worker.js?url'),
  ]);
  if (signal.aborted) return noop;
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
    fail(hlsMessage(data, Hls.ErrorTypes.MEDIA_ERROR));
  });
  hls.loadSource(url);
  hls.attachMedia(video);
  return stop;
}

/** Plays url on video with dash.js; any error it reports stops the player and calls fail. */
export async function startDash(video: HTMLVideoElement, url: string, fail: Fail, signal: AbortSignal): Promise<Stop> {
  const dashjs = await import('dashjs');
  if (signal.aborted) return noop;
  const player = dashjs.MediaPlayer().create();
  player.updateSettings({ debug: { logLevel: dashjs.Debug.LOG_LEVEL_NONE } });
  let done = false;
  const stop = () => {
    if (done) return;
    done = true;
    player.destroy();
  };
  player.on(dashjs.MediaPlayer.events.ERROR, (e: { error?: { message?: unknown } | string }) => {
    if (done) return;
    stop();
    const m = typeof e.error === 'string' ? e.error : e.error?.message;
    fail(typeof m === 'string' && m !== '' ? `DASH playback failed: ${m}` : 'DASH playback failed.');
  });
  player.initialize(video, url, true);
  return stop;
}
