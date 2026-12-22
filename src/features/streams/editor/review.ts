import type { Dvr, LiveSegments, Push, Transcode, TranscodeVideo } from '../../../api/contract';
import type { Stream } from '../../../api/queries';
import { MASK, redactText, redactTyped } from '../../../lib/redact';
import { type Unit, unitsFor } from '../../../lib/x13';
import { ALL_OUTPUTS, type OutputName } from '../../play/urls';
import { SECTIONS, type SectionId } from '../config/sections';
import { DEFAULT_SEGMENT_SEC, DEFAULT_WINDOW, liveOf } from '../config/segments';
import { formatLeaf } from '../config/values';
import { canonical, clone, protectionLost, sameDoc, setUnit, unitValue, writes } from '../inherit';
import { OUTPUT_LABEL } from '../rows';
import { normalRung } from './codecs';
import { type CheckContext, effectiveUnit } from './effective';
import { FIELD_SPECS, type ObjectPath, specPath, unknownIn, unknownKeys } from './fields';

/**
 * What the review step shows, all pure: the document with no secret in
 * it (reviewDoc), what changes per section (changeLines), and what should
 * happen (effectsOf, mirroring spec.Diff in internal/spec/diff.go).
 */

type Input = NonNullable<Stream['inputs']>[number];
type Rendition = NonNullable<NonNullable<Stream['transcode']>['renditions']>[number];

/**
 * Every input and push URL of the documents the API sent (the base,
 * /resolved, after a 412 the fresh record): the server's redacted forms,
 * safe to show as they are.
 */
export function knownUrls(...docs: (Stream | null | undefined)[]): ReadonlySet<string> {
  const out = new Set<string>();
  for (const d of docs) {
    for (const i of d?.inputs ?? []) if (typeof i.url === 'string') out.add(i.url);
    for (const p of d?.outputs?.push ?? []) if (typeof p.url === 'string') out.add(p.url);
  }
  return out;
}

/** A URL as the review shows it: a known one as it is, a typed one as the server would show it, marked. */
export function showUrl(url: string, known: ReadonlySet<string>): string {
  if (known.has(url)) return url;
  const r = redactTyped(url);
  return r === url ? r : `${r} (replaced)`;
}

const REPLACED = '(replaced)';

/**
 * doc with no secret shown: a passphrase or header value that is xxxxx
 * stays, any other becomes (replaced); a URL the API sent stays, a typed
 * one goes through redactTyped; the texts for people go through redactText,
 * as the server shows them. A stored document comes back unchanged.
 */
export function reviewDoc(doc: Stream, known: ReadonlySet<string>): Stream {
  const out = clone(doc) as Stream;
  if (typeof out.title === 'string') out.title = redactText(out.title);
  if (typeof out.description === 'string') out.description = redactText(out.description);
  if (Array.isArray(out.tags)) out.tags = out.tags.map((t) => (typeof t === 'string' ? redactText(t) : t));
  const o = out.outputs as Record<string, unknown> | undefined;
  if (o !== undefined) {
    const p = o.srt_passphrase;
    if (typeof p === 'string' && p !== '' && p !== MASK) o.srt_passphrase = REPLACED;
    else if (p !== undefined && typeof p !== 'string') o.srt_passphrase = REPLACED;
    if (Array.isArray(o.push))
      o.push = o.push.map((x: { url?: unknown; name?: unknown }) => ({
        ...x,
        ...(typeof x?.url === 'string' ? { url: showUrl(x.url, known) } : {}),
        ...(typeof x?.name === 'string' ? { name: redactText(x.name) } : {}),
      }));
  }
  if (Array.isArray(out.inputs))
    out.inputs = out.inputs.map((i) => {
      const r = { ...i } as Record<string, unknown>;
      if (typeof r.url === 'string') r.url = showUrl(r.url, known);
      if (r.headers !== null && typeof r.headers === 'object')
        r.headers = Object.fromEntries(
          Object.entries(r.headers as Record<string, unknown>).map(([k, v]) => [k, v === MASK ? MASK : REPLACED]),
        );
      return r as Input;
    });
  return out;
}

/** The document in canonical key order, pretty-printed: the diff shows changes, not key order. */
export function prettyDoc(doc: Stream): string {
  return `${JSON.stringify(JSON.parse(canonical(doc) ?? '{}'), null, 2)}\n`;
}

/** Each unit's title in the review's lines. */
const UNIT_TITLE: Record<Unit, string> = {
  inputs: 'Inputs',
  layout: 'Tracks',
  audio_language: 'Language tag',
  outputs: 'Outputs',
  'transcode.renditions': 'Renditions',
  'transcode.audio': 'Audio',
  'transcode.watermark': 'Watermark',
  'transcode.video': 'Video',
  dvr: 'Recording (DVR)',
  live: 'Live segments',
  thumbnail: 'Thumbnail',
  playback_policy: 'Playback policy',
};

