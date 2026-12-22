import type { Codec, Deinterlace, ResizeMode } from '../../../api/contract';
import type { Stream } from '../../../api/queries';
import type { Unit } from '../../../lib/x13';
import { canonical, clone } from '../inherit';
import { MAX_H, MAX_W, videoOff } from './codecs';
import { asciiLower, type CheckContext } from './effective';
import { type ObjectPath, unknownKeys } from './fields';
import { headerNameCheck, headerValueCheck, rungSide, TEXT, validate, warnings } from './validate';

/**
 * The stream editor's local draft (the user's model of 2026-12-15: "it is
 * simply a text editor; verify when Save is pressed"). Every control
 * writes the draft as typed: lists are rows with their own ids, so an
 * empty, half-typed or repeated name is held as it is; numbers are the
 * text typed. Nothing is trimmed, parsed, merged or dropped while typing.
 * toDoc turns a draft into the document a save sends, and prepare runs
 * every check on it at Save.
 *
 * A key that the form does not know, which a server newer than this
 * console added, is held beside the fields of its own object or row
 * (Unknown), and toDoc writes it back as it came: it moves with its row,
 * is seeded with an inherited unit, and goes with what holds it. It goes
 * too where a control clears all that its object sets: Copy of a rendition
 * or of the audio, which sets nothing else, and a watermark turned Off.
 */

/** 'r1', 'r2', … from a module counter: never sent, never stored. */
export type RowId = string;

let counter = 0;
/** A new row id. */
export const newRowId = (): RowId => `r${++counter}`;

/** The keys of a draft's object that the form does not know, as stored; absent when there are none. */
export interface Unknown {
  unknown?: Record<string, unknown>;
}

/** A header row; value xxxxx keeps the stored value. */
export interface HeaderRow {
  id: RowId;
  name: string;
  value: string;
}
export interface InputRow extends Unknown {
  id: RowId;
  url: string;
  timeout: string;
  program: string;
  pids: string;
  headers: HeaderRow[];
}
export interface PushRow extends Unknown {
  id: RowId;
  url: string;
  /** name and off are server v2.0.1's; '' and false are not written. */
  name: string;
  off: boolean;
}
export interface RungRow extends Unknown {
  id: RowId;
  label: string;
  copy: boolean;
  /** codec to framerate are server v2.0.1's; '' is not written (the server's default). */
  codec: '' | Codec;
  profile: string;
  level: string;
  width: string;
  resize: '' | ResizeMode;
  framerate: string;
  height: string;
  bitrate: string;
  peak: string;
  encoder: string;
  preset: string;
  /** '' is not written, the default; '0' is written, and none (server v2.0.1). */
  bframes: string;
  noFallback: boolean;
}
export interface OutputsDraft extends Unknown {
  hls: boolean;
  dash: boolean;
  httpts: boolean;
  rtmp: boolean;
  rtsp: boolean;
  srt: boolean;
  play_auth: boolean;
  srt_passphrase: string;
  push: PushRow[];
}
/** The outputs unit with every field off: what a first edit of an unset unit starts from. */
export const OUTPUTS_OFF: OutputsDraft = {
  hls: false,
  dash: false,
  httpts: false,
  rtmp: false,
  rtsp: false,
  srt: false,
  play_auth: false,
  srt_passphrase: '',
  push: [],
};

export interface AudioDraft extends Unknown {
  copy: boolean;
  bitrate: string;
  channels: string;
  sample_rate: string;
  /** In dB, a decimal (server v2.0.1). */
  gain: string;
}
export interface WatermarkDraft extends Unknown {
  /**
   * The kind chosen (Image or Text), held so a kind chosen before its
   * image or text is filled in still shows, and is refused at Save. It is
   * read from the document (fromDoc) and never sent; absent is Off, or a
   * document that sets neither.
   */
  kind?: 'image' | 'text';
  text: string;
  image: string;
  font: string;
  position: string;
  opacity: string;
  size: string;
  time_zone: string;
  /** In percent, decimals (server v2.0.1): '' is the default margin, '0' none. */
  marginX: string;
  marginY: string;
}
/** Server v2.0.1's video settings; '' is not written (the server's default). */
export interface VideoDraft extends Unknown {
  deinterlace: '' | Deinterlace;
  keyframe: string;
}
export interface DvrDraft extends Unknown {
  retention: string;
  max_size: string;
  /**
   * The renditions recorded (server v2.0.1): '' is not written, a list is
   * the labels chosen. It is held while recording is off, and not sent:
   * the server takes it only with a retention.
   */
  record: '' | 'all' | 'first' | string[];
}
/** The live segments, server v2.0.1's; '' is not written (the server's default). */
export interface LiveDraft extends Unknown {
  segment: string;
  window: string;
}
/** The playback policy's code; '' is off, or none (server v2.0.1). */
export interface PolicyDraft {
  code: string;
}
export interface ThumbnailDraft extends Unknown {
  interval: string;
  height: string;
  quality: string;
}

