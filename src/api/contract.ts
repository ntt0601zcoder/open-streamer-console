import { ApiError } from './client';
import type { components, paths } from './schema';

/**
 * The API's types, as aliases of schema.ts (generated from the server's
 * OpenAPI, R-CN14). A field that every v2.0.1 answer carries and a v2.0.0
 * server omits is optional here, though the schema requires it (the
 * older-server rule); the alias says which. Section letters cite the API
 * plan's contract (2026-12-14-v2.0.1-apis.md, A to G), D numbers the
 * rendition amendment's decisions (2026-12-16-v2.0.1-rendition-amendment.md).
 * N numbers are the settings v2.0.1 gained last: their fields are written
 * by hand beside the alias, so they read the same before and after the
 * copy of api/openapi.json that holds them.
 */

type S = components['schemas'];

/** T with its fields K optional: a v2.0.0 server omits them. */
type Newer<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

/** A: one input's statistics, in inputs order. */
export type InputStat = S['StatusInput'];

/** A: an input's state in input_stats. */
export type InputState = InputStat['state'];

/** A: one of an input's last errors, scrubbed and cut by the server. */
export type InputError = S['StatusInputError'];

/** A: an SRT or RTSP input's packet counts since its connection opened. */
export type PacketLoss = S['StatusPacketLoss'];

/** A and D10: a source or rendition track with its measured numbers and RFC 6381 codecs string; bitrate_kbps is optional. */
export type TrackStat = Newer<S['StatusTrack'], 'bitrate_kbps'>;

/** A and D10: one rung of the running generation's ladder. */
export type RenditionStat = S['StatusRendition'];

/** D6: the transcoder's state, with the NVENC B-frame cap count; bframes_capped is optional. */
export type TranscoderStat = Newer<S['StatusTranscoder'], 'bframes_capped'>;

/** N2: the state of a push target, by its name in outputs.push; state is disabled for one that is switched off. */
export type StatusPush = S['StatusPush'] & { name?: string };

/** A and B: a stream's state; input_stats and pinned_input are optional. */
export type Status = Omit<Newer<S['Status'], 'input_stats' | 'pinned_input'>, 'tracks' | 'transcoder' | 'pushes'> & {
  tracks: TrackStat[];
  transcoder?: TranscoderStat;
  pushes?: StatusPush[];
};

/** A: the state of every stream. */
export type StatusList = Omit<S['StatusList'], 'streams'> & { streams: Status[] };

/** D1 to D6: a rung of the ladder. */
export type Rendition = S['Rendition'];

/** D6: a rendition's video codec. */
export type Codec = Exclude<NonNullable<Rendition['codec']>, ''>;

/** D6: a rendition's encoder; empty is the codec's software encoder. */
export type Encoder = NonNullable<Rendition['encoder']>;

/** D1: how a rendition fits the source into its size. */
export type ResizeMode = NonNullable<Rendition['resize_mode']>;

/** D3 and D5: the keyframe interval and deinterlace mode every encoded rung shares. */
export type TranscodeVideo = S['TranscodeVideo'];

/** D5: the ladder's deinterlace mode. */
export type Deinterlace = NonNullable<TranscodeVideo['deinterlace']>;

/** D1 to D6: a stream's ladder, with the video block. */
export type Transcode = S['Transcode'];

/** N2: a push target, with its name for people and its switch. */
export type Push = S['Push'] & { name?: string; disabled?: boolean };

/** C, D1 to D6, N1 and N2: a stream's document, with its playback policy; title, description and tags are for people. */
export type Stream = Omit<S['Stream'], 'outputs'> & {
  title?: string;
  description?: string;
  tags?: string[];
  outputs?: Omit<S['Outputs'], 'push'> & { push?: Push[] };
};

/** N1: the configured streams' documents and the runtime streams. */
export type StreamList = Omit<Streams, 'streams'> & { streams: Stream[] };
type Streams = paths['/api/v1/streams']['get']['responses'][200]['content']['application/json'];

/** C: a playback policy; token_secret is write-only, answered as the mask xxxxx when set. */
export type Policy = S['Policy'];

/** C: GET /api/v1/policies, by code, secrets masked. */
export type PolicyList = S['PolicyList'];

/** C: the answer to PUT /api/v1/policies/{code}. */
export type PolicyPut = S['PutPolicyResult'];

/** C: GET /api/v1/policies/{code}/status: who names the policy, and its refusals by reason. */
export type PolicyStatus = S['PolicyStatus'];

/** G: one of the reasons a policy's refusals are counted under. */
export type RefusalReason = keyof PolicyStatus['refused'];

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
] as const satisfies readonly RefusalReason[];

/** B: the answer to POST /api/v1/streams/{name}/inputs/{index}/activate. */
export type ActivateResult = S['Activation'];

/** E: why input.switched happened; written by hand, the schema does not describe an event's data. */
export type SwitchReason = 'failover' | 'failback' | 'manual' | 'edit';

/** C and N4: a live session, with the kind of its token and the country of its address (ISO 3166-1 alpha-2). */
export type Session = S['Session'] & { country?: string };

/** C: which kind of token admitted a session. */
export type TokenKind = NonNullable<Session['token_kind']>;

/** C: the live sessions. */
export type SessionList = Omit<S['SessionList'], 'sessions'> & { sessions: Session[] };

/** Whether err is a v2.0.0 server's answer to a route it lacks: a 404 that is not the JSON error document. */
export function routeMissing(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404 && err.code === 'http_404';
}