const LABEL = new Map(FIELD_SPECS.map((s) => [s.path, s.label]));

/** Rows matched: first the pairs known, then by equal content, by each of keys and by index; the rest added or removed. */
function matchRows<T>(
  before: readonly T[],
  after: readonly T[],
  keys: readonly ((t: T) => string)[] = [],
  known: readonly [number, number][] = [],
) {
  const usedB = new Set(known.map(([i]) => i));
  const pairs = [...known];
  const usedA = new Set(known.map(([, j]) => j));
  let left = after.map((_, j) => j).filter((j) => !usedA.has(j));
  for (const key of [canonical as (t: T) => string, ...keys])
    left = left.filter((j) => {
      const i = before.findIndex((b, k) => !usedB.has(k) && key(b) === key(after[j] as T));
      if (i < 0) return true;
      usedB.add(i);
      pairs.push([i, j]);
      return false;
    });
  const added: number[] = [];
  for (const j of left) {
    if (j < before.length && !usedB.has(j)) {
      usedB.add(j);
      pairs.push([j, j]);
    } else added.push(j);
  }
  const removed = before.map((_, i) => i).filter((i) => !usedB.has(i));
  return { pairs: pairs.sort((x, y) => x[1] - y[1]), added, removed };
}

const UNKNOWN = Symbol('unknown');
type Value = unknown | typeof UNKNOWN;

const get = (o: unknown, k: string): unknown =>
  o !== null && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined;

/**
 * The lines of the keys that this console does not know, of the object at
 * path: that each came, went or changed. Its value is not said, since
 * nothing here knows what it holds; the document below shows it as the
 * server sent it, or as it was typed in the JSON.
 */
function unknownLines(path: ObjectPath, b: unknown, a: unknown, prefix = ''): string[] {
  const was = unknownKeys(b, path) ?? {};
  const is = unknownKeys(a, path) ?? {};
  return [...new Set([...Object.keys(was), ...Object.keys(is)])]
    .filter((k) => canonical(was[k]) !== canonical(is[k]))
    .map((k) => `${prefix}${k}: ${!Object.hasOwn(was, k) ? 'added' : !Object.hasOwn(is, k) ? 'removed' : 'changed'}`);
}

/** The units that are objects of fields: the others are lists of rows, or one value. */
const OBJECT_UNITS: readonly (Unit & ObjectPath)[] = [
  'outputs',
  'transcode.audio',
  'transcode.watermark',
  'transcode.video',
  'dvr',
  'live',
  'thumbnail',
];

/**
 * What changes, per section in SECTIONS order, worded as the stream
 * page's cards word values (formatLeaf; an absent leaf reads as its zero
 * value). resolved gives the values of the units the base inherits, so
 * clearing an inherited tag reads "Language tag: en → Not declared". A
 * kept secret gives no line; a typed URL shows as the server would show
 * it, marked (replaced). For a new stream (base {}), every set field is a
 * line.
 */
