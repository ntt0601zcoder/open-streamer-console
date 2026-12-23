import { chooseEngine, type PlayType, type Support } from '../play/choose';
import { servedCodecs } from '../play/codecs';
import { codecPlays, type LiveId, liveBlockedText } from '../play/protocols';
import { type Endpoints, playUrls } from '../play/urls';
import type { StreamRow } from './rows';
import { type PolicyStreams, policyOfRow } from './usePolicyStreams';

/**
 * The Streams grid's live previews (2026-12-20): which cards may play and
 * from where. Only an open stream (no play_auth, no playback policy) that
 * is running plays, muted, from a URL with no token: a card never mints one.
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
  return r.status?.outputs.play_auth === true;
}

/**
 * The kinds a preview tries, in order: HTTP-TS starts at the live edge
 * with the smallest engine, then the CMAF master, HLS (TS) and DASH.
 */
const ORDER: readonly { kind: LiveId; type: PlayType }[] = [
  { kind: 'httpts', type: 'httpts' },
  { kind: 'hls-fmp4', type: 'hls' },
  { kind: 'hls-ts', type: 'hls' },
  { kind: 'dash', type: 'dash' },
];

/** What a card plays, or why a stream that could play is left alone; null with nothing to play. */
export type PreviewSource =
  | { type: PlayType; url: string }
  | { skip: 'token' | 'policy' | 'codec'; title?: string }
  | null;

/** The badge's title while policies exist and who they name is unknown. */
export const UNKNOWN_POLICIES = 'Playback policies decide who may play here: open the stream to play it.';

/**
 * What r's card plays: the first kind of ORDER that it serves, that this
 * browser has an engine and the codecs for and whose URL the page may
 * fetch, under its first served name. When only the codecs are in the way,
 * the skip names them. Null for a protected stream, one not running, one
 * with no status, and one with nothing the page can play.
 *
 * A stream under a playback policy is skipped, whatever the policy says: a
 * token would have to be minted, and any other rule may refuse this page,
 * which would count a refusal and send session.refused at every hover.
 * With policies null (they exist, and who they name is unknown) every
 * stream is.
 */
export function previewSource(
  r: StreamRow,
  o: { host: string; endpoints: Endpoints; pageHttps: boolean; support: Support; policies: PolicyStreams | null },
): PreviewSource {
  if (r.status === undefined || r.state !== 'running' || isProtected(r)) return null;
  const src = firstPlayable(r, o);
  if (src === null) return null;
  const policy = o.policies === null ? undefined : policyOfRow(o.policies, r);
  if (policy?.require_token === true) return { skip: 'token' };
  // Opening the stream would not play it either, so this comes before a policy that may refuse.
  if ('skip' in src) return src;
  if (o.policies === null) return { skip: 'policy', title: UNKNOWN_POLICIES };
  if (policy === undefined) return src;
  return {
    skip: 'policy',
    title: `Its playback policy ${policy.code} decides who may play: open the stream to play it.`,
  };
}

/** The first kind of ORDER that r serves and this page can play; the codec skip when only codecs rule out every one; null with none. */
function firstPlayable(
  r: StreamRow,
  o: { host: string; endpoints: Endpoints; pageHttps: boolean; support: Support },
): { type: PlayType; url: string } | { skip: 'codec'; title: string } | null {
  const served = servedCodecs(r.status)[0] ?? null;
  let cannot: LiveId | null = null;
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
    if (codecPlays(k.kind, served, o.support)) return { type: k.type, url: u.url };
    cannot ??= k.kind;
  }
  if (cannot === null) return null;
  const title = liveBlockedText({ id: cannot, served, support: o.support, needsToken: false });
  return title === null ? null : { skip: 'codec', title };
}
