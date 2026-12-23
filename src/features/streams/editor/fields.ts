import { createElement } from 'react';
import type { Stream } from '../../../api/queries';
import type { Unit } from '../../../lib/x13';
import { Icon } from '../../../ui/icons';
import { errorsByField, fieldOf } from '../actions';
import { FIELD_PATHS, SECTIONS, type SectionId, sectionOf } from '../config/sections';
import type { Draft } from './draft';

/**
 * The editor's fields: one spec per FIELD_PATHS path, with its section,
 * label, control, unit and the task that built its control; the paths a 422 can
 * land on (editorFields); and the server's limits (internal/spec).
 */

export const MAX_INPUTS = 8;
export const MAX_PUSHES = 8;
export const MAX_RENDITIONS = 8;
export const MAX_HEADERS = 16;
export const MAX_PIDS = 32;
export const MAX_TIMEOUT_SEC = 300;

/** The hint on every field whose change rebuilds the stream (R-CN13). */
export const REBUILD_HINT = 'Changing this rebuilds the stream: its viewers reconnect.';

/** The rebuild warning, with its icon: a hint, never colour alone. */
export function RebuildHint() {
  return createElement(
    'span',
    { className: 'rebuild-hint' },
    createElement(Icon, { name: 'warn', size: 14 }),
    REBUILD_HINT,
  );
}

export type Control =
  | 'text'
  | 'mono'
  | 'number'
  | 'switch'
  | 'select'
  | 'segmented'
  | 'radios'
  | 'secret'
  | 'list'
  | 'kv'
  | 'datalist';

export interface FieldSpec {
  path: string;
  section: SectionId;
  label: string;
  control: Control;
  unit: Unit | null;
  secret?: 'mask' | 'url';
  task: '8b' | '8c' | '8d' | '11' | '13' | '14' | 'W1';
}

const spec = (
  path: string,
  label: string,
  control: Control,
  unit: Unit | null,
  task: FieldSpec['task'],
  secret?: FieldSpec['secret'],
): FieldSpec => {
  const section = sectionOf(path) ?? 'general';
  return secret === undefined
    ? { path, section, label, control, unit, task }
    : { path, section, label, control, unit, task, secret };
};

const R = 'transcode.renditions' as const;
const A = 'transcode.audio' as const;
const W = 'transcode.watermark' as const;
const V = 'transcode.video' as const;