export function changeLines(
  base: Stream,
  doc: Stream,
  known: ReadonlySet<string>,
  resolved?: Stream,
): { section: SectionId; lines: string[] }[] {
  const isNew = Object.keys(base).length === 0 && resolved === undefined;
  const t = doc.template ?? '';
  const tBase = base.template ?? '';
  const before = (u: Unit): unknown =>
    writes(base, u) ? unitValue(base, u) : resolved !== undefined && tBase !== '' ? unitValue(resolved, u) : undefined;
  const after = (u: Unit): Value => {
    if (writes(doc, u)) return unitValue(doc, u);
    if (t === '') return undefined;
    if (t === tBase && !writes(base, u) && resolved !== undefined) return unitValue(resolved, u);
    return UNKNOWN;
  };
  const leafLine = (label: string, path: string, a: unknown, b: unknown, ha: Stream, hb: Stream): string | null => {
    const wa = formatLeaf(path, a, ha);
    const wb = formatLeaf(path, b, hb);
    if (isNew) return b === undefined || b === false || b === '' ? null : `${label}: ${wb}`;
    return wa === wb ? null : `${label}: ${wa} → ${wb}`;
  };
  /** A text for people: as the server would show it, and marked when all that changed is what is not shown. */
  const textLine = (p: 'title' | 'tags'): string | null => {
    const was = proseOf(base[p]);
    const is = proseOf(doc[p]);
    if (canonical(was) === canonical(is)) return null;
    const wa = formatLeaf(p, was, {});
    const wb = formatLeaf(p, is, {});
    const label = LABEL.get(p) ?? p;
    if (isNew) return `${label}: ${wb}`;
    return wa === wb ? `${label}: ${wb} (replaced)` : `${label}: ${wa} → ${wb}`;
  };
  const out: { section: SectionId; lines: string[] }[] = [];
  const done = new Set<Unit>();

  for (const sec of SECTIONS) {
    const lines: string[] = [];
    if (sec.id === 'general') {
      const leaf = (p: 'name' | 'template' | 'disabled') => leafLine(LABEL.get(p) ?? p, p, base[p], doc[p], base, doc);
      const all = [
        leaf('name'),
        textLine('title'),
        descriptionLine(base.description ?? '', doc.description ?? ''),
        textLine('tags'),
        leaf('template'),
        leaf('disabled'),
      ];
      lines.push(...all.filter((l) => l !== null), ...unknownLines('', base, doc));
    }
    if (sec.id === 'transcoder') lines.push(...unknownLines('transcode', base.transcode, doc.transcode, 'transcode.'));
    for (const u of sec.units) {
      const b = before(u);
      const a = after(u);
      if (!done.has(u) && t !== '' && !isNew) {
        if (!writes(base, u) && writes(doc, u) && t === tBase)
          lines.push(`${UNIT_TITLE[u]}: written here, no longer inherited from ${t}`);
        if (writes(base, u) && !writes(doc, u)) lines.push(`${UNIT_TITLE[u]}: from ${t} again`);
      }
      const first = !done.has(u);
      done.add(u);
      if (a === UNKNOWN) continue;
      const hb = setUnit({}, u, b);
      const ha = setUnit({}, u, a);
      if (sec.id === 'inputs') lines.push(...inputLines(b as Input[] | undefined, a as Input[] | undefined, known));
      else if (sec.id === 'push')
        lines.push(...pushLines(get(b, 'push') as Push[] | undefined, get(a, 'push') as Push[] | undefined, known));
      else if (sec.id === 'transcoder' && u === 'transcode.renditions')
        lines.push(...rungLines(b as Rendition[] | undefined, a as Rendition[] | undefined, isNew));
      else
        for (const p of sec.paths) {
          if (p.includes('[]')) continue;
          if (p !== u && !p.startsWith(`${u}.`)) continue;
          if (p === 'outputs.srt_passphrase') {
            const l = secretLine(get(b, 'srt_passphrase'), get(a, 'srt_passphrase'));
            if (l !== null) lines.push(`SRT passphrase: ${l}`);
            continue;
          }
          const key = p === u ? null : p.slice(u.length + 1);
          const vb = key === null ? b : get(b, key);
          const va = key === null ? a : get(a, key);
          // The default margin's words follow the position: with none written, none changed.
          if (p.startsWith(`${WM}.margin_`) && vb === undefined && va === undefined) continue;
          const l = leafLine(LABEL.get(p) ?? p, p, vb, va, hb, ha);
          if (l !== null) lines.push(l);
        }
      const at = first ? OBJECT_UNITS.find((x) => x === u) : undefined;
      if (at !== undefined) lines.push(...unknownLines(at, b, a, `${at}.`));
    }
    if (lines.length > 0) out.push({ section: sec.id, lines });
  }
  return out;
}

const WM: Unit = 'transcode.watermark';

/** A text for people, or a list of them, with an empty one read as none. */
const proseOf = (v: string | string[] | undefined) => (v === undefined || v.length === 0 ? undefined : v);

/** The description's line: that it changed, since the document below shows the text. */
function descriptionLine(b: string, a: string): string | null {
  if (a === b) return null;
  return `Description: ${b === '' ? 'written' : a === '' ? 'removed' : 'changed'}`;
}

function secretLine(b: unknown, a: unknown): string | null {
  const had = typeof b === 'string' && b !== '';
  const has = typeof a === 'string' && a !== '';
  if (!has) return had ? 'removed' : null;
  if (a === MASK) return had ? null : 'set';
  return had ? 'replaced' : 'set';
}

const INPUT_FIELDS: readonly [keyof Input, string, string][] = [
  ['timeout_sec', 'inputs.0.timeout_sec', 'Start limit (s)'],
  ['program', 'inputs.0.program', 'MPEG-TS program'],
  ['pids', 'inputs.0.pids', 'PIDs to keep'],
];

