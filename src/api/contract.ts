import { ApiError } from './client';
import type { components } from './schema';

/**
 * Server v2.0.1's API, written by hand from its two plans until the merged
 * server's OpenAPI regenerates schema.ts (Task 16), when each type here
 * becomes an alias of the schema's. Section letters cite the API plan's
 * contract (2026-12-14-v2.0.1-apis.md, A to G), D numbers the rendition
 * amendment's decisions (2026-12-16-v2.0.1-rendition-amendment.md).
 *
 * Every new field a status carries is optional, so a v2.0.0 server's
 * answers fit these types too (the older-server rule).
 */

type S = components['schemas'];

/** A: an input's state in input_stats. */
export type InputState = 'active' | 'standby' | 'opening' | 'backoff' | 'idle';

/** A: one of an input's last errors, scrubbed and cut by the server. */
export interface InputError {
  at: string;
  message: string;
}

/** A: an SRT or RTSP input's packet counts since its connection opened. */
export interface PacketLoss {
  lost: number;
  received: number;
}

/** A: one input's statistics, in inputs order. */
export interface InputStat {
  index: number;
  state: InputState;
  bitrate_kbps: number;
  errors: InputError[];
  packet_loss?: PacketLoss;
}

/** A and D10: a source or rendition track with its measured numbers and RFC 6381 codecs string. */
export type TrackStat = S['StatusTrack'] & {
  bitrate_kbps?: number;
  width?: number;
  height?: number;
  fps?: number;
  channels?: number;
  sample_rate?: number;
  codecs?: string;
};

/** A and D10: one rung of the running generation's ladder. */
export interface RenditionStat {
  name: string;
  label: string;
  target_bitrate_kbps?: number;
  bitrate_kbps: number;
  fps?: number;
  speed: number | null;
  restarts: number;
  tracks: TrackStat[];
  codecs?: string;
}

/** D6: the transcoder's state, with the NVENC B-frame cap count. */
export type TranscoderStat = S['StatusTranscoder'] & { bframes_capped?: number };

/**
 * A and B: a stream's state. input_stats and pinned_input are optional: a
 * v2.0.0 server omits them (the older-server rule).
 */
export type Status = Omit<S['Status'], 'tracks' | 'transcoder'> & {
  tracks: TrackStat[];
  transcoder?: TranscoderStat;
  input_stats?: InputStat[];
  renditions?: RenditionStat[];
  pinned_input?: number;
};

/** A: the state of every stream. */
export interface StatusList {
  streams: Status[];
}

/** D6: a rendition's video codec. */
export type Codec = 'h264' | 'h265' | 'av1';

/** D6: a rendition's encoder; empty is the codec's software encoder. */
export type Encoder = '' | 'x264' | 'x265' | 'svtav1' | 'nvenc';

/** D1: how a rendition fits the source into its size. */
export type ResizeMode = '' | 'pad' | 'crop' | 'stretch' | 'fit';

/** D1, D2, D4 and D6: a rung with its size, resize mode, frame rate, profile, level, codec and encoder. */
export type Rendition = Omit<S['Rendition'], 'encoder'> & {
  encoder?: Encoder;
  codec?: '' | Codec;
  width?: number;
  resize_mode?: ResizeMode;
  framerate?: string;
  profile?: string;
  level?: string;
};

/** D5: the ladder's deinterlace mode. */
export type Deinterlace = '' | 'auto' | 'tff' | 'bff' | 'progressive';

/** D3 and D5: the keyframe interval and deinterlace mode every encoded rung shares. */
export interface TranscodeVideo {
  deinterlace?: Deinterlace;
  keyframe_interval_sec?: number;
}

/** D1 to D6: a stream's ladder, with the video block. */
export type Transcode = Omit<S['Transcode'], 'renditions'> & { renditions?: Rendition[]; video?: TranscodeVideo };

/** C and D1 to D6: a stream's document, with its playback policy. */
export type Stream = Omit<S['Stream'], 'transcode'> & { transcode?: Transcode; playback_policy?: string };

/** C: a playback policy; token_secret is write-only, answered as the mask xxxxx when set. */
export interface Policy {
  code: string;
  name?: string;
  description?: string;
  require_token?: boolean;
  token_secret?: string;
  allow_ips?: string[];
  deny_ips?: string[];
  allow_countries?: string[];
  deny_countries?: string[];
  allow_user_agents?: string[];
  deny_user_agents?: string[];
  allowed_domains?: string[];
}

/** C: GET /api/v1/policies, by code, secrets masked. */
export interface PolicyList {
  policies: Policy[];
}

/** C: the answer to PUT /api/v1/policies/{code}. */
export interface PolicyPut {
  policy: Policy;
  applied: 'created' | 'updated' | 'unchanged';
}

/** G: the reasons a policy's refusals are counted under, in the contract's order. */
export const REFUSAL_REASONS = [
  'ip_denied',
  'ip_not_allowed',
  'country_denied',
  'country_not_allowed',
  'user_agent_denied',
  'user_agent_not_allowed',
  'domain_not_allowed',
  'geoip_unavailable',
  'missing',
  'invalid',
  'expired',
] as const;

/** G: one of REFUSAL_REASONS. */
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** C: GET /api/v1/policies/{code}/status: who names the policy, and its refusals by reason. */
export interface PolicyStatus {
  code: string;
  streams: string[];
  templates: string[];
  refused: Record<RefusalReason, number>;
}

/** B: the answer to POST /api/v1/streams/{name}/inputs/{index}/activate. */
export interface ActivateResult {
  stream: string;
  input: number;
  state: 'active' | 'switching';
  pinned_input: number;
}

/** E: why input.switched happened. */
export type SwitchReason = 'failover' | 'failback' | 'manual' | 'edit';

/** C: which kind of token admitted a session. */
export type TokenKind = 'server' | 'policy';

/** C: a live session, with the kind of its token. */
export type Session = S['Session'] & { token_kind?: TokenKind };

/** C: the live sessions. */
export type SessionList = Omit<S['SessionList'], 'sessions'> & { sessions: Session[] };

/** Whether err is a v2.0.0 server's answer to a route it lacks: a 404 that is not the JSON error document. */
export function routeMissing(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404 && err.code === 'http_404';
}