export const FIELD_SPECS: readonly FieldSpec[] = [
  spec('name', 'Name', 'mono', null, '8b'),
  spec('title', 'Title', 'text', null, 'W1'),
  spec('description', 'Description', 'text', null, 'W1'),
  spec('tags', 'Tags', 'text', null, 'W1'),
  spec('template', 'Template', 'datalist', null, '8b'),
  spec('disabled', 'Disabled', 'switch', null, '8b'),
  spec('inputs[].url', 'URL', 'mono', 'inputs', '8b', 'url'),
  spec('inputs[].timeout_sec', 'Start limit (s)', 'number', 'inputs', '8b'),
  spec('inputs[].program', 'MPEG-TS program', 'number', 'inputs', '8c'),
  spec('inputs[].pids', 'PIDs to keep', 'mono', 'inputs', '8c'),
  spec('inputs[].headers', 'Headers', 'kv', 'inputs', '8c', 'mask'),
  spec('layout', 'Tracks', 'segmented', 'layout', '8b'),
  spec('audio_language', 'Language tag', 'mono', 'audio_language', '8b'),
  spec('outputs.hls', 'HLS', 'switch', 'outputs', '8b'),
  spec('outputs.dash', 'DASH', 'switch', 'outputs', '8b'),
  spec('outputs.httpts', 'HTTP-TS', 'switch', 'outputs', '8b'),
  spec('outputs.rtmp', 'RTMP', 'switch', 'outputs', '8b'),
  spec('outputs.rtsp', 'RTSP', 'switch', 'outputs', '8b'),
  spec('outputs.srt', 'SRT', 'switch', 'outputs', '8b'),
  spec('outputs.play_auth', 'Require a play token on every output', 'switch', 'outputs', '8c'),
  spec('outputs.srt_passphrase', 'SRT passphrase', 'secret', 'outputs', '8c', 'mask'),
  spec('outputs.push[].url', 'URL', 'mono', 'outputs', '8c', 'url'),
  spec('outputs.push[].name', 'Name', 'text', 'outputs', 'W1'),
  spec('outputs.push[].disabled', 'Switched off', 'switch', 'outputs', 'W1'),
  spec('playback_policy', 'Playback policy', 'select', 'playback_policy', '11'),
  spec(`${R}[].label`, 'Label', 'mono', R, '8d'),
  spec(`${R}[].copy`, 'Copy of the source (no encode)', 'switch', R, '8d'),
  spec(`${R}[].codec`, 'Codec', 'select', R, '13'),
  spec(`${R}[].encoder`, 'Encoder', 'select', R, '8d'),
  spec(`${R}[].preset`, 'Encoder preset', 'select', R, '8d'),
  spec(`${R}[].profile`, 'Profile', 'select', R, '13'),
  spec(`${R}[].level`, 'Level', 'select', R, '13'),
  spec(`${R}[].width`, 'Width (px)', 'number', R, '13'),
  spec(`${R}[].height`, 'Height (px)', 'number', R, '8d'),
  spec(`${R}[].resize_mode`, 'Fit', 'select', R, '13'),
  spec(`${R}[].framerate`, 'Frame rate', 'datalist', R, '13'),
  spec(`${R}[].bitrate_kbps`, 'Bitrate (kbit/s)', 'number', R, '8d'),
  spec(`${R}[].max_bitrate_kbps`, 'Peak bitrate (kbit/s)', 'number', R, '8d'),
  spec(`${R}[].b_frames`, 'B-frames', 'select', R, '8d'),
  spec(`${R}[].no_fallback`, 'Fail instead of falling back to software', 'switch', R, '8d'),
  spec(`${V}.deinterlace`, 'Deinterlace', 'select', V, '14'),
  spec(`${V}.keyframe_interval_sec`, 'Key frame every', 'number', V, '14'),
  spec(`${A}.copy`, "Copy the source's audio", 'switch', A, '8d'),
  spec(`${A}.bitrate_kbps`, 'Audio bitrate (kbit/s)', 'number', A, '8d'),
  spec(`${A}.channels`, 'Channels', 'select', A, '8d'),
  spec(`${A}.sample_rate`, 'Sample rate', 'select', A, '8d'),
  spec(`${A}.gain_db`, 'Gain (dB)', 'number', A, 'W1'),
  spec(`${W}.text`, 'Text', 'text', W, '8d'),
  spec(`${W}.image`, 'Image', 'select', W, '8d'),
  spec(`${W}.font`, 'Font', 'select', W, '8d'),
  spec(`${W}.position`, 'Position', 'radios', W, '8d'),
  spec(`${W}.margin_x_pct`, 'Margin from the side (%)', 'number', W, 'W1'),
  spec(`${W}.margin_y_pct`, 'Margin from the top or bottom (%)', 'number', W, 'W1'),
  spec(`${W}.opacity_pct`, 'Opacity (%)', 'number', W, '8d'),
  spec(`${W}.size_pct`, 'Size (% of the height)', 'number', W, '8d'),
  spec(`${W}.time_zone`, 'Time zone', 'datalist', W, '8d'),
  spec('dvr.retention_hours', 'Keep for (hours)', 'number', 'dvr', '8c'),
  spec('dvr.max_size_mb', 'Size cap (MB)', 'number', 'dvr', '8c'),
  spec('dvr.renditions', 'Renditions recorded', 'radios', 'dvr', 'W1'),
  spec('live.segment_sec', 'Segment length (s)', 'number', 'live', 'W1'),
  spec('live.window_segments', 'Segments listed', 'number', 'live', 'W1'),
  spec('thumbnail.interval_sec', 'Seconds between shots', 'number', 'thumbnail', '8c'),
  spec('thumbnail.height', 'Height (px)', 'number', 'thumbnail', '8c'),
  spec('thumbnail.quality', 'JPEG quality', 'number', 'thumbnail', '8c'),
];

