import type { components } from '../../api/schema';
import { cleartext } from '../../api/session';

/**
 * Play, publish and DVR URLs (R-CN10, R-SE5): the media host plus the
 * bound ports and apps of /me's endpoints. They are wrong behind a reverse
 * proxy or when a listener binds another interface than the API; the
 * server's README states that limit.
 */

export type Endpoints = components['schemas']['Endpoints'];

export type PlayKind = 'hls-ts' | 'hls-fmp4' | 'dash' | 'httpts' | 'rtmp' | 'rtmps' | 'rtsp' | 'rtsps' | 'srt';
export type PublishKind = 'rtmp' | 'rtmps' | 'srt' | 'rtsp' | 'rtsps';

/** A stream's output switches, as Outputs names them. */
export type OutputName = 'hls' | 'dash' | 'httpts' | 'rtmp' | 'rtsp' | 'srt';
export const ALL_OUTPUTS: readonly OutputName[] = ['hls', 'dash', 'httpts', 'rtmp', 'rtsp', 'srt'];

export const KIND_LABEL: Record<PlayKind, string> = {
  'hls-ts': 'HLS (TS)',
  'hls-fmp4': 'HLS (fMP4)',
  dash: 'DASH',
  httpts: 'HTTP-TS',
  rtmp: 'RTMP',
  rtmps: 'RTMPS',
  rtsp: 'RTSP',
  rtsps: 'RTSPS',
  srt: 'SRT',
};

/** Why a browser on an https page can't fetch a cleartext media URL. */
export const HTTPS_MISSING = "This server's media listener has no HTTPS (server.http.tls_listen).";

/** The server's default app, for an endpoints document that leaves one out. */
const DEFAULT_APP = 'live';

/** The outputs of a stream's Outputs that are on, in ALL_OUTPUTS' order. */
export function servedOutputs(o: object | undefined): OutputName[] {
  const r = (o ?? {}) as Record<string, unknown>;
  return ALL_OUTPUTS.filter((k) => r[k] === true);
}

/**
 * The host media URLs use: the server URL's hostname, or the page's own
 * for the server that serves the console (and for a URL that cannot be read).
 */
export function mediaHost(server: { url: string; sameOrigin: boolean }): string {
  if (server.sameOrigin) return location.hostname;
  try {
    return new URL(server.url).hostname;
  } catch {
    return location.hostname;
  }
}

