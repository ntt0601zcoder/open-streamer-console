import {
  type InputStat,
  type Policy,
  type PolicyStatus,
  REFUSAL_REASONS,
  type RefusalReason,
  type RenditionStat,
  type Status,
} from '../api/contract';
import { type InputMemo, noteStatus } from '../features/streams/health';
import { EXPOSITION } from './metrics';
import { status } from './streams';

/**
 * Fixtures of server v2.0.1's documents (src/api/contract.ts).
 * status() of ./streams stays v2.0.0's shape: the older-server fixture.
 */

/** buildRows' note for a console that saw each stream's generation begin (st.since), with the two clocks in step. */
export const seenSince = (st: Status): InputMemo => noteStatus(undefined, st, Date.parse(st.since ?? ''));

/** A track as a v2.0.1 server measures it: its bitrate_kbps is always there. */
type MeasuredTrack = RenditionStat['tracks'][number];

/** One input's statistics: idle, no rate, no errors, overridden by o. */
export function inputStat(index: number, o: Partial<InputStat> = {}): InputStat {
  return { index, state: 'idle', bitrate_kbps: 0, errors: [], ...o };
}

/**
 * A measured track, overridden by o: by default video 0, H.264 1920×1080 at
 * 29.97 fps and 4500 kbit/s; with o.kind 'audio', audio 1, AAC 48 kHz
 * stereo at 128 kbit/s.
 */
export function trackStat(o: Partial<MeasuredTrack> = {}): MeasuredTrack {
  if (o.kind === 'audio') {
    return {
      track: 1,
      kind: 'audio',
      codec: 'aac',
      bitrate_kbps: 128,
      channels: 2,
      sample_rate: 48_000,
      codecs: 'mp4a.40.2',
      ...o,
    };
  }
  return {
    track: 0,
    kind: 'video',
    codec: 'h264',
    bitrate_kbps: 4500,
    width: 1920,
    height: 1080,
    fps: 29.97,
    codecs: 'avc1.64001F',
    ...o,
  };
}

/**
 * A rung's statistics for stream cam1, overridden by o: a 2500 kbit/s
 * target measured at 2400, 29.97 fps, speed 1, no restarts, an H.264
 * 1280×720 video track and an AAC track.
 */
export function renditionStat(label: string, o: Partial<RenditionStat> = {}): RenditionStat {
  return {
    name: `cam1_${label}`,
    label,
    target_bitrate_kbps: 2500,
    bitrate_kbps: 2400,
    fps: 29.97,
    speed: 1,
    restarts: 0,
    tracks: [
      trackStat({ width: 1280, height: 720, bitrate_kbps: 2272, codecs: 'avc1.64001F' }),
      trackStat({ kind: 'audio' }),
    ],
    ...o,
  };
}

/**
 * A v2.0.1 status: status() of ./streams plus input_stats (one per input,
 * input 0 active at 4500 kbit/s and the others idle), pinned_input -1, and
 * a measured video track (H.264 1920×1080, 29.97 fps, avc1.64001F) and AAC
 * track (mp4a.40.2), overridden by o.
 */
export function statsStatus(name: string, o: Partial<Status> = {}): Status {
  const base = status(name, o);
  return {
    ...base,
    tracks: o.tracks ?? [trackStat(), trackStat({ kind: 'audio' })],
    input_stats:
      o.input_stats ??
      base.inputs.map((_, i) => (i === 0 ? inputStat(0, { state: 'active', bitrate_kbps: 4500 }) : inputStat(i))),
    pinned_input: o.pinned_input ?? -1,
  };
}

/** A policy with nothing but its code, overridden by o. */
export function policy(code: string, o: Partial<Policy> = {}): Policy {
  return { code, ...o };
}

/** A policy's status: no stream, no template, every refusal reason 0, overridden by o. */
export function policyStatus(code: string, o: Partial<PolicyStatus> = {}): PolicyStatus {
  const refused = Object.fromEntries(REFUSAL_REASONS.map((r) => [r, 0])) as Record<RefusalReason, number>;
  return { code, streams: [], templates: [], refused, ...o };
}

/**
 * EXPOSITION of ./metrics plus one sample of each family that server
 * v2.0.1 adds or newly needs (contract G and the rendition amendment):
 * the input and track counters, the policy families, the play-refused and
 * revoked families with G's reason policy, and the B-frames cap.
 */
export const V201_EXPOSITION = [
  EXPOSITION.replace(/\n$/, ''),
  '# HELP openstreamer_stream_input_bytes_total Bytes each open input delivered.',
  '# TYPE openstreamer_stream_input_bytes_total counter',
  'openstreamer_stream_input_bytes_total{stream="cam1",input="0"} 5.625e+07',
  '# HELP openstreamer_stream_input_frames_total Frames each open input delivered.',
  '# TYPE openstreamer_stream_input_frames_total counter',
  'openstreamer_stream_input_frames_total{stream="cam1",input="0"} 2997',
  '# HELP openstreamer_stream_input_packets_lost_total Packets an SRT or RTSP input lost.',
  '# TYPE openstreamer_stream_input_packets_lost_total counter',
  'openstreamer_stream_input_packets_lost_total{stream="cam1",input="0"} 15',
  '# HELP openstreamer_stream_input_packets_received_total Packets an SRT or RTSP input received.',
  '# TYPE openstreamer_stream_input_packets_received_total counter',
  'openstreamer_stream_input_packets_received_total{stream="cam1",input="0"} 12480',
  '# HELP openstreamer_track_bytes_total Bytes of each track, by hub.',
  '# TYPE openstreamer_track_bytes_total counter',
  'openstreamer_track_bytes_total{stream="cam1",hub="source",track="0",kind="video"} 5.4e+07',
  '# HELP openstreamer_track_frames_total Frames of each track, by hub.',
  '# TYPE openstreamer_track_frames_total counter',
  'openstreamer_track_frames_total{stream="cam1",hub="source",track="0",kind="video"} 2997',
  '# HELP openstreamer_policy_refused_total Play requests a policy refused, by reason.',
  '# TYPE openstreamer_policy_refused_total counter',
  'openstreamer_policy_refused_total{policy="geo-vn",reason="ip_denied"} 4',
  '# HELP openstreamer_sessions_refused_events_suppressed_total session.refused events the rate limit left out.',
  '# TYPE openstreamer_sessions_refused_events_suppressed_total counter',
  'openstreamer_sessions_refused_events_suppressed_total 0',
  '# HELP openstreamer_play_refused_total Play requests refused, by output and reason.',
  '# TYPE openstreamer_play_refused_total counter',
  'openstreamer_play_refused_total{output="hls",reason="policy"} 4',
  '# HELP openstreamer_sessions_revoked_total Sessions ended by the server, by output and reason.',
  '# TYPE openstreamer_sessions_revoked_total counter',
  'openstreamer_sessions_revoked_total{output="httpts",reason="policy"} 1',
  '# HELP openstreamer_transcoder_bframes_capped_total Renditions whose B-frames the encoder capped.',
  '# TYPE openstreamer_transcoder_bframes_capped_total counter',
  'openstreamer_transcoder_bframes_capped_total{stream="cam1"} 1',
  '',
].join('\n');
