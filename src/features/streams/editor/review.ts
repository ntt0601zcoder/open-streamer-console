import type { Stream } from '../../../api/queries';
import { MASK, redactTyped } from '../../../lib/redact';
import type { Unit } from '../../../lib/x13';
import { ALL_OUTPUTS, type OutputName } from '../../play/urls';
import { SECTIONS, type SectionId } from '../config/sections';
import { formatLeaf } from '../config/values';
import { canonical, clone, setUnit, unitValue, writes } from '../inherit';
import { OUTPUT_LABEL } from '../rows';
import { type CheckContext, effectiveUnit } from './effective';
import { FIELD_SPECS } from './fields';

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
 * one goes through redactTyped. A stored document comes back unchanged.
 */
export function reviewDoc(doc: Stream, known: ReadonlySet<string>): Stream {
  const out = clone(doc) as Stream;
  const o = out.outputs as Record<string, unknown> | undefined;
  if (o !== undefined) {
    const p = o.srt_passphrase;
    if (typeof p === 'string' && p !== '' && p !== MASK) o.srt_passphrase = REPLACED;
    else if (p !== undefined && typeof p !== 'string') o.srt_passphrase = REPLACED;
    if (Array.isArray(o.push))
      o.push = o.push.map((x: { url?: unknown }) =>
        typeof x?.url === 'string' ? { ...x, url: showUrl(x.url, known) } : x,
      );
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
  dvr: 'Recording (DVR)',
  thumbnail: 'Thumbnail',
};

const LABEL = new Map(FIELD_SPECS.map((s) => [s.path, s.label]));

/** Rows matched: first by equal content, then by index; the rest added or removed. */
function matchRows<T>(before: readonly T[], after: readonly T[]) {
  const usedB = new Set<number>();
  const pairs: [number, number][] = [];
  const left: number[] = [];
  after.forEach((a, j) => {
    const i = before.findIndex((b, k) => !usedB.has(k) && canonical(b) === canonical(a));
    if (i >= 0) {
      usedB.add(i);
      pairs.push([i, j]);
    } else left.push(j);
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
  const out: { section: SectionId; lines: string[] }[] = [];
  const done = new Set<Unit>();

  for (const sec of SECTIONS) {
    const lines: string[] = [];
    if (sec.id === 'general') {
      for (const p of ['name', 'template', 'disabled'] as const) {
        const l = leafLine(LABEL.get(p) ?? p, p, base[p], doc[p], base, doc);
        if (l !== null) lines.push(l);
      }
    }
    for (const u of sec.units) {
      const b = before(u);
      const a = after(u);
      if (!done.has(u) && t !== '' && !isNew) {
        if (!writes(base, u) && writes(doc, u) && t === tBase)
          lines.push(`${UNIT_TITLE[u]}: written here, no longer inherited from ${t}`);
        if (writes(base, u) && !writes(doc, u)) lines.push(`${UNIT_TITLE[u]}: from ${t} again`);
      }
      done.add(u);
      if (a === UNKNOWN) continue;
      const hb = setUnit({}, u, b);
      const ha = setUnit({}, u, a);
      if (sec.id === 'inputs') lines.push(...inputLines(b as Input[] | undefined, a as Input[] | undefined, known));
      else if (sec.id === 'push')
        lines.push(
          ...pushLines(
            get(b, 'push') as { url: string }[] | undefined,
            get(a, 'push') as { url: string }[] | undefined,
            known,
          ),
        );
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
          const l = leafLine(LABEL.get(p) ?? p, p, vb, va, hb, ha);
          if (l !== null) lines.push(l);
        }
    }
    if (lines.length > 0) out.push({ section: sec.id, lines });
  }
  return out;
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
  }
  return lines;
}

function pushLines(
  b: { url: string }[] | undefined,
  a: { url: string }[] | undefined,
  known: ReadonlySet<string>,
): string[] {
  const before = b ?? [];
  const after = a ?? [];
  const { pairs, added, removed } = matchRows(before, after);
  const lines: string[] = [];
  for (const j of added) lines.push(`Push ${j + 1} added: ${showUrl(after[j]?.url ?? '', known)}`);
  for (const i of removed) lines.push(`Push ${i + 1} removed: ${showUrl(before[i]?.url ?? '', known)}`);
  for (const [i, j] of pairs) {
    const x = before[i]?.url ?? '';
    const y = after[j]?.url ?? '';
    if (x === y) {
      if (i !== j) lines.push(`Push ${i + 1} moved to ${j + 1}`);
    } else lines.push(`Push ${j + 1}: URL ${showUrl(x, known)} → ${showUrl(y, known)}`);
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
  }
  return lines;
}

/** The last line of what should happen. */
export const EFFECTS_NOTE = "The server's answer after the save says what it did.";

const ALL_UNITS: readonly Unit[] = [
  'inputs',
  'layout',
  'audio_language',
  'transcode.renditions',
  'transcode.audio',
  'transcode.watermark',
  'thumbnail',
  'dvr',
  'outputs',
];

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
      return v === '' ? undefined : v;
    case 'dvr':
      return (get(v, 'retention_hours') ?? 0) === 0 ? undefined : v;
    case 'thumbnail':
      return (get(v, 'interval_sec') ?? 0) === 0 ? undefined : v;
    case 'transcode.renditions':
      return Array.isArray(v) && v.length === 0 ? undefined : v;
    case 'transcode.audio':
    case 'transcode.watermark':
      return !ladder || empty ? undefined : v;
    default:
      return empty ? undefined : v;
  }
}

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
    return ['It stays disabled: nothing runs, and the server checks it against this server only when it is enabled.'];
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
  for (const u of ALL_UNITS) {
    b.set(u, beforeOf(u));
    const e = effectiveUnit(doc, ctx, u);
    if (e.known) a.set(u, e.value);
    else unknown.push(u);
  }
  if (unknown.length > 0)
    return [
      `The server decides how this applies: ${doc.template ?? ''}'s values for ${unknown.join(', ')} are read only after the save.`,
    ];
  const ladderB = norm('transcode.renditions', b.get('transcode.renditions'), true) !== undefined;
  const ladderA = norm('transcode.renditions', a.get('transcode.renditions'), true) !== undefined;
  const nb = (u: Unit) => norm(u, b.get(u), ladderB);
  const na = (u: Unit) => norm(u, a.get(u), ladderA);
  const changed = new Set(ALL_UNITS.filter((u) => canonical(nb(u)) !== canonical(na(u))));
  const rebuild =
    changed.has('layout') ||
    changed.has('transcode.renditions') ||
    changed.has('transcode.audio') ||
    changed.has('thumbnail') ||
    (changed.has('transcode.watermark') && !(ladderA && ladderB));
  const live =
    changed.has('inputs') || changed.has('audio_language') || changed.has('dvr') || changed.has('transcode.watermark');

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
    if (canonical(ob.push ?? []) !== canonical(oa.push ?? [])) out.push('Pushes start or stop.');
    return out;
  };
  if (live) {
    const out = ['Applied to the running stream: its viewers keep playing.'];
    if (changed.has('inputs')) out.push('The input in use may change.');
    if (changed.has('dvr')) {
      if (nb('dvr') === undefined) out.push('Recording starts.');
      else if (na('dvr') === undefined) out.push('Recording stops; what was recorded ages out.');
    }
    return [...out, ...outputLines()];
  }
  if (changed.has('outputs')) return ['Applied in place: the stream keeps running.', ...outputLines()];
  return ['Nothing changes in how it runs.'];
}