/** The unit and list roots a 422 can land on. */
export const ROOTS = [
  'inputs',
  'layout',
  'outputs',
  'outputs.push',
  'transcode',
  'transcode.renditions',
  'transcode.audio',
  'transcode.watermark',
  'transcode.video',
  'dvr',
  'live',
  'thumbnail',
] as const;

/**
 * Every path of doc a 422 error can be placed on: each field with its list
 * indexes expanded for doc's lengths, inputs.{i}.headers.{name} for each
 * header name (exact case), each row's root, and every unit and list root.
 */
export function editorFields(doc: Stream): string[] {
  const out: string[] = [];
  const lists: Record<string, number> = {
    'inputs[]': doc.inputs?.length ?? 0,
    'outputs.push[]': doc.outputs?.push?.length ?? 0,
    'transcode.renditions[]': doc.transcode?.renditions?.length ?? 0,
  };
  for (const p of FIELD_PATHS) {
    const at = p.indexOf('[]');
    if (at < 0) {
      out.push(p);
      continue;
    }
    const list = p.slice(0, at + 2);
    const rest = p.slice(at + 2);
    for (let i = 0; i < (lists[list] ?? 0); i++) out.push(`${list.slice(0, -2)}.${i}${rest}`);
  }
  (doc.inputs ?? []).forEach((inp, i) => {
    out.push(`inputs.${i}`);
    for (const n of Object.keys(inp.headers ?? {})) out.push(`inputs.${i}.headers.${n}`);
  });
  for (let i = 0; i < (lists['outputs.push[]'] ?? 0); i++) out.push(`outputs.push.${i}`);
  for (let i = 0; i < (lists['transcode.renditions[]'] ?? 0); i++) out.push(`transcode.renditions.${i}`);
  out.push(...ROOTS);
  return out;
}

/**
 * The server's edit-time Check errors reach fieldOf as plain transcode
 * (stream "cam1": check: transcode: …). A watermark's goes to the
 * watermark, a thumbnail's (Check passes the thumbnail into transcode.New
 * on a stream that encodes) to the thumbnail; any other stays on transcode.
 */
export function placeCheck(path: string, text: string): string {
  if (path !== 'transcode') return path;
  if (text.includes('watermark:') || text.includes('cannot carry it')) return 'transcode.watermark';
  if (text.includes('thumbnail:')) return 'thumbnail';
  return path;
}

/**
 * A 422's errors on their fields: each on its path or nearest parent of
 * editorFields(doc), then placeCheck. unplaced is what no field takes.
 */
export function placeServerErrors(details: readonly string[], doc: Stream) {
  const fields = editorFields(doc);
  const placed: Record<string, string> = {};
  const unplaced: string[] = [];
  for (const e of details) {
    const [entry] = Object.entries(errorsByField([e], fields));
    if (entry === undefined) {
      unplaced.push(e);
      continue;
    }
    const k = placeCheck(entry[0], e);
    placed[k] = placed[k] === undefined ? e : `${placed[k]} ${e}`;
  }
  return { placed, unplaced };
}

/** fieldOf, for the banner: whether a 422 line names a field at all. */
export const namesField = (e: string) => fieldOf(e) !== null;

// The schema's shape, for formGaps: a leaf's type, or a nested shape.
type Leaf = 'n' | 'd' | 'b' | 's' | 'list-n' | 'list-s' | 'map-s' | 'record';
type Shape = { [k: string]: Leaf | Shape | [Shape] };