export interface Draft extends Unknown {
  name: string;
  template: string;
  disabled: boolean;
  // The texts for people, server v2.0.1's: absent and '' are not written.
  title?: string;
  description?: string;
  /** The tags as typed, separated by commas, which no tag holds. */
  tags?: string;
  // A unit key that is absent is not written (inherited, or left out without a template).
  inputs?: InputRow[];
  layout?: ('video' | 'audio')[];
  audio_language?: string;
  outputs?: OutputsDraft;
  renditions?: RungRow[];
  audio?: AudioDraft;
  watermark?: WatermarkDraft;
  video?: VideoDraft;
  dvr?: DvrDraft;
  live?: LiveDraft;
  thumbnail?: ThumbnailDraft;
  policy?: PolicyDraft;
  /** transcode's own unknown keys: transcode is no unit, and the keys known in it all are. */
  transcodeUnknown?: Record<string, unknown>;
}

type Input = NonNullable<Stream['inputs']>[number];
type Rendition = NonNullable<NonNullable<Stream['transcode']>['renditions']>[number];

/** The draft's key of each unit. */
export const UNIT_KEY = {
  inputs: 'inputs',
  layout: 'layout',
  audio_language: 'audio_language',
  outputs: 'outputs',
  'transcode.renditions': 'renditions',
  'transcode.audio': 'audio',
  'transcode.watermark': 'watermark',
  'transcode.video': 'video',
  dvr: 'dvr',
  live: 'live',
  thumbnail: 'thumbnail',
  playback_policy: 'policy',
} as const satisfies Record<Unit, keyof Draft>;

const UNITS_IN_ORDER = Object.keys(UNIT_KEY) as Unit[];

/** A number as the text a field holds: 0 and absent are empty. */
const numText = (n: unknown): string => (typeof n === 'number' && n !== 0 ? String(n) : typeof n === 'string' ? n : '');
/** A number whose 0 is a value of its own, not the default: only an absent one is empty. */
const presentText = (n: unknown): string => (typeof n === 'number' ? String(n) : strOf(n));
const strOf = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The tags as the field holds them. */
export const tagsText = (tags: readonly string[] | undefined): string => (tags ?? []).join(', ');

/**
 * The tags a text holds: its parts between commas, with no space at either
 * end and no empty one. A part that is a stored tag but for such spaces is
 * that tag as stored, so an edit of one tag never rewrites another.
 */
export function parseTags(text: string, stored: readonly string[] | undefined): string[] {
  if (text === tagsText(stored)) return [...(stored ?? [])];
  const left = [...(stored ?? [])];
  return text
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p !== '')
    .map((p) => {
      const at = left.includes(p) ? left.indexOf(p) : left.findIndex((t) => t.trim() === p);
      return at < 0 ? p : (left.splice(at, 1)[0] ?? p);
    });
}

/** The unknown keys of v, the object at path, as its draft holds them: {} when there are none. */
function unknownOf(v: unknown, path: ObjectPath): Unknown {
  const unknown = unknownKeys(v, path);
  return unknown === undefined ? {} : { unknown: clone(unknown) };
}

function inputRow(i: Input): InputRow {
  return {
    id: newRowId(),
    url: strOf(i.url),
    timeout: numText(i.timeout_sec),
    program: numText(i.program),
    pids: Array.isArray(i.pids) ? i.pids.join(', ') : numText(i.pids),
    headers: Object.entries(i.headers ?? {}).map(([name, value]) => ({ id: newRowId(), name, value: strOf(value) })),
    ...unknownOf(i, 'inputs[]'),
  };
}

function rungRow(r: Rendition): RungRow {
  return {
    id: newRowId(),
    label: strOf(r.label),
    copy: r.copy === true,
    codec: strOf(r.codec) as RungRow['codec'],
    profile: strOf(r.profile),
    level: strOf(r.level),
    width: numText(r.width),
    resize: strOf(r.resize_mode) as RungRow['resize'],
    framerate: strOf(r.framerate),
    height: numText(r.height),
    bitrate: numText(r.bitrate_kbps),
    peak: numText(r.max_bitrate_kbps),
    encoder: strOf(r.encoder),
    preset: strOf(r.preset),
    bframes: presentText(r.b_frames),
    noFallback: r.no_fallback === true,
    ...unknownOf(r, 'transcode.renditions[]'),
  };
}

