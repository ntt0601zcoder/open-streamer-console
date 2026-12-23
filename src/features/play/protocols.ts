import { chooseEngine, codecsOk, noEngineText, type PlayType, type Support } from './choose';
import { codecName, entriesOf, familyOf, type Served, videoOf } from './codecs';
import { type Endpoints, KIND_LABEL, type OutputName, type PlayKind } from './urls';

/**
 * The play panel's Protocol choice (issue open-streamer#61): what a stream
 * serves, as tabs. Live tabs play in the page; the DVR tab plays the
 * recording there; an external one gives its URL for ffplay or VLC.
 */

export type ProtocolId =
  | 'hls-fmp4'
  | 'hls-ts'
  | 'dash'
  | 'httpts'
  | 'dvr'
  | 'rtmp'
  | 'rtmps'
  | 'rtsp'
  | 'rtsps'
  | 'srt';

export interface Protocol {
  id: ProtocolId;
  label: string;
  kind: 'live' | 'dvr' | 'external';
  /** What a live tab's source is. */
  type?: PlayType;
}

/** A kind that plays in the page. */
export type LiveId = 'hls-fmp4' | 'hls-ts' | 'dash' | 'httpts';

/** The kinds that play in the page, in the order offered: the CMAF master first (ABR, languages). */
export const LIVE: readonly { id: LiveId; output: OutputName; type: PlayType }[] = [
  { id: 'hls-fmp4', output: 'hls', type: 'hls' },
  { id: 'hls-ts', output: 'hls', type: 'hls' },
  { id: 'dash', output: 'dash', type: 'dash' },
  { id: 'httpts', output: 'httpts', type: 'httpts' },
];

/** The kinds an external player plays, each with its output and the listener it needs. */
const EXTERNAL: readonly { id: PlayKind & ProtocolId; output: OutputName; listener: keyof Endpoints }[] = [
  { id: 'rtmp', output: 'rtmp', listener: 'rtmp' },
  { id: 'rtmps', output: 'rtmp', listener: 'rtmps' },
  { id: 'rtsp', output: 'rtsp', listener: 'rtsp' },
  { id: 'rtsps', output: 'rtsp', listener: 'rtsps' },
  { id: 'srt', output: 'srt', listener: 'srt' },
];

/**
 * Whether this browser can play kind id of a served name, by codec. A
 * variant whose codecs nothing says passes every rule.
 * - HLS (fMP4) and DASH: one variant it decodes is enough, since the
 *   engines skip the others.
 * - HLS (TS): the server leaves AV1 out of its playlist, and hls.js plays
 *   no H.265 in TS, so every other variant must be H.264 (or sound only),
 *   and the browser must decode one of them.
 * - HTTP-TS is the first variant alone: H.264 or H.265 where the browser
 *   decodes it, or sound only; never AV1.
 * A codec that is none of the three is not judged.
 */
export function codecPlays(id: LiveId, served: Served | null, support: Support): boolean {
  if (served === null) return true;
  const known = served.variants.map((v) => v.codecs);
  const family = (codecs: string) => {
    const video = videoOf(codecs);
    return video === null ? null : familyOf(video);
  };
  switch (id) {
    case 'hls-fmp4':
    case 'dash':
      return known.some((c) => c === null || codecsOk(support, c));
    case 'hls-ts': {
      const listed = known.filter((c) => c === null || family(c) !== 'av1');
      return (
        listed.every((c) => c === null || family(c) !== 'h265') &&
        listed.some((c) => c === null || family(c) !== 'h264' || codecsOk(support, c))
      );
    }
    case 'httpts': {
      const first = known[0] ?? null;
      if (first === null) return true;
      const f = family(first);
      return f === 'h264' || f === 'h265' ? codecsOk(support, first) : f !== 'av1';
    }
  }
}

/**
 * Why kind id of a served name does not play in this browser, or null when
 * it does: no engine for it, or codecs it cannot decode, each named once
 * (for HTTP-TS the first variant's alone, which is all it carries).
 */
export function liveBlockedText(o: {
  id: LiveId;
  served: Served | null;
  support: Support;
  needsToken: boolean;
}): string | null {
  const type = LIVE.find((l) => l.id === o.id)?.type ?? 'hls';
  if (chooseEngine({ type, needsToken: o.needsToken, ...o.support }) === 'none')
    return noEngineText(type, o.needsToken);
  if (codecPlays(o.id, o.served, o.support)) return null;
  const refused = (o.served?.variants ?? [])
    .slice(0, o.id === 'httpts' ? 1 : undefined)
    .flatMap((v) => entriesOf(v.codecs ?? ''))
    .filter((c) => !codecsOk(o.support, c));
  return noEngineText(type, o.needsToken, [...new Set(refused.map(codecName))]);
}

/**
 * The tabs for a stream, in order: each live kind whose output is on and
 * that this browser has an engine and the codecs for (served: what the
 * name played carries; null when nothing says), then DVR when dvr is true
 * (its tab says itself why it can't play), then each external kind whose
 * output is on and whose listener is bound.
 */
export function protocolsFor(o: {
  outputs: OutputName[];
  endpoints: Endpoints;
  support: Support;
  needsToken: boolean;
  dvr: boolean;
  served: Served | null;
}): Protocol[] {
  const out: Protocol[] = [];
  for (const l of LIVE) {
    if (!o.outputs.includes(l.output)) continue;
    if (liveBlockedText({ id: l.id, served: o.served, support: o.support, needsToken: o.needsToken }) !== null)
      continue;
    out.push({ id: l.id, label: KIND_LABEL[l.id], kind: 'live', type: l.type });
  }
  if (o.dvr) out.push({ id: 'dvr', label: 'DVR', kind: 'dvr' });
  for (const e of EXTERNAL) {
    if (o.outputs.includes(e.output) && o.endpoints[e.listener] !== undefined)
      out.push({ id: e.id, label: KIND_LABEL[e.id], kind: 'external' });
  }
  return out;
}

/** The tab chosen first: the first live one, else DVR, else the first external one. */
export function defaultProtocol(list: Protocol[]): ProtocolId | undefined {
  return (list.find((p) => p.kind === 'live') ?? list.find((p) => p.kind === 'dvr') ?? list[0])?.id;
}