const SHAPE: Shape = {
  name: 's',
  title: 's',
  description: 's',
  tags: 'list-s',
  template: 's',
  disabled: 'b',
  audio_language: 's',
  playback_policy: 's',
  layout: 'list-s',
  inputs: [{ url: 's', timeout_sec: 'n', program: 'n', pids: 'list-n', headers: 'map-s' }],
  outputs: {
    hls: 'b',
    dash: 'b',
    httpts: 'b',
    rtmp: 'b',
    rtsp: 'b',
    srt: 'b',
    play_auth: 'b',
    srt_passphrase: 's',
    push: [{ url: 's', name: 's', disabled: 'b' }],
  },
  transcode: {
    renditions: [
      {
        label: 's',
        copy: 'b',
        codec: 's',
        profile: 's',
        level: 's',
        width: 'n',
        height: 'n',
        resize_mode: 's',
        framerate: 's',
        bitrate_kbps: 'n',
        max_bitrate_kbps: 'n',
        encoder: 's',
        preset: 's',
        b_frames: 'n',
        no_fallback: 'b',
      },
    ],
    audio: { copy: 'b', bitrate_kbps: 'n', channels: 'n', sample_rate: 'n', gain_db: 'd' },
    watermark: {
      text: 's',
      image: 's',
      font: 's',
      position: 's',
      margin_x_pct: 'd',
      margin_y_pct: 'd',
      opacity_pct: 'n',
      size_pct: 'n',
      time_zone: 's',
    },
    video: { deinterlace: 's', keyframe_interval_sec: 'n' },
  },
  dvr: { retention_hours: 'n', max_size_mb: 'n', renditions: 'record' },
  live: { segment_sec: 'n', window_segments: 'n' },
  thumbnail: { interval_sec: 'n', height: 'n', quality: 'n' },
};

export const TYPE_TEXT = {
  n: 'Expected a whole number.',
  d: 'Expected a number.',
  b: 'Expected true or false.',
  s: 'Expected text.',
  list: 'Expected a list.',
  object: 'Expected an object.',
  record: 'Expected all, first or a list of labels.',
} as const;

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const leafOk = (t: 'n' | 'd' | 'b' | 's' | 'record', v: unknown) => {
  switch (t) {
    case 'n':
      return typeof v === 'number' && Number.isInteger(v);
    case 'd':
      return typeof v === 'number';
    case 'b':
      return typeof v === 'boolean';
    case 's':
      return typeof v === 'string';
    case 'record':
      return v === 'all' || v === 'first' || (Array.isArray(v) && v.every((x) => typeof x === 'string'));
  }
};

/**
 * What a server older than v2.0.1 does not take, by index path: the texts
 * for people, a rung's new fields, the video settings, the gain, the
 * margins, the recorded renditions, the live segments, a push's name and
 * switch, the policy.
 */
const V201_FIELD =
  /^(title|description|tags|live|playback_policy|dvr\.renditions|outputs\.push\.\d+\.(name|disabled)|transcode\.(renditions\.\d+\.(codec|width|resize_mode|framerate|profile|level)|video|audio\.gain_db|watermark\.margin_[xy]_pct))$/;

/** A key of a document that the form does not know, with its value: path is its index path. */
export interface UnknownKey {
  path: string;
  value: unknown;
}