/** One unit of doc as the draft holds it, or undefined when doc does not write it. Rows get new ids. */
export function unitFromDoc(doc: Stream, unit: Unit): unknown {
  switch (unit) {
    case 'inputs':
      return doc.inputs !== undefined && doc.inputs.length > 0 ? doc.inputs.map(inputRow) : undefined;
    case 'layout':
      return doc.layout === undefined ? undefined : [...doc.layout];
    case 'audio_language':
      return doc.audio_language;
    case 'outputs': {
      const o = doc.outputs;
      if (o === undefined) return undefined;
      return {
        hls: o.hls === true,
        dash: o.dash === true,
        httpts: o.httpts === true,
        rtmp: o.rtmp === true,
        rtsp: o.rtsp === true,
        srt: o.srt === true,
        play_auth: o.play_auth === true,
        srt_passphrase: strOf(o.srt_passphrase),
        push: (o.push ?? []).map((p) => ({
          id: newRowId(),
          url: strOf(p.url),
          name: strOf(p.name),
          off: p.disabled === true,
          ...unknownOf(p, 'outputs.push[]'),
        })),
        ...unknownOf(o, 'outputs'),
      } satisfies OutputsDraft;
    }
    case 'transcode.renditions':
      return doc.transcode?.renditions?.map(rungRow);
    case 'transcode.audio': {
      const a = doc.transcode?.audio;
      if (a === undefined) return undefined;
      return {
        copy: a.copy === true,
        bitrate: numText(a.bitrate_kbps),
        channels: numText(a.channels),
        sample_rate: numText(a.sample_rate),
        gain: numText(a.gain_db),
        ...unknownOf(a, 'transcode.audio'),
      } satisfies AudioDraft;
    }
    case 'transcode.watermark': {
      const w = doc.transcode?.watermark;
      if (w === undefined) return undefined;
      const kind = strOf(w.image) !== '' ? 'image' : strOf(w.text) !== '' ? 'text' : undefined;
      return {
        ...(kind === undefined ? {} : { kind }),
        text: strOf(w.text),
        image: strOf(w.image),
        font: strOf(w.font),
        position: strOf(w.position),
        opacity: numText(w.opacity_pct),
        size: numText(w.size_pct),
        time_zone: strOf(w.time_zone),
        marginX: presentText(w.margin_x_pct),
        marginY: presentText(w.margin_y_pct),
        ...unknownOf(w, 'transcode.watermark'),
      } satisfies WatermarkDraft;
    }
    case 'transcode.video': {
      const v = doc.transcode?.video;
      return v === undefined
        ? undefined
        : ({
            deinterlace: strOf(v.deinterlace) as VideoDraft['deinterlace'],
            keyframe: numText(v.keyframe_interval_sec),
            ...unknownOf(v, 'transcode.video'),
          } satisfies VideoDraft);
    }
    case 'dvr': {
      const v = doc.dvr;
      return v === undefined
        ? undefined
        : ({
            retention: numText(v.retention_hours),
            max_size: numText(v.max_size_mb),
            record: Array.isArray(v.renditions) ? [...v.renditions] : (v.renditions ?? ''),
            ...unknownOf(v, 'dvr'),
          } satisfies DvrDraft);
    }
    case 'live': {
      const v = doc.live;
      return v === undefined
        ? undefined
        : ({
            segment: numText(v.segment_sec),
            window: numText(v.window_segments),
            ...unknownOf(v, 'live'),
          } satisfies LiveDraft);
    }
    case 'thumbnail': {
      const t = doc.thumbnail;
      return t === undefined
        ? undefined
        : ({
            interval: numText(t.interval_sec),
            height: numText(t.height),
            quality: numText(t.quality),
            ...unknownOf(t, 'thumbnail'),
          } satisfies ThumbnailDraft);
    }
    case 'playback_policy':
      return doc.playback_policy === undefined
        ? undefined
        : ({ code: strOf(doc.playback_policy) } satisfies PolicyDraft);
  }
}

