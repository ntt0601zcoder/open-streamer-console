import { chooseEngine, type PlayType, type Support } from '../play/choose';
import { type Endpoints, type PlayKind, playUrls } from '../play/urls';
import type { StreamRow } from './rows';

/**
 * The Streams grid's live previews (2026-12-20): which cards may play and
 * from where. Only an open stream (no play_auth) that is running plays,
 * muted, from a URL with no token: a card never mints one.
 */

/** A pointer that hovers: a mouse or a trackpad, not a touch screen. */
export const CAN_HOVER = '(hover: hover) and (pointer: fine)';
export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** hover: a card plays while pointed at or focused; button: only after its Preview button is pressed. */
export type PreviewMode = 'hover' | 'button';

/**
 * hover with Autoplay previews on, a pointer that hovers (not a touch
 * screen) and no request for reduced motion; else button, so nothing
 * moves until asked.
 */
export function previewMode(o: { autoplay: boolean; canHover: boolean; reducedMotion: boolean }): PreviewMode {
  return o.autoplay && o.canHover && !o.reducedMotion ? 'hover' : 'button';
}

/** Whether the stream's outputs need a play token (its status's play_auth). */
export function isProtected(r: StreamRow): boolean {
  return (r.status?.outputs as { play_auth?: boolean } | undefined)?.play_auth === true;
}

/**
 * The kinds a preview tries, in order: HTTP-TS starts at the live edge
 * with the smallest engine, then the CMAF master, HLS (TS) and DASH.
 */
const ORDER: readonly { kind: PlayKind; type: PlayType }[] = [
  { kind: 'httpts', type: 'httpts' },
  { kind: 'hls-fmp4', type: 'hls' },
  { kind: 'hls-ts', type: 'hls' },
  { kind: 'dash', type: 'dash' },
];

/**
 * What r's card plays: the first kind of ORDER that it serves, that this
 * browser has an engine for and whose URL the page may fetch, under its
 * first served name. Null for a protected stream, one not running, one
 * with no status, and one with nothing the page can play.
 */
export function previewSource(
  r: StreamRow,
  o: { host: string; endpoints: Endpoints; pageHttps: boolean; support: Support },
): { type: PlayType; url: string } | null {
  if (r.status === undefined || r.state !== 'running' || isProtected(r)) return null;
  const urls = playUrls({
    host: o.host,
    endpoints: o.endpoints,
    name: r.served[0] ?? r.name,
    served: r.outputs,
    pageHttps: o.pageHttps,
  });
  for (const k of ORDER) {
    const u = urls.find((x) => x.kind === k.kind);
    if (u === undefined || u.blockedReason !== undefined) continue;
    if (chooseEngine({ type: k.type, needsToken: false, ...o.support }) === 'none') continue;
    return { type: k.type, url: u.url };
  }
  return null;
}
