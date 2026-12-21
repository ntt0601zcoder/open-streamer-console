import type { InputStat, InputState, PacketLoss, RenditionStat, Status, TrackStat } from '../../api/contract';
import { formatBitrate, formatCount } from '../../ui/format';
import { codecText } from './codecText';

/**
 * A stream's live statistics as v1 showed them (contract A): the ingest
 * rate, the inputs' states, a track's or a rung's line, and packet loss.
 * Every helper reads the fields themselves, never the server's version: a
 * v2.0.0 status has no input_stats and no pinned_input, so it shows no
 * statistics and no switch control (the older-server rule).
 */

/** How long a new generation is measuring: rates are 0 before two samples and fps is not known yet. */
export const MEASURE_MS = 10_000;

/** Whether st carries input_stats (a v2.0.1 server's status). */
export function hasStats(st: Status | undefined): st is Status & { input_stats: InputStat[] } {
  return Array.isArray(st?.input_stats);
}

/** st's running ladder; [] without one, and without stats (LadderChip shows none then, so no row is made for it). */
export function ladderOf(st: Status | undefined): readonly RenditionStat[] {
  return hasStats(st) ? (st.renditions ?? []) : [];
}

/** Whether st carries pinned_input, so the server takes a manual input switch. */
export function canSwitch(st: Status | undefined): boolean {
  return typeof st?.pinned_input === 'number';
}

/** The active input's statistics, or null without stats or with no active input. */
export function activeStat(st: Status): InputStat | null {
  if (st.active_input < 0) return null;
  return st.input_stats?.find((s) => s.index === st.active_input) ?? null;
}

/** The active input's rate in kbit/s, or null without stats or with no active input. */
export function ingestKbps(st: Status): number | null {
  return activeStat(st)?.bitrate_kbps ?? null;
}

/** Whether st's generation is in its first MEASURE_MS at at (the read's time), or between generations. */
export function measuring(st: Status, at: number): boolean {
  if (st.since === null) return true;
  return !(at - Date.parse(st.since) >= MEASURE_MS);
}

/** A rate in kbit/s as formatBitrate writes it: "900 kbit/s", "4.5 Mbit/s". */
export function formatKbps(kbps: number): string {
  return formatBitrate(kbps * 1000);
}

/** The quality word of the tallest video track (4K, FHD, HD or SD) and its size, or null without one. */
export function qualityOf(tracks: readonly TrackStat[]): { label: '4K' | 'FHD' | 'HD' | 'SD'; title: string } | null {
  let best: TrackStat | null = null;
  for (const t of tracks) {
    if (t.kind !== 'video' || !((t.height ?? 0) > 0)) continue;
    if (best === null || (t.height ?? 0) > (best.height ?? 0)) best = t;
  }
  if (best === null) return null;
  const h = best.height ?? 0;
  const label = h >= 2160 ? '4K' : h >= 1080 ? 'FHD' : h >= 720 ? 'HD' : 'SD';
  return { label, title: sizeText(best) ?? `${h}p` };
}

const FPS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const KHZ = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const TWO = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SEP = ' · ';

const positive = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** "1920×1080", or null without both sides. */
function sizeText(t: TrackStat): string | null {
  return positive(t.width) && positive(t.height) ? `${t.width}×${t.height}` : null;
}

const fpsText = (fps: number | undefined) => (positive(fps) ? `${FPS.format(fps)} fps` : null);

const unitOf = (s: string) => s.slice(s.lastIndexOf(' ') + 1);
const numberOf = (s: string) => s.slice(0, s.lastIndexOf(' '));

/** "2.4 Mbit/s", or against a target "2.4 of 2.5 Mbit/s" (the unit once when both share it); null for no rate and no target. */
function rateText(kbps: number | undefined, target?: number): string | null {
  if (target === undefined) return positive(kbps) ? formatKbps(kbps) : null;
  const a = formatKbps(kbps ?? 0);
  const b = formatKbps(target);
  return unitOf(a) === unitOf(b) ? `${numberOf(a)} of ${b}` : `${a} of ${b}`;
}

/** A rung's video track, or its first track without one. */
const videoOf = (r: RenditionStat): TrackStat | undefined => r.tracks.find((t) => t.kind === 'video') ?? r.tracks[0];

/** The known parts joined by SEP; a null or empty part (an empty codec or label) is left out. */
const join = (parts: readonly (string | null)[]) => parts.filter((p): p is string => p !== null && p !== '').join(SEP);

/** A track's line: "H.264 · 1920×1080 · 29.97 fps · 4.5 Mbit/s", "AAC · 48 kHz · 2 ch · 128 kbit/s"; unknown parts are left out. */
export function trackLine(t: TrackStat): string {
  const parts: (string | null)[] = [codecText(t.codec)];
  if (t.kind === 'video') parts.push(sizeText(t), fpsText(t.fps));
  if (t.kind === 'audio') {
    parts.push(positive(t.sample_rate) ? `${KHZ.format(t.sample_rate / 1000)} kHz` : null);
    parts.push(positive(t.channels) ? `${formatCount(t.channels)} ch` : null);
  }
  parts.push(rateText(t.bitrate_kbps));
  return join(parts);
}

/**
 * A rung's measured figures, without its label and codec: "1280×720 ·
 * 29.97 fps · 2.4 of 2.5 Mbit/s · 1.00×". A copy rung has no target, so
 * its rate stands alone; a speed not yet known is left out.
 */
export function renditionFigures(r: RenditionStat): string {
  const v = videoOf(r);
  return join([
    v === undefined ? null : sizeText(v),
    fpsText(r.fps),
    rateText(r.bitrate_kbps, r.target_bitrate_kbps),
    r.speed === null || !Number.isFinite(r.speed) ? null : `${TWO.format(r.speed)}×`,
  ]);
}

/** A rung's line: its label, its codec, then renditionFigures: "720p · H.264 · 1280×720 · 29.97 fps · 2.4 of 2.5 Mbit/s · 1.00×". */
export function renditionLine(r: RenditionStat): string {
  const v = videoOf(r);
  return join([r.label, v === undefined ? null : codecText(v.codec), renditionFigures(r)]);
}

/** The word of each input state, as v1 said it. */
export const INPUT_STATE_WORD: Record<InputState, string> = {
  active: 'Active',
  standby: 'Standby',
  opening: 'Opening',
  backoff: 'Retrying',
  idle: 'Idle',
};

/** The lamp tone of each input state (R-CN15): program feeds the stream, tally failed, off not open. */
export const INPUT_STATE_TONE: Record<InputState, 'program' | 'standby' | 'tally' | 'off'> = {
  active: 'program',
  standby: 'standby',
  opening: 'standby',
  backoff: 'tally',
  idle: 'off',
};

/** Packet loss as a line: "0.12 % lost (15 of 12,495)", "No loss (12,480 received)" or "Nothing received yet". */
export function lossText(l: PacketLoss): string {
  const total = l.lost + l.received;
  if (total <= 0) return 'Nothing received yet';
  if (l.lost <= 0) return `No loss (${formatCount(l.received)} received)`;
  return `${TWO.format((l.lost / total) * 100)} % lost (${formatCount(l.lost)} of ${formatCount(total)})`;
}