/** The draft of doc: numbers as text (0 and absent are empty), list items as rows with new ids. */
export function fromDoc(doc: Stream): Draft {
  let d: Draft = {
    name: strOf(doc.name),
    template: strOf(doc.template),
    disabled: doc.disabled === true,
    ...unknownOf(doc, ''),
  };
  const inTranscode = unknownOf(doc.transcode, 'transcode').unknown;
  if (inTranscode !== undefined) d.transcodeUnknown = inTranscode;
  if (strOf(doc.title) !== '') d.title = strOf(doc.title);
  if (strOf(doc.description) !== '') d.description = strOf(doc.description);
  if ((doc.tags ?? []).length > 0) d.tags = tagsText(doc.tags);
  for (const u of UNITS_IN_ORDER) d = setUnitDraft(d, u, unitFromDoc(doc, u));
  return d;
}

/** The unit's draft value, or undefined when the draft does not write it. */
export function unitOf(d: Draft, unit: Unit): unknown {
  return d[UNIT_KEY[unit]];
}

/** A copy of d with unit set to v; undefined makes the unit not written. */
export function setUnitDraft(d: Draft, unit: Unit, v: unknown): Draft {
  const out = { ...d } as Record<string, unknown>;
  if (v === undefined) delete out[UNIT_KEY[unit]];
  else out[UNIT_KEY[unit]] = v;
  return out as unknown as Draft;
}

/**
 * A field's text as the document holds it: '' leaves the key out, a
 * decimal integer becomes a number, and any other text is kept as the
 * string (the checks at Save refuse it; Advanced (JSON) shows it).
 */
export function toNum(t: string): number | string | undefined {
  if (t === '') return undefined;
  return /^-?\d+$/.test(t) ? Number(t) : t;
}

const DECIMAL = /^-?(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?$/i;

/** toNum for a field that takes a fraction: a decimal number becomes one, -0 is 0. */
export function toDec(t: string): number | string | undefined {
  if (t === '') return undefined;
  return DECIMAL.test(t) ? Number(t) + 0 : t;
}

/** A PID list's text: a comma list of whole numbers becomes numbers; any other text is kept. */
function toPids(t: string): number[] | string | undefined {
  if (t === '') return undefined;
  const parts = t.split(',').map((p) => p.trim());
  return parts.every((p) => /^\d+$/.test(p)) ? parts.map(Number) : t;
}

/** o without its undefined values. */
function defined(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== false && v !== ''));
}

/** The document's keys for d, whose fields are o: those set, and the keys of d that the form does not know. */
const withUnknown = (d: Unknown, o: Record<string, unknown>) => ({ ...defined(o), ...d.unknown });

function inputDoc(r: InputRow): Input {
  const out: Record<string, unknown> = { url: r.url };
  const more = defined({ timeout_sec: toNum(r.timeout), program: toNum(r.program), pids: toPids(r.pids) });
  Object.assign(out, more);
  if (r.headers.length > 0) out.headers = Object.fromEntries(r.headers.map((h) => [h.name, h.value]));
  return { ...out, ...r.unknown } as Input;
}

function rungDoc(r: RungRow): Rendition {
  return {
    label: r.label,
    ...defined({
      copy: r.copy,
      codec: r.codec,
      profile: r.profile,
      level: r.level,
      width: toNum(r.width),
      height: toNum(r.height),
      resize_mode: r.resize,
      framerate: r.framerate,
      bitrate_kbps: toNum(r.bitrate),
      max_bitrate_kbps: toNum(r.peak),
      encoder: r.encoder,
      preset: r.preset,
      b_frames: toNum(r.bframes),
      no_fallback: r.noFallback,
    }),
    ...r.unknown,
  } as Rendition;
}

/** Whether the draft's DVR records: a retention that is typed, and not 0. */
export const records = (d: DvrDraft): boolean => d.retention !== '' && toNum(d.retention) !== 0;