function inputLines(b: Input[] | undefined, a: Input[] | undefined, known: ReadonlySet<string>): string[] {
  const before = b ?? [];
  const after = a ?? [];
  const { pairs, added, removed } = matchRows(before, after);
  const lines: string[] = [];
  for (const j of added) lines.push(`Input ${j + 1} added: ${showUrl(after[j]?.url ?? '', known)}`);
  for (const i of removed) lines.push(`Input ${i + 1} removed: ${showUrl(before[i]?.url ?? '', known)}`);
  for (const [i, j] of pairs) {
    const x = before[i] as Input;
    const y = after[j] as Input;
    if (canonical(x) === canonical(y)) {
      if (i !== j) lines.push(`Input ${i + 1} moved to ${j + 1}`);
      continue;
    }
    const row = `Input ${j + 1}`;
    if (x.url !== y.url) lines.push(`${row}: URL ${showUrl(x.url, known)} → ${showUrl(y.url, known)}`);
    for (const [k, path, label] of INPUT_FIELDS) {
      const wa = formatLeaf(path, x[k], {});
      const wb = formatLeaf(path, y[k], {});
      if (wa !== wb) lines.push(`${row}: ${label}: ${wa} → ${wb}`);
    }
    const hx = x.headers ?? {};
    const hy = y.headers ?? {};
    for (const n of Object.keys(hy)) {
      if (!(n in hx)) lines.push(`${row}, header ${n}: added`);
      else if (hy[n] !== MASK && hy[n] !== hx[n]) lines.push(`${row}, header ${n}: value replaced`);
    }
    for (const n of Object.keys(hx)) if (!(n in hy)) lines.push(`${row}, header ${n}: removed`);
    lines.push(...unknownLines('inputs[]', x, y, `${row}: `));
  }
  return lines;
}

/** A push row by its URL and name: a switch stays the same row through a move. */
const pushKey = (p: Push) => canonical([p.url, p.name ?? '']);

/**
 * Two lists of pushes matched as the server gives their keys back
 * (spec.KeepPushes): of those that show one URL, first the ones whose name
 * one entry on each side has, wherever either stands; then the rest in
 * order, when each side has as many. So a first name, and a switch, is an
 * edit of its row and never a move. When the counts differ, those of one
 * name are paired so where they can be, and matchRows takes what is left.
 */
function matchPushRows(before: readonly Push[], after: readonly Push[]) {
  const pairs: [number, number][] = [];
  const free = (l: readonly Push[], side: 0 | 1, is: (p: Push) => boolean) =>
    l.flatMap((p, i) => (is(p) && !pairs.some((x) => x[side] === i) ? [i] : []));
  /** Pairs the entries that is picks, in order, when both sides have as many of them, and at most max. */
  const pair = (is: (p: Push) => boolean, max = Number.POSITIVE_INFINITY) => {
    const b = free(before, 0, is);
    const a = free(after, 1, is);
    if (a.length === b.length && a.length <= max) pairs.push(...b.map((i, n): [number, number] => [i, a[n] as number]));
  };
  for (const url of new Set(after.map((p) => p.url))) {
    const names = new Set(after.filter((p) => p.url === url).map((p) => p.name ?? ''));
    const named = (n: string) => (p: Push) => p.url === url && (p.name ?? '') === n;
    for (const n of names) if (n !== '') pair(named(n), 1);
    pair((p) => p.url === url);
    for (const n of names) pair(named(n));
  }
  return matchRows(before, after, [pushKey, (p) => p.url], pairs);
}

/** A push in a line: its number, and its name when it has one. */
const pushWord = (p: Push | undefined, i: number) =>
  (p?.name ?? '') === '' ? `Push ${i + 1}` : `Push ${i + 1} (${redactText(p?.name ?? '')})`;

function pushLines(b: Push[] | undefined, a: Push[] | undefined, known: ReadonlySet<string>): string[] {
  const before = b ?? [];
  const after = a ?? [];
  const { pairs, added, removed } = matchPushRows(before, after);
  const lines: string[] = [];
  for (const j of added)
    lines.push(
      `${pushWord(after[j], j)} added${after[j]?.disabled === true ? ', switched off' : ''}: ${showUrl(after[j]?.url ?? '', known)}`,
    );
  for (const i of removed) lines.push(`${pushWord(before[i], i)} removed: ${showUrl(before[i]?.url ?? '', known)}`);
  for (const [i, j] of pairs) {
    const x = before[i];
    const y = after[j];
    const row = `Push ${j + 1}`;
    if (i !== j) lines.push(`Push ${i + 1} moved to ${j + 1}`);
    if (x?.url !== y?.url) lines.push(`${row}: URL ${showUrl(x?.url ?? '', known)} → ${showUrl(y?.url ?? '', known)}`);
    const wa = formatLeaf('outputs.push.0.name', x?.name, {});
    const wb = formatLeaf('outputs.push.0.name', y?.name, {});
    if (wa !== wb) lines.push(`${row}: Name: ${wa} → ${wb}`);
    if ((x?.disabled === true) !== (y?.disabled === true))
      lines.push(`${pushWord(y, j)}: switched ${y?.disabled === true ? 'off' : 'on'}`);
    lines.push(...unknownLines('outputs.push[]', x, y, `${row}: `));
  }
  return lines;
}