/** formGaps, with the unknown keys' values. */
function gapsOf(doc: unknown, v201: boolean): { unknown: UnknownKey[]; types: Record<string, string> } {
  const unknown: UnknownKey[] = [];
  const types: Record<string, string> = {};
  const join = (p: string, k: string) => (p === '' ? k : `${p}.${k}`);
  const walk = (v: unknown, shape: Shape, path: string) => {
    if (!isObj(v)) {
      types[path] = TYPE_TEXT.object;
      return;
    }
    for (const [k, x] of Object.entries(v)) {
      const p = join(path, k);
      const s = Object.hasOwn(shape, k) ? shape[k] : undefined;
      if (s === undefined || (!v201 && V201_FIELD.test(p))) unknown.push({ path: p, value: x });
      else if (Array.isArray(s)) {
        if (!Array.isArray(x)) types[p] = TYPE_TEXT.list;
        else
          x.forEach((item, i) => {
            walk(item, s[0], `${p}.${i}`);
          });
      } else if (typeof s === 'object') walk(x, s, p);
      else if (s === 'list-n' || s === 'list-s') {
        if (!Array.isArray(x)) types[p] = TYPE_TEXT.list;
        else
          x.forEach((item, i) => {
            if (!leafOk(s === 'list-n' ? 'n' : 's', item))
              types[`${p}.${i}`] = s === 'list-n' ? TYPE_TEXT.n : TYPE_TEXT.s;
          });
      } else if (s === 'map-s') {
        if (!isObj(x)) types[p] = TYPE_TEXT.object;
        else for (const [hk, hv] of Object.entries(x)) if (typeof hv !== 'string') types[`${p}.${hk}`] = TYPE_TEXT.s;
      } else if (!leafOk(s, x)) types[p] = TYPE_TEXT[s];
    }
  };
  walk(doc, SHAPE, '');
  return { unknown, types };
}

/**
 * What the form can't show of doc: unknown, every key outside the schema
 * (v201 false: outside the older server's); types, every value of another
 * type than the schema's, by index path.
 */
export function formGaps(doc: unknown, v201 = true): { unknown: string[]; types: Record<string, string> } {
  const { unknown, types } = gapsOf(doc, v201);
  return { unknown: unknown.map((u) => u.path), types };
}

/** Every key of doc that the form does not know, with its value: what a server newer than this console added. */
export const unknownIn = (doc: unknown): UnknownKey[] => gapsOf(doc, true).unknown;

/** The objects of a document: itself, an object in it, or a row of one of its lists. */
export type ObjectPath =
  | ''
  | 'inputs[]'
  | 'outputs'
  | 'outputs.push[]'
  | 'transcode'
  | 'transcode.renditions[]'
  | 'transcode.audio'
  | 'transcode.watermark'
  | 'transcode.video'
  | 'dvr'
  | 'live'
  | 'thumbnail';

/** v's own keys that the form does not know, v being the object at path; undefined when it knows them all. */
export function unknownKeys(v: unknown, path: ObjectPath): Record<string, unknown> | undefined {
  let shape: Shape = SHAPE;
  for (const k of path === '' ? [] : path.split('.')) {
    const s = shape[k.replace('[]', '')];
    shape = (Array.isArray(s) ? s[0] : s) as Shape;
  }
  const own = Object.entries(isObj(v) ? v : {}).filter(([k]) => !Object.hasOwn(shape, k));
  return own.length === 0 ? undefined : Object.fromEntries(own);
}

/** doc without the keys that the form does not know, in every object and row of it: what the checks judge. */
export function knownOnly(doc: Stream): Stream {
  const known = (v: unknown, shape: Shape): unknown =>
    isObj(v)
      ? Object.fromEntries(
          Object.entries(v).flatMap(([k, x]) => {
            const s = Object.hasOwn(shape, k) ? shape[k] : undefined;
            if (s === undefined) return [];
            if (Array.isArray(s)) return [[k, Array.isArray(x) ? x.map((row) => known(row, s[0])) : x]];
            return [[k, typeof s === 'object' ? known(x, s) : x]];
          }),
        )
      : v;
  return known(doc, SHAPE) as Stream;
}

/** A draft key or an index path with its rows as [] (inputs.@r3.url and inputs.2.url are inputs[].url). */
export const specPath = (key: string) =>
  key.replace(/^(inputs|outputs\.push|transcode\.renditions)\.(?:@[^.]+|\d+)/, '$1[]').replace(/\.@[^.]+/g, '[]');

const SPEC_BY_PATH = new Map(FIELD_SPECS.map((s) => [s.path, s]));