/** The unit's document value from the draft's, before the off-value rule; undefined when not written. */
export function unitDoc(d: Draft, unit: Unit): unknown {
  switch (unit) {
    case 'inputs':
      return d.inputs === undefined || d.inputs.length === 0 ? undefined : d.inputs.map(inputDoc);
    case 'layout':
      return d.layout === undefined ? undefined : [...d.layout];
    case 'audio_language':
      return d.audio_language;
    case 'outputs': {
      const o = d.outputs;
      if (o === undefined) return undefined;
      const out = defined({
        hls: o.hls,
        dash: o.dash,
        httpts: o.httpts,
        rtmp: o.rtmp,
        rtsp: o.rtsp,
        srt: o.srt,
        play_auth: o.play_auth,
        srt_passphrase: o.srt_passphrase,
      });
      if (o.push.length > 0)
        out.push = o.push.map((p) => ({ url: p.url, ...withUnknown(p, { name: p.name, disabled: p.off }) }));
      return { ...out, ...o.unknown };
    }
    case 'transcode.renditions':
      return d.renditions?.map(rungDoc);
    case 'transcode.audio': {
      const a = d.audio;
      return a === undefined
        ? undefined
        : withUnknown(a, {
            copy: a.copy,
            bitrate_kbps: toNum(a.bitrate),
            channels: toNum(a.channels),
            sample_rate: toNum(a.sample_rate),
            gain_db: toDec(a.gain),
          });
    }
    case 'transcode.watermark': {
      const w = d.watermark;
      return w === undefined
        ? undefined
        : withUnknown(w, {
            text: w.text,
            image: w.image,
            font: w.font,
            position: w.position,
            opacity_pct: toNum(w.opacity),
            size_pct: toNum(w.size),
            margin_x_pct: toDec(w.marginX),
            margin_y_pct: toDec(w.marginY),
            time_zone: w.time_zone,
          });
    }
    case 'transcode.video':
      return d.video === undefined
        ? undefined
        : withUnknown(d.video, { deinterlace: d.video.deinterlace, keyframe_interval_sec: toNum(d.video.keyframe) });
    case 'dvr':
      return d.dvr === undefined
        ? undefined
        : withUnknown(d.dvr, {
            retention_hours: toNum(d.dvr.retention),
            max_size_mb: toNum(d.dvr.max_size),
            renditions: records(d.dvr) ? d.dvr.record : '',
          });
    case 'live':
      return d.live === undefined
        ? undefined
        : withUnknown(d.live, { segment_sec: toNum(d.live.segment), window_segments: toNum(d.live.window) });
    case 'thumbnail':
      return d.thumbnail === undefined
        ? undefined
        : withUnknown(d.thumbnail, {
            interval_sec: toNum(d.thumbnail.interval),
            height: toNum(d.thumbnail.height),
            quality: toNum(d.thumbnail.quality),
          });
    case 'playback_policy':
      return d.policy?.code;
  }
}

/** The unit's value in s as stored, empty lists included: what the off-value rule compares with. */
function storedUnit(s: Stream, unit: Unit): unknown {
  switch (unit) {
    case 'transcode.renditions':
      return s.transcode?.renditions;
    case 'transcode.audio':
      return s.transcode?.audio;
    case 'transcode.watermark':
      return s.transcode?.watermark;
    case 'transcode.video':
      return s.transcode?.video;
    default:
      return (s as Record<string, unknown>)[unit];
  }
}

/**
 * Whether v is the unit's off value: both tracks (or none listed) for
 * layout, "" for audio_language and playback_policy, [] for renditions, and {} for every
 * object unit; video is off too with both fields at their defaults,
 * progressive and 0 (D9). inputs has none: no rows is "not written".
 */
export function isOff(unit: Unit, v: unknown): boolean {
  switch (unit) {
    case 'inputs':
      return false;
    case 'layout': {
      const l = Array.isArray(v) ? (v as string[]) : [];
      return l.length === 0 || (l.includes('video') && l.includes('audio'));
    }
    case 'audio_language':
    case 'playback_policy':
      return v === '';
    case 'transcode.renditions':
      return Array.isArray(v) && v.length === 0;
    case 'transcode.video':
      return videoOff(v);
    default:
      return v !== null && typeof v === 'object' && Object.keys(v).length === 0;
  }
}

/**
 * What the draft writes for unit, by the one off-value rule (review round
 * 6, m2): under a template a unit at its off value is written (it stops
 * inheriting); with no template it is left out, unless the base stores it
 * at its off value too, which is then written back as stored, so a save
 * with no change still says "Nothing to save.".
 */
function placed(d: Draft, unit: Unit, base: Stream): unknown {
  const v = unitDoc(d, unit);
  if (v === undefined || d.template !== '' || !isOff(unit, v)) return v;
  const stored = storedUnit(base, unit);
  return stored !== undefined && isOff(unit, stored) ? clone(stored) : undefined;
}

/**
 * The document a save sends, from the draft and the model's base (the
 * stored raw record, or {} for a new stream). It is total and keeps every
 * row. A header row's name is the object's key, so two rows of one name
 * can't both be held: the checks refuse such rows before a save.
 */
