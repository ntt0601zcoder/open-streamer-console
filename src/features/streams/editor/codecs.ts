import type { Codec, Deinterlace, Encoder, Rendition, ResizeMode } from '../../../api/contract';
import { SOFTWARE_PRESETS } from './presets';

/**
 * The rendition choices per codec: the server v2.0.1's table
 * (internal/codecs, the rendition amendment's D4), used by the rung's
 * controls, the checks at Save and the stream page's card. An empty field
 * is the table's default.
 */

export interface CodecSpec {
  label: string;
  /** The encoder an empty encoder runs. */
  software: Exclude<Encoder, '' | 'nvenc'>;
  /** The first is the default. */
  profiles: readonly string[];
  /** None hides the field. */
  levels: readonly string[];
  softwarePresets: readonly string[];
  softwareDefault: string;
  bframes: boolean;
  /** The smallest width or height, in px. */
  minSide: number;
}

export const CODECS: Record<Codec, CodecSpec> = {
  h264: {
    label: 'H.264',
    software: 'x264',
    profiles: ['high', 'main', 'baseline'],
    levels: ['3.0', '3.1', '3.2', '4.0', '4.1', '4.2', '5.0', '5.1', '5.2'],
    softwarePresets: SOFTWARE_PRESETS,
    softwareDefault: 'veryfast',
    bframes: true,
    minSide: 2,
  },
  h265: {
    label: 'H.265 (HEVC)',
    software: 'x265',
    profiles: ['main', 'main10'],
    levels: ['3.0', '3.1', '4.0', '4.1', '5.0', '5.1', '5.2', '6.0', '6.1', '6.2'],
    softwarePresets: SOFTWARE_PRESETS,
    softwareDefault: 'veryfast',
    bframes: true,
    minSide: 64,
  },
  av1: {
    label: 'AV1',
    software: 'svtav1',
    profiles: ['main'],
    levels: [],
    softwarePresets: Array.from({ length: 14 }, (_, i) => String(i)),
    softwareDefault: '10',
    bframes: false,
    minSide: 64,
  },
};

/** NVENC's presets: p1 (fastest) to p7 (best). */
export const NVENC_PRESETS: readonly string[] = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
export const NVENC_DEFAULT = 'p4';

export const MAX_W = 7680;
export const MAX_H = 4320;
/** The longest key frame interval, in seconds (codecs.MaxKeyframeSec). */
export const MAX_KEYFRAME_SEC = 10;
/** The highest bitrate SVT-AV1 opens with, in kbit/s; H.264 and H.265 have none (codecs.MaxBitrateKbps). */
export const MAX_AV1_KBPS = 100000;

export const FRAMERATE_RE = /^([1-9][0-9]{0,5}(\/[1-9][0-9]{0,5})?|23\.976|29\.97|59\.94)$/;
export const FRAMERATE_SUGGESTIONS = ['23.976', '24', '25', '29.97', '30', '50', '59.94', '60'] as const;

/** The encoders by the names people know. */
export const ENCODER_LABEL: Record<Exclude<Encoder, ''>, string> = {
  x264: 'x264',
  x265: 'x265',
  svtav1: 'SVT-AV1',
  nvenc: 'NVENC',
};

const PROFILE_LABEL: Record<string, string> = {
  high: 'High',
  main: 'Main',
  baseline: 'Baseline',
  main10: 'Main 10 (10-bit)',
};

/** How a rung of two sides fits the source, by resize_mode. */
export const RESIZE_LABEL: Record<Exclude<ResizeMode, ''>, string> = {
  pad: 'Pad',
  crop: 'Crop',
  stretch: 'Stretch',
  fit: 'Fit inside',
};

/** The deinterlace modes that do something. */
export const DEINTERLACE_LABEL: Record<Exclude<Deinterlace, '' | 'progressive'>, string> = {
  auto: 'Auto (detect)',
  tff: 'Top field first',
  bff: 'Bottom field first',
};

const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

/** Whether codec is one the server knows, written or left out. */
export const knownCodec = (codec: string | undefined): boolean =>
  (codec ?? '') === '' || own(CODECS, codec ?? '') !== undefined;

/** The codec a rung writes or defaults to: h264 for an empty one, and for one the console does not know. */
export function codecOf(codec: string | undefined): Codec {
  return own(CODECS, codec ?? '') === undefined ? 'h264' : (codec as Codec);
}

/** The encoder the rung runs: its own, or the codec's software encoder. */
export function encoderOf(r: { codec?: string; encoder?: string }): Exclude<Encoder, ''> {
  const e = r.encoder ?? '';
  return e === '' ? CODECS[codecOf(r.codec)].software : (e as Exclude<Encoder, ''>);
}