const RUNG_KEYS = [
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
] as const;

function rungLines(b: Rendition[] | undefined, a: Rendition[] | undefined, isNew: boolean): string[] {
  const before = b ?? [];
  const after = a ?? [];
  const { pairs, added, removed } = matchRows(before, after);
  const lines: string[] = [];
  for (const j of added) lines.push(`Rendition ${j + 1} added: ${after[j]?.label ?? ''}`);
  for (const i of removed) lines.push(`Rendition ${i + 1} removed: ${before[i]?.label ?? ''}`);
  if (isNew) return lines;
  for (const [i, j] of pairs) {
    const x = before[i] as Rendition;
    const y = after[j] as Rendition;
    if (canonical(x) === canonical(y)) {
      if (i !== j) lines.push(`Rendition ${i + 1} moved to ${j + 1}`);
      continue;
    }
    const row = `Rendition ${j + 1}`;
    const hx = { transcode: { renditions: [x] } } as Stream;
    const hy = { transcode: { renditions: [y] } } as Stream;
    if (x.label !== y.label) lines.push(`${row}: Label: ${x.label} → ${y.label}`);
    for (const k of RUNG_KEYS) {
      const path = `transcode.renditions.0.${k}`;
      const wa = formatLeaf(path, x[k], hx);
      const wb = formatLeaf(path, y[k], hy);
      if (wa !== wb) lines.push(`${row}: ${LABEL.get(`transcode.renditions[].${k}`) ?? k}: ${wa} → ${wb}`);
    }
    lines.push(...unknownLines('transcode.renditions[]', x, y, `${row}: `));
  }
  return lines;
}

/** The last line of what should happen. */
export const EFFECTS_NOTE = "The server's answer after the save says what it did.";

/** The review's line when the transcoder's settings change (every rung, the audio or the video settings). */
export const REBUILD_LINE =
  'The transcoder restarts with the new settings: every viewer reconnects, and recordings start a new segment.';
/** The review's line when the transcoder's settings are written out and stay what they were (D9). */
export const DEFAULTS_LINE = 'No effect on the running stream: these are the defaults.';

/** The review's line when only the texts for people change: nothing that runs reads them (applied: metadata). */
export const METADATA_LINE =
  'Only the title, the description or the tags change: nothing that runs is touched, and no viewer notices.';
/** The review's line when the length of the live segments changes. */
export const SEGMENT_LINE =
  'HLS and DASH: the open segment and every later one take the new length, and the playlists list more segments for a minute or so.';
/** The review's line when only the number of segments listed changes. */
export const WINDOW_LINE =
  'HLS and DASH playlists list the new number of segments: a shorter list drops the oldest at once.';
/** The review's line when the renditions recorded change in a recording that goes on. */
export const RECORD_LINE =
  'The recording goes on with the new renditions from the next segment. What is recorded stays as it is.';
/** The review's lines when the audio's gain changes: applied to the audio that is encoded, and nothing beside a copy. */
export const GAIN_LINE = 'The audio moves to the new level with no break.';
export const GAIN_COPY_LINE = "The gain does nothing while the source's audio is copied.";
/** The review's line when push targets are named or moved, and none starts or stops. */
export const PUSH_KEPT_LINE = 'No push reconnects.';

/** The review's line when the playback policy changes: the server applies it as it applies the outputs. */
export const POLICY_LINE =
  'The playback policy changes at once: no restart. Viewers it refuses are disconnected within a second (HTTP-TS, RTMP, RTSP, SRT) or at their next request (HLS, DASH).';
/** The review's line when the stream is left with no playback policy: nobody is refused by it. */
export const POLICY_GONE_LINE = 'The playback policy goes at once: no restart.';