export function toDoc(d: Draft, base: Stream): Stream {
  const out: Record<string, unknown> = {};
  if (d.name !== '') out.name = d.name;
  if ((d.title ?? '') !== '') out.title = d.title;
  if ((d.description ?? '') !== '') out.description = d.description;
  const tags = parseTags(d.tags ?? '', base.tags);
  if (tags.length > 0) out.tags = tags;
  if (d.template !== '') out.template = d.template;
  if (d.disabled) out.disabled = true;
  const transcode: Record<string, unknown> = { ...d.transcodeUnknown };
  for (const u of UNITS_IN_ORDER) {
    const v = placed(d, u, base);
    if (v === undefined) continue;
    if (u.startsWith('transcode.')) transcode[UNIT_KEY[u]] = v;
    else out[u] = v;
  }
  if (Object.keys(transcode).length > 0) out.transcode = transcode;
  return { ...out, ...d.unknown } as Stream;
}

/**
 * toDoc's unit rules applied to the draft itself, and nothing else: an
 * inputs unit with no rows is absent, and with no template a unit at its
 * off value is absent unless the base stores it so (a watermark with a
 * kind chosen is not at its off value, however empty, and nor is a
 * recording with its renditions chosen). An empty title, description or
 * list of tags is absent. Rows, their order, their ids and every text are
 * untouched: the form follows the stored record while the two are the same
 * (SaveFlow), so a text that is typed and says nothing new, such as a
 * comma after the last tag, must still differ, or it goes as it is typed.
 */
export function settle(d: Draft, base: Stream): Draft {
  let out = { ...d };
  if (out.title === '') delete out.title;
  if (out.description === '') delete out.description;
  if (out.tags === '') delete out.tags;
  if (d.inputs !== undefined && d.inputs.length === 0) out = setUnitDraft(out, 'inputs', undefined);
  if (d.template === '')
    for (const u of UNITS_IN_ORDER) {
      if (unitOf(out, u) === undefined) continue;
      // A watermark kind chosen and not yet filled in is an edit, not the off value: Save says what it lacks.
      if (u === 'transcode.watermark' && out.watermark?.kind !== undefined) continue;
      // The renditions chosen, while the hours are typed again.
      if (u === 'dvr' && out.dvr !== undefined && out.dvr.record !== '') continue;
      if (placed(out, u, base) === undefined) out = setUnitDraft(out, u, undefined);
    }
  return out;
}

/** v without the row ids. An unknown key's value goes in as text: an id inside it is no row's. */
const withoutIds = (v: unknown) => {
  const plain = (k: string, x: unknown) => {
    if (k === 'id') return undefined;
    return k === 'unknown' || k === 'transcodeUnknown' ? canonical(x) : x;
  };
  return canonical(JSON.parse(JSON.stringify(v ?? null, plain)));
};

/** Whether two drafts are the same once settled, ids aside: what dirty and the nav's edited marks read. */
export function sameDraft(a: Draft, b: Draft, base: Stream): boolean {
  return withoutIds(settle(a, base)) === withoutIds(settle(b, base));
}

/** Whether two drafts hold the same value for unit once settled, ids aside. */
export function sameUnit(a: Draft, b: Draft, unit: Unit, base: Stream): boolean {
  return withoutIds(unitOf(settle(a, base), unit)) === withoutIds(unitOf(settle(b, base), unit));
}

/** The row ids in the document's order. */
export interface RowMap {
  inputs: RowId[];
  headers: RowId[][];
  pushes: RowId[];
  rungs: RowId[];
}

export function rowMap(d: Draft): RowMap {
  return {
    inputs: (d.inputs ?? []).map((r) => r.id),
    headers: (d.inputs ?? []).map((r) => r.headers.map((h) => h.id)),
    pushes: (d.outputs?.push ?? []).map((p) => p.id),
    rungs: (d.renditions ?? []).map((r) => r.id),
  };
}

const WHOLE = /^\d+$/;
const SIGNED = /^-?\d+$/;

/** The number fields the form holds, with the text that refuses a value that is no whole number. */
const TIMEOUT_TEXT = 'A whole number from 0 to 300.';

export { asciiLower };

/**
 * What a document can't carry, checked at Save: a number field whose text
 * is not a whole number, and a header row whose name is empty or repeated
 * within its input (ASCII case ignored). Keyed by draft keys. v201 false
 * words a rung's for the older server.
 */
