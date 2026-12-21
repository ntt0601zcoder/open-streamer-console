import type { RungRow } from './draft';

/**
 * The ladder's helpers (Task 8d): the quality presets a rung's height and
 * bitrate come from, the software encoders' preset names, a new rung's
 * label, and the clock directives a watermark's text may hold. The choices
 * per codec are codecs.ts's.
 */

/** Height and bitrate together, from 2160p down to 360p (the inventory's ladder, v1's quality picker). */
export const QUALITY_PRESETS = [
  { id: '2160p', height: 2160, bitrate_kbps: 15000 },
  { id: '1440p', height: 1440, bitrate_kbps: 8000 },
  { id: '1080p', height: 1080, bitrate_kbps: 4500 },
  { id: '720p', height: 720, bitrate_kbps: 2500 },
  { id: '480p', height: 480, bitrate_kbps: 1200 },
  { id: '360p', height: 360, bitrate_kbps: 800 },
] as const;

export type PresetId = (typeof QUALITY_PRESETS)[number]['id'];

/** The preset whose height and bitrate the rung holds, both as typed; custom for others, and with a width set. */
export function presetOf(r: RungRow): PresetId | 'custom' {
  if (r.width !== '') return 'custom';
  const p = QUALITY_PRESETS.find((q) => String(q.height) === r.height && String(q.bitrate_kbps) === r.bitrate);
  return p === undefined ? 'custom' : p.id;
}

/**
 * The rung with the preset's height and bitrate. Its width, and the fit
 * that needs one, are cleared, so the picture keeps the source's shape
 * (a kept 1280 would make 1080p 1280×1080); every other field is kept.
 */
export function applyPreset(r: RungRow, id: PresetId): RungRow {
  const p = QUALITY_PRESETS.find((q) => q.id === id);
  return p === undefined
    ? r
    : { ...r, width: '', resize: '', height: String(p.height), bitrate: String(p.bitrate_kbps) };
}

/** x264's and x265's presets, fastest to slowest; placebo is not one the server takes (D4). */
export const SOFTWARE_PRESETS = [
  'ultrafast',
  'superfast',
  'veryfast',
  'faster',
  'fast',
  'medium',
  'slow',
  'slower',
  'veryslow',
] as const;

/** A new rung's label: {height}p, or copy, made distinct in the ladder with -2, -3 and so on. */
export function nextLabel(rows: readonly RungRow[], height?: number): string {
  const base = height === undefined ? 'copy' : `${height}p`;
  const taken = new Set(rows.map((r) => r.label));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** The directives a watermark's text may hold (picture.validateText), %% for a %. */
export const WATERMARK_DIRECTIVES = ['%Y', '%m', '%d', '%H', '%M', '%S', '%%'] as const;
