import type { Status, TrackStat } from '../../api/contract';
import { redactText } from '../../lib/redact';

/**
 * Which codecs a stream serves under each of its names, for the choice of
 * what this browser can play (protocols.ts, the grid's previews and the
 * DVR). The server says it as RFC 6381 codecs strings in the status.
 */

export type Family = 'h264' | 'h265' | 'av1' | 'aac' | 'other';

const FAMILY: Record<string, Family> = {
  avc1: 'h264',
  avc3: 'h264',
  hvc1: 'h265',
  hev1: 'h265',
  av01: 'av1',
  mp4a: 'aac',
};

/** A codec string's family: avc1/avc3 → h264, hvc1/hev1 → h265, av01 → av1, mp4a → aac. */
export function familyOf(codecs: string): Family {
  return FAMILY[codecs.trim().split('.')[0] ?? ''] ?? 'other';
}

/** H.264's profiles by the profile_idc of its codec string. */
const AVC_PROFILE: Record<string, string> = {
  '42': 'Baseline',
  '4D': 'Main',
  '58': 'Extended',
  '64': 'High',
  '6E': 'High 10',
  '7A': 'High 4:2:2',
  F4: 'High 4:4:4',
};
const HEVC_PROFILE: Record<string, string> = { '1': 'Main', '2': 'Main 10' };
const AV1_PROFILE: Record<string, string> = { '0': 'Main', '1': 'High', '2': 'Professional' };

const named = (...parts: (string | undefined)[]) => parts.filter((p) => p !== undefined).join(' ');

/**
 * A human name: 'avc1.64001F' → 'H.264 High', 'hvc1.2.4.L120.B0' → 'H.265
 * Main 10', 'av01.0.08M.10' → 'AV1 Main 10-bit', 'mp4a.40.2' → 'AAC'. An
 * unknown profile is left out; an unknown codec stays as written, redacted.
 */
export function codecName(codecs: string): string {
  const [, a = '', , c = ''] = codecs.trim().split('.');
  switch (familyOf(codecs)) {
    case 'h264':
      return named('H.264', AVC_PROFILE[a.slice(0, 2).toUpperCase()]);
    case 'h265':
      return named('H.265', HEVC_PROFILE[a]);
    case 'av1':
      return named('AV1', AV1_PROFILE[a], c === '10' || c === '12' ? `${c}-bit` : undefined);
    case 'aac':
      return 'AAC';
    case 'other':
      return redactText(codecs.trim());
  }
}

/** What a missing codecs string stands for, by the track's codec: an everyday profile and level. */
export const FALLBACK_CODECS: Record<'h264' | 'h265' | 'av1' | 'aac', string> = {
  h264: 'avc1.640028',
  h265: 'hvc1.1.6.L120.B0',
  av1: 'av01.0.08M.08',
  aac: 'mp4a.40.2',
};

/** One encoding a served name carries: a rung's, or the source's without a ladder. codecs null: nothing says (an older server, or a rung not measured yet). */
export interface Variant {
  label: string | null;
  codecs: string | null;
}

/** One playable name. For a laddered stream's own name, variants are every rung in the status's order (the presentation); otherwise one. */
export interface Served {
  name: string;
  variants: Variant[];
}

/** The entries of a codecs string: "avc1.4D401F,mp4a.40.2" → both. */
export function entriesOf(codecs: string): string[] {
  return codecs
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c !== '');
}

/** The video entry of a codecs string ("avc1.4D401F,mp4a.40.2" → "avc1.4D401F"), or null. */
export function videoOf(codecs: string): string | null {
  return entriesOf(codecs).find((c) => ['h264', 'h265', 'av1'].includes(familyOf(c))) ?? null;
}

const trackCodecs = (t: TrackStat): string | null =>
  t.codecs || (FALLBACK_CODECS[t.codec as keyof typeof FALLBACK_CODECS] ?? null);

/**
 * The codecs string of tracks, as the server's master playlist writes a
 * variant's: the first video track's, then the first audio track's. Null
 * with no track, or while the video's codec is unknown.
 */
function codecsOf(tracks: readonly TrackStat[]): string | null {
  const video = tracks.find((t) => t.kind === 'video');
  const audio = tracks.find((t) => t.kind === 'audio');
  const v = video === undefined ? null : trackCodecs(video);
  if (video !== undefined && v === null) return null;
  const a = audio === undefined ? null : trackCodecs(audio);
  const parts = [v, a].filter((c) => c !== null);
  return parts.length === 0 ? null : parts.join(',');
}

/**
 * What the server serves, by name:
 * - no ladder: the stream's name, with the source's codecs;
 * - a ladder: the stream's name with every rung, then each rung's own name.
 * The source is not served at all with a ladder, so its codecs never gate
 * playback then: a v2.0.0 server, which names the rungs in served and does
 * not describe them, says nothing. Empty without a status.
 */
export function servedCodecs(st: Status | undefined): Served[] {
  if (st === undefined) return [];
  const rungs = st.renditions ?? [];
  if (rungs.length === 0) {
    const undescribed = (st.served?.length ?? 0) > 1;
    return [{ name: st.name, variants: [{ label: null, codecs: undescribed ? null : codecsOf(st.tracks) }] }];
  }
  const each = rungs.map((r) => ({
    name: r.name,
    variants: [{ label: r.label, codecs: r.codecs || codecsOf(r.tracks) }],
  }));
  return [{ name: st.name, variants: each.flatMap((s) => s.variants) }, ...each];
}
