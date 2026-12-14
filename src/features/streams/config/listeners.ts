import type { Endpoints, OutputName } from '../../play/urls';

/** One line under each output: what it is and what plays it. */
export const OUTPUT_HINT: Record<OutputName, string> = {
  hls: 'HTTP Live Streaming: plays in every browser.',
  dash: 'MPEG-DASH: plays in browsers with Media Source Extensions.',
  httpts: 'MPEG-TS over HTTP: low delay, for ffplay, VLC or the in-page player.',
  rtmp: 'RTMP play, for an external player.',
  rtsp: 'RTSP play, for an external player.',
  srt: 'SRT play, for an external player.',
};

/**
 * Appended to a gap of RTMP, RTSP or SRT: the server's own check
 * (internal/stream/env.go, Check) refuses an enabled stream with one of
 * those outputs on and its listener off. HTTP outputs are only warned about.
 */
export const LISTENER_REFUSED = 'An enabled stream with this output on is refused until the listener is set.';

/**
 * Why output can't be played from this server, from /me's endpoints: the
 * listener it needs is off. The text names the config keys as the server's
 * check does, and never an address. null when a listener is there.
 */
export function listenerGap(output: OutputName, endpoints: Endpoints): string | null {
  switch (output) {
    case 'hls':
    case 'dash':
    case 'httpts':
      return endpoints.http === undefined && endpoints.https === undefined
        ? 'No HTTP or HTTPS media listener on this server (server.http.listen or server.http.tls_listen).'
        : null;
    case 'rtmp':
      return endpoints.rtmp === undefined && endpoints.rtmps === undefined
        ? 'No RTMP or RTMPS listener on this server (server.rtmp.listen or server.rtmp.tls_listen).'
        : null;
    case 'rtsp':
      return endpoints.rtsp === undefined && endpoints.rtsps === undefined
        ? 'No RTSP or RTSPS listener on this server (server.rtsp.listen or server.rtsp.tls_listen).'
        : null;
    case 'srt':
      return endpoints.srt === undefined ? 'No SRT listener on this server (server.srt.listen).' : null;
  }
}
