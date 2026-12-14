import { chooseEngine, type PlayType, type Support } from './choose';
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

/** The kinds that play in the page, in the order offered: the CMAF master first (ABR, languages). */
export const LIVE: readonly { id: PlayKind & ProtocolId; output: OutputName; type: PlayType }[] = [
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
 * The tabs for a stream, in order: each live kind whose output is on and
 * that this browser has an engine for, then DVR when dvr is true, then
 * each external kind whose output is on and whose listener is bound.
 */
export function protocolsFor(o: {
  outputs: OutputName[];
  endpoints: Endpoints;
  support: Support;
  needsToken: boolean;
  dvr: boolean;
}): Protocol[] {
  const out: Protocol[] = [];
  for (const l of LIVE) {
    if (!o.outputs.includes(l.output)) continue;
    if (chooseEngine({ type: l.type, needsToken: o.needsToken, ...o.support }) === 'none') continue;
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