/** o without its zero values, or undefined when nothing is left: a unit that sets nothing. */
function setFields(o: object | undefined): object | undefined {
  const kept = Object.entries(o ?? {}).filter(([, v]) => v !== undefined && v !== '' && v !== 0 && v !== false);
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

/** The video settings with their defaults, progressive and 0, left out (D9). */
const normalVideo = (v: TranscodeVideo | undefined) =>
  setFields(v?.deinterlace === 'progressive' ? { ...v, deinterlace: '' } : v);

/**
 * Whether two transcode blocks differ after D9 normalisation (normalRung
 * on every rung, video defaults left out). A block without a rung runs
 * nothing, and neither the watermark nor the audio's gain is compared:
 * both are applied live. v201
 * false compares the rungs as an older server does, which knows no
 * written default.
 */
export function transcodeChanged(before: Transcode | undefined, after: Transcode | undefined, v201 = true): boolean {
  const normal = (t: Transcode | undefined) => {
    const rungs = t?.renditions ?? [];
    if (t === undefined || rungs.length === 0) return undefined;
    return {
      rungs: v201 ? rungs.map(normalRung) : rungs,
      audio: setFields({ ...t.audio, gain_db: 0 }),
      video: normalVideo(t.video),
    };
  };
  return canonical(normal(before)) !== canonical(normal(after));
}

/** The audio's gain that a transcode block writes, 0 for none. */
const gainOf = (t: Transcode) => t.audio?.gain_db ?? 0;

/**
 * Whether any push starts or stops between two lists: a URL that is
 * switched on in one of them only, or a target switched under a URL that
 * others show too.
 */
function pushesTurn(b: readonly Push[], a: readonly Push[]): boolean {
  const on = (l: readonly Push[]) =>
    canonical(
      l
        .filter((p) => p.disabled !== true)
        .map((p) => p.url)
        .sort(),
    );
  if (on(b) !== on(a)) return true;
  return matchPushRows(b, a).pairs.some(
    ([i, j]) => b[i]?.url === a[j]?.url && (b[i]?.disabled === true) !== (a[j]?.disabled === true),
  );
}

/** Whether two documents hold the same title, description and tags (spec.SameMetadata). */
const sameMetadata = (a: Stream, b: Stream) =>
  (a.title ?? '') === (b.title ?? '') &&
  (a.description ?? '') === (b.description ?? '') &&
  canonical(a.tags ?? []) === canonical(b.tags ?? []);

/** s without the texts for people. */
function withoutTexts(s: Stream): Stream {
  const { title: _t, description: _d, tags: _g, ...rest } = s;
  return rest as Stream;
}

/** The outputs that carry no AV1, in the server's order: two are MPEG-TS, and RTSP has no payload for it. */
const NO_AV1 = ['httpts', 'srt', 'rtsp'] as const;

/** Whether a rung is encoded as AV1. */
export const isAv1 = (r: Rendition) => r.copy !== true && r.codec === 'av1';

/** The ladder and the outputs the stream would run after a save of doc; null where one is not known. */
function carried(doc: Stream, ctx: CheckContext) {
  if (ctx.v201 === false) return { ladder: null, outputs: null };
  const l = effectiveUnit(doc, ctx, 'transcode.renditions');
  const o = effectiveUnit(doc, ctx, 'outputs');
  return {
    ladder: l.known ? (Array.isArray(l.value) ? (l.value as Rendition[]) : []) : null,
    outputs: o.known ? ((o.value ?? {}) as NonNullable<Stream['outputs']>) : null,
  };
}

/** The outputs on that cannot carry the ladder's AV1 rungs: none without such a rung, or with a unit not known. */
export function refusingOutputs(doc: Stream, ctx: CheckContext): (typeof NO_AV1)[number][] {
  const { ladder, outputs } = carried(doc, ctx);
  return ladder?.some(isAv1) === true ? NO_AV1.filter((o) => outputs?.[o] === true) : [];
}

/**
 * The carriage lines for the stream as it would run after a save of doc:
 * AV1 rungs and the outputs that cannot carry them. Both units are read
 * through effectiveUnit, so outputs or a ladder inherited from the template
 * count. A unit that is not known (a new stream with a template, a template
 * change) adds nothing: the server's 422 judges it at Save. An older server
 * has no codecs, so nothing is said for it.
 */
export function carriageLines(doc: Stream, ctx: CheckContext): { errors: string[]; notes: string[] } {
  const { ladder, outputs } = carried(doc, ctx);
  const refusing = refusingOutputs(doc, ctx).map((o) => OUTPUT_LABEL[o]);
  const errors =
    refusing.length === 0
      ? []
      : [`AV1 cannot go out on ${refusing.join(', ')}: turn those outputs off, or choose H.264 or H.265.`];
  const notes: string[] = [];
  if (ladder?.some(isAv1) === true && outputs?.hls === true)
    notes.push(
      'With HLS on, AV1 renditions are served only as fMP4 (cmaf/): players that read hls/ get the H.264 and H.265 renditions.',
    );
  if (ladder?.some((r) => r.copy !== true && r.encoder === 'nvenc' && (r.b_frames ?? 0) > 0) === true)
    notes.push('NVENC may encode fewer B-frames than asked on some GPUs; the stream page shows B-frame caps.');
  return { errors, notes };
}

/**
 * The review's own notes on doc, under "Check these": the playback policy
 * the save drops or may drop, then carriageLines' notes. They never block a save.
 */
export function reviewNotes(doc: Stream, ctx: CheckContext): string[] {
  const lost = ctx.resolved === undefined ? [] : protectionLost(ctx.resolved, doc, ['playback_policy'], ctx.base);
  return [...lost, ...carriageLines(doc, ctx).notes];
}

/** spec.Diff's normalising: a unit that does nothing is none. ladder: the side has renditions. */
function norm(unit: Unit, v: unknown, ladder: boolean): unknown {
  if (v === undefined || v === null) return undefined;
  const empty = typeof v === 'object' && Object.keys(v).length === 0;
  switch (unit) {
    case 'layout': {
      const l = Array.isArray(v) ? (v as string[]) : [];
      return l.length === 0 || (l.includes('video') && l.includes('audio')) ? undefined : [...l].sort();
    }
    case 'audio_language':
    case 'playback_policy':
      return v === '' ? undefined : v;
    case 'dvr': {
      if ((get(v, 'retention_hours') ?? 0) === 0) return undefined;
      const { renditions, ...rest } = v as Dvr;
      return setFields(renditions === 'all' ? rest : { ...rest, renditions });
    }
    case 'live': {
      const l = liveOf(v as LiveSegments);
      return l.segment_sec === DEFAULT_SEGMENT_SEC && l.window_segments === DEFAULT_WINDOW ? undefined : l;
    }
    case 'thumbnail':
      return (get(v, 'interval_sec') ?? 0) === 0 ? undefined : v;
    case 'transcode.renditions':
      return Array.isArray(v) && v.length === 0 ? undefined : v;
    case 'transcode.watermark':
      return !ladder || empty ? undefined : v;
    default:
      return empty ? undefined : v;
  }
}

/** The review's line when a setting changes that this console does not know, beside what it does know. */
export const unknownEffect = (keys: readonly string[]) =>
  `The server decides what this does: this console does not know ${keys.join(', ')}.`;

/** The keys unknown to this console that differ between two documents, rows as []: a row that only moved changes none. */
function unknownChanged(b: Stream, a: Stream): string[] {
  const values = (s: Stream) => {
    const out = new Map<string, string[]>();
    for (const u of unknownIn(s)) {
      const p = specPath(u.path);
      out.set(p, [...(out.get(p) ?? []), canonical(u.value)].sort());
    }
    return out;
  };
  const vb = values(b);
  const va = values(a);
  return [...new Set([...vb.keys(), ...va.keys()])].filter((p) => canonical(vb.get(p)) !== canonical(va.get(p)));
}

/** What the running stream does when nothing it runs changes. */
const NOTHING = 'Nothing changes in how it runs.';

/** The lines that say a save leaves the run alone, which is not known while an unknown setting changes too. */
const NO_EFFECT: readonly string[] = [NOTHING, METADATA_LINE, DEFAULTS_LINE];

/**
 * What should happen when doc is saved over base (null for a new stream),
 * mirroring spec.Diff on the effective documents: every unit own or
 * inherited (effectiveUnit). When a unit is unknown, the server decides.
 */
export function effectsOf(base: Stream | null, doc: Stream, ctx: CheckContext): string[] {
  const dOff = doc.disabled === true;
  if (base === null)
    return [
      dOff
        ? 'It is created disabled: nothing runs.'
        : 'It is created and starts. The server checks it first (listeners, transcoder, assets) and can refuse it.',
    ];
  const bOff = base.disabled === true;
  if (bOff && dOff)
    return !sameMetadata(base, doc) && sameDoc(withoutTexts(base), withoutTexts(doc))
      ? [METADATA_LINE]
      : ['It stays disabled: nothing runs, and the server checks it against this server only when it is enabled.'];
  if (!bOff && dOff) return ['It stops: its viewers and its publisher are cut off. It stays in the config.'];
  if (bOff && !dOff)
    return ['It starts. The server checks it first (listeners, transcoder, assets) and can refuse it.'];

  const beforeOf = (u: Unit): unknown =>
    writes(base, u)
      ? unitValue(base, u)
      : (base.template ?? '') === ''
        ? undefined
        : ctx.resolved === undefined
          ? undefined
          : unitValue(ctx.resolved, u);
  const unknown: Unit[] = [];
  const b = new Map<Unit, unknown>();
  const a = new Map<Unit, unknown>();
  // An older server has no video settings and no playback policy to decide on.
  const units = unitsFor(ctx.v201 !== false).map((u) => u.unit);
  for (const u of units) {
    b.set(u, beforeOf(u));
    const e = effectiveUnit(doc, ctx, u);
    if (e.known) a.set(u, e.value);
    else unknown.push(u);
  }
  if (unknown.length > 0)
    return [
      `The server decides how this applies: ${doc.template ?? ''}'s values for ${unknown.join(', ')} are read only after the save.`,
    ];
  const whole = (s: Stream, m: Map<Unit, unknown>) => units.reduce((x, u) => setUnit(x, u, m.get(u)), s);
  const moved = unknownChanged(whole(base, b), whole(doc, a));
  const known = knownEffects(base, doc, ctx, units, b, a);
  if (moved.length === 0) return known;
  return [...known.filter((l) => !NO_EFFECT.includes(l)), unknownEffect(moved)];
}

/** effectsOf for a stream that runs, by its units before (b) and after (a), as far as this console knows them. */
function knownEffects(
  base: Stream,
  doc: Stream,
  ctx: CheckContext,
  units: readonly Unit[],
  b: ReadonlyMap<Unit, unknown>,
  a: ReadonlyMap<Unit, unknown>,
): string[] {
  const ladderB = norm('transcode.renditions', b.get('transcode.renditions'), true) !== undefined;
  const ladderA = norm('transcode.renditions', a.get('transcode.renditions'), true) !== undefined;
  const nb = (u: Unit) => norm(u, b.get(u), ladderB);
  const na = (u: Unit) => norm(u, a.get(u), ladderA);
  // The transcoder's units but the watermark are compared as one block, by transcodeChanged.
  const changed = new Set(
    units.filter(
      (u) => (!u.startsWith('transcode.') || u === 'transcode.watermark') && canonical(nb(u)) !== canonical(na(u)),
    ),
  );
  const block = (m: ReadonlyMap<Unit, unknown>) =>
    ({
      renditions: m.get('transcode.renditions'),
      audio: m.get('transcode.audio'),
      video: m.get('transcode.video'),
    }) as Transcode;
  if (transcodeChanged(block(b), block(a), ctx.v201 !== false)) return [REBUILD_LINE];
  const rebuild = changed.has('layout') || changed.has('thumbnail');
  // The gain of a ladder's audio: what else of the block differs has rebuilt the stream above.
  const gain = ladderA && ladderB && gainOf(block(b)) !== gainOf(block(a));
  const live =
    gain || (['inputs', 'audio_language', 'dvr', 'live', 'transcode.watermark'] as const).some((u) => changed.has(u));

  if (rebuild) {
    const out = ['The stream is rebuilt: its viewers reconnect.'];
    if (ladderA || ladderB) out.push('The transcoder restarts.');
    return out;
  }
  const outputLines = (): string[] => {
    if (!changed.has('outputs')) return [];
    const ob = (b.get('outputs') ?? {}) as Record<string, unknown>;
    const oa = (a.get('outputs') ?? {}) as Record<string, unknown>;
    const out: string[] = [];
    for (const o of ALL_OUTPUTS as readonly OutputName[])
      if (ob[o] === true && oa[o] !== true) out.push(`Viewers of ${OUTPUT_LABEL[o]} are cut off.`);
    if (ob.play_auth !== true && oa.play_auth === true) out.push('Viewers without a play token are cut off.');
    const p = oa.srt_passphrase;
    if (typeof p === 'string' && p !== '' && p !== MASK) out.push('SRT players need the new passphrase.');
    if (canonical(ob.push ?? []) !== canonical(oa.push ?? []))
      out.push(
        pushesTurn((ob.push ?? []) as Push[], (oa.push ?? []) as Push[]) ? 'Pushes start or stop.' : PUSH_KEPT_LINE,
      );
    return out;
  };
  const policyLines = changed.has('playback_policy')
    ? [na('playback_policy') === undefined ? POLICY_GONE_LINE : POLICY_LINE]
    : [];
  if (live) {
    const out = ['Applied to the running stream: its viewers keep playing.'];
    if (changed.has('inputs')) out.push('The input in use may change.');
    if (changed.has('dvr')) {
      if (nb('dvr') === undefined) out.push('Recording starts.');
      else if (na('dvr') === undefined) out.push('Recording stops; what was recorded ages out.');
      else if (ladderA && canonical(get(nb('dvr'), 'renditions')) !== canonical(get(na('dvr'), 'renditions')))
        out.push(RECORD_LINE);
    }
    if (changed.has('live'))
      out.push(
        liveOf(b.get('live') as LiveSegments).segment_sec === liveOf(a.get('live') as LiveSegments).segment_sec
          ? WINDOW_LINE
          : SEGMENT_LINE,
      );
    if (gain) out.push(block(a).audio?.copy === true ? GAIN_COPY_LINE : GAIN_LINE);
    return [...out, ...outputLines(), ...policyLines];
  }
  if (changed.has('outputs')) return ['Applied in place: the stream keeps running.', ...outputLines(), ...policyLines];
  if (policyLines.length > 0) return policyLines;
  if (ladderA && canonical(block(b)) !== canonical(block(a))) return [DEFAULTS_LINE];
  if (!sameMetadata(base, doc)) return [METADATA_LINE];
  return [NOTHING];
}
