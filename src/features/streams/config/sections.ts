import type { Unit } from '../../../lib/x13';

/**
 * The stream's configuration in sections: the read-only cards of the
 * stream page (ConfigView) and, later, the editor's sections. Every leaf
 * field of the Stream schema belongs to exactly one section
 * (sections.test.ts checks FIELD_PATHS against src/api/schema.ts, so a new
 * server field without a place here fails a test).
 *
 * The notation: an array of schema objects gets `[]` (inputs[],
 * outputs.push[], transcode.renditions[]); an array of primitives and a
 * map are one leaf without it (layout, inputs[].pids, inputs[].headers).
 */

export type SectionId =
  | 'general'
  | 'inputs'
  | 'tracks'
  | 'outputs'
  | 'protection'
  | 'policy'
  | 'push'
  | 'transcoder'
  | 'watermark'
  | 'dvr'
  | 'live'
  | 'thumbnail';

export interface SectionDef {
  id: SectionId;
  title: string;
  /** The X13 units the section shows; none for general, which is always the stream's own. */
  units: readonly Unit[];
  paths: readonly string[];
}

const each = (prefix: string, keys: string[]) => keys.map((k) => `${prefix}${k}`);

export const SECTIONS: readonly SectionDef[] = [
  {
    id: 'general',
    title: 'General',
    units: [],
    paths: ['name', 'title', 'description', 'tags', 'template', 'disabled'],
  },
  {
    id: 'inputs',
    title: 'Inputs',
    units: ['inputs'],
    paths: each('inputs[].', ['url', 'timeout_sec', 'program', 'pids', 'headers']),
  },
  {
    id: 'tracks',
    title: 'Tracks and language',
    units: ['layout', 'audio_language'],
    paths: ['layout', 'audio_language'],
  },
  {
    id: 'outputs',
    title: 'Outputs',
    units: ['outputs'],
    paths: each('outputs.', ['hls', 'dash', 'httpts', 'rtmp', 'rtsp', 'srt']),
  },
  {
    id: 'protection',
    title: 'Play protection',
    units: ['outputs'],
    paths: ['outputs.play_auth', 'outputs.srt_passphrase'],
  },
  { id: 'policy', title: 'Playback policy', units: ['playback_policy'], paths: ['playback_policy'] },
  {
    id: 'push',
    title: 'Push destinations',
    units: ['outputs'],
    paths: each('outputs.push[].', ['url', 'name', 'disabled']),
  },
  {
    id: 'transcoder',
    title: 'Transcoder',
    units: ['transcode.renditions', 'transcode.video', 'transcode.audio'],
    paths: [
      ...each('transcode.renditions[].', [
        'label',
        'copy',
        'codec',
        'encoder',
        'preset',
        'profile',
        'level',
        'width',
        'height',
        'resize_mode',
        'framerate',
        'bitrate_kbps',
        'max_bitrate_kbps',
        'b_frames',
        'no_fallback',
      ]),
      ...each('transcode.video.', ['deinterlace', 'keyframe_interval_sec']),
      ...each('transcode.audio.', ['copy', 'bitrate_kbps', 'channels', 'sample_rate', 'gain_db']),
    ],
  },
  {
    id: 'watermark',
    title: 'Watermark',
    units: ['transcode.watermark'],
    paths: each('transcode.watermark.', [
      'text',
      'image',
      'font',
      'position',
      'margin_x_pct',
      'margin_y_pct',
      'opacity_pct',
      'size_pct',
      'time_zone',
    ]),
  },
  {
    id: 'dvr',
    title: 'Recording (DVR)',
    units: ['dvr'],
    paths: each('dvr.', ['retention_hours', 'max_size_mb', 'renditions']),
  },
  { id: 'live', title: 'Live segments', units: ['live'], paths: each('live.', ['segment_sec', 'window_segments']) },
  {
    id: 'thumbnail',
    title: 'Thumbnail',
    units: ['thumbnail'],
    paths: each('thumbnail.', ['interval_sec', 'height', 'quality']),
  },
];

/** The sections as the server knows them: without the live segments when v201 is false (useV201). */
export const sectionsFor = (v201: boolean): readonly SectionDef[] =>
  v201 ? SECTIONS : SECTIONS.filter((s) => s.id !== 'live');

/** Every leaf path of the Stream schema, by section. */
export const FIELD_PATHS: readonly string[] = SECTIONS.flatMap((s) => s.paths);

/** A path's segments with list indexes dropped: inputs.2.url, inputs.@r3.url and inputs[].url are all inputs.url. */
const bare = (path: string) =>
  path
    .replace(/\[\]/g, '')
    .split('.')
    .filter((seg) => seg !== '' && !/^\d+$/.test(seg) && !seg.startsWith('@'))
    .join('.');

const BARE = SECTIONS.flatMap((s) => s.paths.map((p) => ({ id: s.id, path: bare(p) })));

/**
 * The section a path belongs to: a FIELD_PATHS path, a 422 path
 * (inputs.2.url, inputs.0.headers.Host), an editor draft key with
 * @rowId indexes (inputs.@r3.headers.@r9.name), or a unit root
 * (transcode, outputs.push.0). A root shared by several sections goes to
 * the first of them: transcode to transcoder, outputs to outputs. null for
 * a path that is in no section.
 */
export function sectionOf(path: string): SectionId | null {
  const p = bare(path);
  if (p === '') return null;
  for (const f of BARE) if (p === f.path || p.startsWith(`${f.path}.`)) return f.id;
  for (const f of BARE) if (f.path.startsWith(`${p}.`)) return f.id;
  return null;
}