export function rowChecks(d: Draft, v201 = true): Record<string, string> {
  const out: Record<string, string> = {};
  const whole = (key: string, t: string, text = 'A whole number.', re = WHOLE) => {
    if (t !== '' && !re.test(t)) out[key] = text;
  };
  const decimal = (key: string, t: string, text: string) => whole(key, t, text, DECIMAL);
  for (const r of d.inputs ?? []) {
    const k = `inputs.@${r.id}`;
    whole(`${k}.timeout_sec`, r.timeout, TIMEOUT_TEXT);
    whole(`${k}.program`, r.program, TEXT.program);
    if (r.pids !== '' && !r.pids.split(',').every((p) => WHOLE.test(p.trim()))) out[`${k}.pids`] = TEXT.pids;
    const seen = new Set<string>();
    for (const h of r.headers) {
      const hk = `${k}.headers.@${h.id}.name`;
      if (h.name === '') out[hk] = TEXT.headerName;
      else if (seen.has(asciiLower(h.name))) out[hk] = `${h.name} is already a header of this input.`;
      seen.add(asciiLower(h.name));
    }
  }
  for (const r of d.renditions ?? []) {
    const k = `transcode.renditions.@${r.id}`;
    whole(`${k}.width`, r.width, rungSide(r.codec, MAX_W));
    whole(`${k}.height`, r.height, rungSide(r.codec, MAX_H));
    whole(`${k}.bitrate_kbps`, r.bitrate, TEXT.rungBitrate);
    whole(`${k}.max_bitrate_kbps`, r.peak, TEXT.zeroOrMore);
    whole(`${k}.b_frames`, r.bframes, v201 ? TEXT.bframesRange : TEXT.bframes, SIGNED);
  }
  if (d.audio !== undefined) {
    whole('transcode.audio.bitrate_kbps', d.audio.bitrate, TEXT.zeroOrMore);
    whole('transcode.audio.channels', d.audio.channels, TEXT.zeroOrMore);
    whole('transcode.audio.sample_rate', d.audio.sample_rate, TEXT.zeroOrMore);
    decimal('transcode.audio.gain_db', d.audio.gain, TEXT.gain);
  }
  if (d.watermark !== undefined) {
    const w = d.watermark;
    whole('transcode.watermark.opacity_pct', w.opacity, TEXT.opacity);
    whole('transcode.watermark.size_pct', w.size, w.kind === 'text' ? TEXT.sizeText : TEXT.sizeImage);
    decimal('transcode.watermark.margin_x_pct', w.marginX, TEXT.margin);
    decimal('transcode.watermark.margin_y_pct', w.marginY, TEXT.margin);
    // A kind chosen with nothing to draw: the document can't tell it from Off.
    if (w.kind === 'image' && w.image === '') out['transcode.watermark.image'] = TEXT.wmImage;
    if (w.kind === 'text' && w.text === '') out['transcode.watermark.text'] = TEXT.wmText;
  }
  if (d.video !== undefined) whole('transcode.video.keyframe_interval_sec', d.video.keyframe, TEXT.keyframe);
  if (d.dvr !== undefined) {
    whole('dvr.retention_hours', d.dvr.retention, TEXT.retention);
    whole('dvr.max_size_mb', d.dvr.max_size, TEXT.maxSize);
  }
  if (d.live !== undefined) {
    whole('live.segment_sec', d.live.segment, TEXT.segment);
    whole('live.window_segments', d.live.window, TEXT.window);
  }
  if (d.thumbnail !== undefined) {
    whole('thumbnail.interval_sec', d.thumbnail.interval, TEXT.interval);
    whole('thumbnail.height', d.thumbnail.height, TEXT.height);
    whole('thumbnail.quality', d.thumbnail.quality, TEXT.quality);
  }
  return out;
}

/**
 * Each header row's own checks (a name that is a token of at most 64
 * bytes; a value as the server takes it, and a mask only where the server
 * keeps one), on the row's name or value. An empty or repeated name is
 * rowChecks'.
 */
export function headerRowChecks(d: Draft, ctx: CheckContext): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of d.inputs ?? [])
    for (const h of r.headers) {
      const k = `inputs.@${r.id}.headers.@${h.id}`;
      const n = h.name === '' ? undefined : headerNameCheck(h.name);
      if (n !== undefined) out[`${k}.name`] = n;
      const v = headerValueCheck(h.value, h.name, r.url, ctx);
      if (v !== undefined) out[`${k}.value`] = v;
    }
  return out;
}

/**
 * An index path (the 422 notation, inputs.2.url) as a draft key, whose
 * list indexes are row ids (inputs.@r3.url), so an error stays with its
 * row through a move or a remove above it. inputs.0.headers.Host names
 * that input's first row named Host exactly, else with its case ignored.
 * A path no row matches stays as it is.
 */