/** Whether the codec can run encoder: empty, its software encoder, or NVENC. */
export const takesEncoder = (codec: Codec, encoder: string): boolean =>
  encoder === '' || encoder === 'nvenc' || encoder === CODECS[codec].software;

/** An encoder's name as people write it; an unknown one as it is. */
export const encoderLabel = (encoder: string): string => own(ENCODER_LABEL, encoder) ?? encoder;

/** A profile's name as people write it; an unknown one as it is. */
export const profileLabel = (profile: string): string => own(PROFILE_LABEL, profile) ?? profile;

/** A resize mode's name as people write it; an unknown one as it is. */
export const resizeLabel = (mode: string): string => own(RESIZE_LABEL, mode) ?? mode;

/** A deinterlace mode in words, its two off values told apart; an unknown one as it is. */
export function deinterlaceLabel(mode: string): string {
  if (mode === '') return 'Off (default)';
  if (mode === 'progressive') return 'Off (progressive)';
  return own(DEINTERLACE_LABEL, mode) ?? mode;
}

/** The preset choices and their default for a codec and encoder. */
export function presetsFor(codec: Codec, encoder: Exclude<Encoder, ''>): { list: readonly string[]; dflt: string } {
  if (encoder === 'nvenc') return { list: NVENC_PRESETS, dflt: NVENC_DEFAULT };
  const c = CODECS[codec];
  return { list: c.softwarePresets, dflt: c.softwareDefault };
}

/** The B-frames of a rendition that names no number, where its codec and profile have them. */
const DEFAULT_BFRAMES = 2;

/** Whether a codec has B-frames in this profile: AV1 and H.264 baseline have none. */
export const hasBframes = (codec: Codec, profile: string): boolean =>
  CODECS[codec].bframes && !(codec === 'h264' && profile === 'baseline');

/** What no B-frames value means for a codec and profile, as the server reads it; a written 0 is none. */
export function bframesDefault(codec: Codec, profile: string): string {
  if (!CODECS[codec].bframes) return 'None (AV1 has no B-frames)';
  if (codec === 'h264' && profile === 'baseline') return 'None (baseline has no B-frames)';
  return `Encoder default (${DEFAULT_BFRAMES})`;
}

const NTSC: Record<string, number> = { '23.976': 24000 / 1001, '29.97': 30000 / 1001, '59.94': 60000 / 1001 };

/** The framerate's value in fps (23.976 is 24000/1001), or null when it is not one the server takes. */
export function framerateFps(s: string): number | null {
  if (!FRAMERATE_RE.test(s)) return null;
  const [n = '', d = '1'] = s.split('/');
  const fps = NTSC[s] ?? Number(n) / Number(d);
  return fps >= 1 && fps <= 120 ? fps : null;
}

/**
 * D9: the rung with every field equal to its default left out, so a
 * written default is no change (the server's spec.effective): zero and
 * empty values, then the codec's, the encoder's, the profile's, the
 * preset's and the B-frames' defaults, and pad when both sides are set.
 * b_frames 0 and -1 both mean none, which is the default only of a codec
 * and profile that have no B-frames.
 */
export function normalRung(r: Rendition): Rendition {
  const out = Object.fromEntries(
    Object.entries(r).filter(
      ([k, v]) =>
        k === 'label' ||
        (k === 'b_frames' && v !== undefined) ||
        (v !== undefined && v !== '' && v !== 0 && v !== false),
    ),
  ) as Rendition;
  if (out.b_frames === -1) out.b_frames = 0;
  if (!knownCodec(r.codec)) return out;
  const codec = codecOf(r.codec);
  const spec = CODECS[codec];
  if (out.codec === 'h264') delete out.codec;
  if (out.encoder === spec.software) delete out.encoder;
  if (out.profile === spec.profiles[0]) delete out.profile;
  if (takesEncoder(codec, r.encoder ?? '') && out.preset === presetsFor(codec, encoderOf(r)).dflt) delete out.preset;
  if (out.b_frames === (hasBframes(codec, r.profile ?? '') ? DEFAULT_BFRAMES : 0)) delete out.b_frames;
  if (out.resize_mode === 'pad' && out.width !== undefined && out.height !== undefined) delete out.resize_mode;
  return out;
}

/** The video defaults, by field: each counts as not written (D9). */
const VIDEO_OFF: Record<string, readonly unknown[]> = {
  deinterlace: [undefined, '', 'progressive'],
  keyframe_interval_sec: [undefined, 0],
};

/** Whether v is a video block with every field at its default, {} included. */
export function videoOff(v: unknown): boolean {
  return (
    v !== null &&
    typeof v === 'object' &&
    Object.entries(v).every(([k, x]) => Object.hasOwn(VIDEO_OFF, k) && VIDEO_OFF[k]?.includes(x) === true)
  );
}