/** host as a URL authority's host: an IPv6 literal in brackets. */
function hostPart(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

const seg = encodeURIComponent;

/**
 * The HTTP origin media is fetched from. An https page takes the HTTPS
 * listener when there is one; otherwise the HTTP listener, which the
 * browser refuses as mixed content unless the host is loopback, so it
 * carries blockedReason. An http page prefers HTTP.
 */
function httpOrigin(
  host: string,
  ep: Endpoints,
  pageHttps: boolean,
): { origin: string; blockedReason?: string } | null {
  const h = hostPart(host);
  const tls = ep.https === undefined ? null : `https://${h}:${ep.https}`;
  const clear = ep.http === undefined ? null : `http://${h}:${ep.http}`;
  if (pageHttps) {
    if (tls !== null) return { origin: tls };
    if (clear === null) return null;
    return cleartext(clear) ? { origin: clear, blockedReason: HTTPS_MISSING } : { origin: clear };
  }
  const origin = clear ?? tls;
  return origin === null ? null : { origin };
}

const tokenQuery = (token: string | undefined, sep: '?' | '&' = '?') =>
  token === undefined ? '' : `${sep}token=${seg(token)}`;

/**
 * name's play URLs on the outputs served (the switches that are on), in
 * the README's order, each with token in its R-SE5 form when given. A
 * listener that is off gives no URL.
 */
export function playUrls(o: {
  host: string;
  endpoints: Endpoints;
  name: string;
  served: string[];
  token?: string;
  pageHttps: boolean;
}): { kind: PlayKind; url: string; blockedReason?: string }[] {
  const { endpoints: ep, token } = o;
  const h = hostPart(o.host);
  const n = seg(o.name);
  const on = (k: OutputName) => o.served.includes(k);
  const q = tokenQuery(token);
  const out: { kind: PlayKind; url: string; blockedReason?: string }[] = [];
  const http = httpOrigin(o.host, ep, o.pageHttps);
  const add = (kind: PlayKind, path: string) => {
    if (http === null) return;
    const url = `${http.origin}/live/${n}/${path}${q}`;
    out.push(http.blockedReason === undefined ? { kind, url } : { kind, url, blockedReason: http.blockedReason });
  };
  if (on('hls')) {
    add('hls-ts', 'hls/index.m3u8');
    add('hls-fmp4', 'cmaf/master.m3u8');
  }
  if (on('dash')) add('dash', 'cmaf/index.mpd');
  if (on('httpts')) add('httpts', 'stream.ts');
  const rtmpApp = seg(ep.rtmp_app ?? DEFAULT_APP);
  if (on('rtmp') && ep.rtmp !== undefined)
    out.push({ kind: 'rtmp', url: `rtmp://${h}:${ep.rtmp}/${rtmpApp}/${n}${q}` });
  if (on('rtmp') && ep.rtmps !== undefined)
    out.push({ kind: 'rtmps', url: `rtmps://${h}:${ep.rtmps}/${rtmpApp}/${n}${q}` });
  const rtspApp = seg(ep.rtsp_app ?? DEFAULT_APP);
  if (on('rtsp') && ep.rtsp !== undefined)
    out.push({ kind: 'rtsp', url: `rtsp://${h}:${ep.rtsp}/${rtspApp}/${n}${q}` });
  if (on('rtsp') && ep.rtsps !== undefined)
    out.push({ kind: 'rtsps', url: `rtsps://${h}:${ep.rtsps}/${rtspApp}/${n}${q}` });
  if (on('srt') && ep.srt !== undefined) {
    // The token goes in the stream ID's resource (R-SE5): streamid=live/cam1?token=T.
    out.push({ kind: 'srt', url: `srt://${h}:${ep.srt}?streamid=${seg(ep.srt_app ?? DEFAULT_APP)}/${n}${q}` });
  }
  return out;
}

/**
 * Where an encoder publishes name with token: <app>/<name> on each publish
 * listener that is on (a configured stream with a publish:// input). A
 * name a template prefix makes publishes at <prefix>/<segment> instead,
 * which the console cannot tell from the name; the mint result says so.
 */
export function publishUrls(o: {
  host: string;
  endpoints: Endpoints;
  name: string;
  token: string;
}): { kind: PublishKind; url: string }[] {
  const { endpoints: ep } = o;
  const h = hostPart(o.host);
  const n = seg(o.name);
  const q = tokenQuery(o.token);
  const out: { kind: PublishKind; url: string }[] = [];
  const rtmpApp = seg(ep.rtmp_app ?? DEFAULT_APP);
  const rtspApp = seg(ep.rtsp_app ?? DEFAULT_APP);
  if (ep.rtmp !== undefined) out.push({ kind: 'rtmp', url: `rtmp://${h}:${ep.rtmp}/${rtmpApp}/${n}${q}` });
  if (ep.rtmps !== undefined) out.push({ kind: 'rtmps', url: `rtmps://${h}:${ep.rtmps}/${rtmpApp}/${n}${q}` });
  if (ep.srt !== undefined) {
    out.push({ kind: 'srt', url: `srt://${h}:${ep.srt}?streamid=publish:${seg(ep.srt_app ?? DEFAULT_APP)}/${n}${q}` });
  }
  if (ep.rtsp !== undefined) out.push({ kind: 'rtsp', url: `rtsp://${h}:${ep.rtsp}/${rtspApp}/${n}${q}` });
  if (ep.rtsps !== undefined) out.push({ kind: 'rtsps', url: `rtsps://${h}:${ep.rtsps}/${rtspApp}/${n}${q}` });
  return out;
}

/**
 * The HLS playlist of a DVR range: /dvr/<name>/index.m3u8?from=&dur=, in
 * whole seconds, with token last. Empty when the server has no HTTP media
 * listener.
 */
export function dvrUrl(o: {
  host: string;
  endpoints: Endpoints;
  name: string;
  from: number;
  dur: number;
  token?: string;
  pageHttps: boolean;
}): string {
  const http = httpOrigin(o.host, o.endpoints, o.pageHttps);
  if (http === null) return '';
  const from = Math.floor(o.from);
  const dur = Math.max(1, Math.floor(o.dur));
  return `${http.origin}/dvr/${seg(o.name)}/index.m3u8?from=${from}&dur=${dur}${tokenQuery(o.token, '&')}`;
}