/** The spec a draft key names, if any. */
export const specOf = (key: string): FieldSpec | undefined => SPEC_BY_PATH.get(specPath(key));

const ROOT_LABEL: Record<string, string> = {
  inputs: 'Inputs',
  layout: 'Tracks',
  outputs: 'Outputs',
  'outputs.push': 'Push destinations',
  transcode: 'Transcoder',
  'transcode.renditions': 'Renditions',
  'transcode.audio': 'Audio',
  'transcode.watermark': 'Watermark',
  'transcode.video': 'Video',
  dvr: 'Recording (DVR)',
  live: 'Live segments',
  thumbnail: 'Thumbnail',
};

/** The words of a draft key in the error summary: Input 3 URL, Input 1: Start limit (s), Outputs. */
export function labelOf(key: string, d: Draft): string {
  const list = /^(inputs|outputs\.push|transcode\.renditions)\.(@[^.]+|\d+)(?:\.(.*))?$/.exec(key);
  if (list !== null) {
    const [, root = '', at = '', rest] = list;
    const rows = root === 'inputs' ? d.inputs : root === 'outputs.push' ? d.outputs?.push : d.renditions;
    const i = at.startsWith('@') ? (rows ?? []).findIndex((r) => r.id === at.slice(1)) : Number(at);
    const word = root === 'inputs' ? 'Input' : root === 'outputs.push' ? 'Push' : 'Rendition';
    const row = `${word} ${i + 1}`;
    if (rest === undefined) return row;
    if (rest === 'url') return `${row} URL`;
    const header = /^headers\.@([^.]+)\.(name|value)$/.exec(rest);
    if (rest.startsWith('headers.') && header === null) return `${row}: Header ${rest.slice(8)}`;
    if (header !== null) {
      const hs = (d.inputs ?? [])[i]?.headers ?? [];
      const k = hs.findIndex((h) => h.id === header[1]) + 1;
      return header[2] === 'name' ? `${row}: Header name ${k}` : `${row}: Value of header ${k}`;
    }
    return `${row}: ${specOf(key)?.label ?? rest}`;
  }
  return specOf(key)?.label ?? ROOT_LABEL[key] ?? key;
}

/** The order of a draft key in the summary: its section, then its row, then its field. */
export function orderOf(key: string, d: Draft): [number, number, number] {
  const sec = sectionOf(key);
  const s = sec === null ? SECTIONS.length : SECTIONS.findIndex((x) => x.id === sec);
  const m = /^(?:inputs|outputs\.push|transcode\.renditions)\.@([^.]+)/.exec(key);
  const rows = [...(d.inputs ?? []), ...(d.outputs?.push ?? []), ...(d.renditions ?? [])];
  const r = m === null ? -1 : rows.findIndex((x) => x.id === m[1]);
  const h = /^inputs\.@([^.]+)\.headers\.@([^.]+)\.(name|value)$/.exec(key);
  if (h !== null) {
    // A header row's name, then its value, in the rows' order, where the headers field sits.
    const k = (d.inputs ?? []).find((x) => x.id === h[1])?.headers.findIndex((x) => x.id === h[2]) ?? 0;
    return [s, r, FIELD_PATHS.indexOf('inputs[].headers') + (k * 2 + (h[3] === 'name' ? 0 : 1) + 1) / 100];
  }
  const f = FIELD_PATHS.indexOf(specPath(key));
  return [s, r, f];
}

/** The keys whose control is on the page: an error on one is a link that focuses it. */
export function hasControl(key: string, isNew: boolean): boolean {
  if (key === 'name') return isNew;
  if ((ROOTS as readonly string[]).includes(key)) return true;
  if (/^(inputs|outputs\.push|transcode\.renditions)\.@[^.]+$/.test(key)) return true;
  if (/^inputs\.@[^.]+\.headers(\.@[^.]+\.(name|value))?$/.test(key)) return true;
  return specOf(key) !== undefined;
}