export function toKey(path: string, rows: RowMap, d: Draft): string {
  const segs = path.split('.');
  const idx = (s: string | undefined) => (s !== undefined && /^\d+$/.test(s) ? Number(s) : -1);
  if (segs[0] === 'inputs') {
    const i = idx(segs[1]);
    const id = rows.inputs[i];
    if (id === undefined) return path;
    if (segs[2] === 'headers' && segs.length > 3) {
      const name = segs.slice(3).join('.');
      const hs = (d.inputs ?? []).find((r) => r.id === id)?.headers ?? [];
      const h = hs.find((x) => x.name === name) ?? hs.find((x) => asciiLower(x.name) === asciiLower(name));
      return h === undefined ? `inputs.@${id}.headers.${name}` : `inputs.@${id}.headers.@${h.id}.name`;
    }
    return ['inputs', `@${id}`, ...segs.slice(2)].join('.');
  }
  if (segs[0] === 'outputs' && segs[1] === 'push') {
    const id = rows.pushes[idx(segs[2])];
    return id === undefined ? path : ['outputs', 'push', `@${id}`, ...segs.slice(3)].join('.');
  }
  if (segs[0] === 'transcode' && segs[1] === 'renditions') {
    const id = rows.rungs[idx(segs[2])];
    return id === undefined ? path : ['transcode', 'renditions', `@${id}`, ...segs.slice(3)].join('.');
  }
  return path;
}

/** Every key of m passed through toKey; two keys that meet keep both texts. */
export function keyed(m: Record<string, string>, rows: RowMap, d: Draft): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [p, t] of Object.entries(m)) {
    const k = toKey(p, rows, d);
    out[k] = out[k] === undefined ? t : `${out[k]} ${t}`;
  }
  return out;
}

export interface Prepared {
  doc: Stream;
  rows: RowMap;
  errors: Record<string, string>;
  warnings: Record<string, string>;
}

/**
 * Save's first press on the form: the checks of rowChecks, then the
 * document, then validate and warnings on it, every key a draft key.
 */
export function prepare(d: Draft, ctx: CheckContext): Prepared {
  const rows = rowMap(d);
  const own = { ...headerRowChecks(d, ctx), ...rowChecks(d, ctx.v201 !== false) };
  const doc = toDoc(d, ctx.base);
  const errors = { ...keyed(validate(doc, ctx, { headerRows: false }), rows, d), ...own };
  // A kind chosen with nothing filled in says so on its field; the document's "neither" is the same fault.
  if (
    (own['transcode.watermark.image'] !== undefined || own['transcode.watermark.text'] !== undefined) &&
    errors['transcode.watermark'] === TEXT.wmNeither
  )
    delete errors['transcode.watermark'];
  return { doc, rows, errors, warnings: keyed(warnings(doc, ctx), rows, d) };
}

/**
 * m without the keys of a removed row: the row's key itself and every key
 * under it (inputs.@r9, inputs.@r9.url, inputs.@r9.headers.@r12.name).
 */
export function dropRow(m: Record<string, string>, rowKey: string): Record<string, string> {
  return Object.fromEntries(Object.entries(m).filter(([k]) => k !== rowKey && !k.startsWith(`${rowKey}.`)));
}

/** The draft key's row index in its list, for its label (Input 3), or -1. */
export function rowIndex(d: Draft, key: string): number {
  const m = /^(inputs|outputs\.push|transcode\.renditions)\.@([^.]+)/.exec(key);
  if (m === null) return -1;
  const list = m[1] === 'inputs' ? d.inputs : m[1] === 'outputs.push' ? d.outputs?.push : d.renditions;
  return (list ?? []).findIndex((r) => r.id === m[2]);
}

/** d with new row ids: a draft kept across a sign-in meets a counter that started again. */
export function withNewIds(d: Draft): Draft {
  const out: Draft = { ...d };
  if (d.inputs !== undefined)
    out.inputs = d.inputs.map((r) => ({
      ...r,
      id: newRowId(),
      headers: r.headers.map((h) => ({ ...h, id: newRowId() })),
    }));
  if (d.outputs !== undefined)
    out.outputs = { ...d.outputs, push: d.outputs.push.map((p) => ({ ...p, id: newRowId() })) };
  if (d.renditions !== undefined) out.renditions = d.renditions.map((r) => ({ ...r, id: newRowId() }));
  return out;
}
