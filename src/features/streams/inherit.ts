import type { Stream } from '../../api/queries';
import { UNITS, type Unit } from '../../lib/x13';

export type { Unit } from '../../lib/x13';

type Transcode = NonNullable<Stream['transcode']>;

/**
 * Units of a stream document (X13, C-2). A unit is written when:
 * inputs and layout are non-empty lists; renditions, audio, watermark and
 * video have their key inside transcode; every other unit has its key,
 * playback_policy "" (off) included. These
 * are pure functions on copies: nothing here changes its arguments.
 */

/** A deep copy of a JSON document. */
export function clone<T>(v: T): T {
  return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T);
}

/** The unit's value in s, or undefined when s does not write it. */
export function unitValue(s: Stream, unit: Unit): unknown {
  switch (unit) {
    case 'inputs':
      return s.inputs !== undefined && s.inputs.length > 0 ? s.inputs : undefined;
    case 'layout':
      return s.layout !== undefined && s.layout.length > 0 ? s.layout : undefined;
    case 'audio_language':
      return s.audio_language;
    case 'transcode.renditions':
      return s.transcode?.renditions;
    case 'transcode.audio':
      return s.transcode?.audio;
    case 'transcode.watermark':
      return s.transcode?.watermark;
    case 'transcode.video':
      return s.transcode?.video;
    case 'thumbnail':
      return s.thumbnail;
    case 'dvr':
      return s.dvr;
    case 'live':
      return s.live;
    case 'outputs':
      return s.outputs;
    case 'playback_policy':
      return s.playback_policy;
  }
}

/** Whether s writes unit. */
export function writes(s: Stream, unit: Unit): boolean {
  return unitValue(s, unit) !== undefined;
}

const TRANSCODE_KEY = {
  'transcode.renditions': 'renditions',
  'transcode.audio': 'audio',
  'transcode.watermark': 'watermark',
  'transcode.video': 'video',
} as const;

const inTranscode = (u: Unit): u is keyof typeof TRANSCODE_KEY => Object.hasOwn(TRANSCODE_KEY, u);

/** A copy of s with unit set to a copy of v, or left out when v is undefined. */
export function setUnit(s: Stream, unit: Unit, v: unknown): Stream {
  const out = clone(s);
  const val = clone(v);
  if (inTranscode(unit)) {
    const key = TRANSCODE_KEY[unit];
    const t: Record<string, unknown> = { ...(out.transcode ?? {}) };
    if (val === undefined) delete t[key];
    else t[key] = val;
    if (Object.keys(t).length === 0) delete out.transcode;
    else out.transcode = t as Transcode;
    return out;
  }
  const o = out as Record<string, unknown>;
  // An empty inputs or layout list is the same as none: leave the key out.
  if (val === undefined || ((unit === 'inputs' || unit === 'layout') && Array.isArray(val) && val.length === 0))
    delete o[unit];
  else o[unit] = val;
  return out;
}

/** The units resolved has and raw leaves out, when raw names a template: what the stream inherits now. */
export function inheritedUnits(raw: Stream, resolved: Stream): Unit[] {
  if ((raw.template ?? '') === '') return [];
  return UNITS.filter((u) => !writes(raw, u) && writes(resolved, u));
}

/** draft with resolved's whole unit copied in, masks included, so the server keeps the secrets it stands for. */
export function seedUnit(draft: Stream, resolved: Stream, unit: Unit): Stream {
  return setUnit(draft, unit, unitValue(resolved, unit));
}

/** The inherited units that after writes and before did not. */
export function writtenUnits(before: Stream, after: Stream, inherited: Unit[]): Unit[] {
  return inherited.filter((u) => !writes(before, u) && writes(after, u));
}

/** The message that refuses a template change made with an inherited unit's edit (N-5). */
export const TEMPLATE_FIRST = 'Change the template on its own first: save it, then edit the units it gives.';

export const NO_PLAY_TOKEN = 'This stream may no longer require a play token.';

/** The line that warns of a unit no longer inherited from template t. */
export function stopInheritingText(unit: Unit, template: string): string {
  return `This stream will stop inheriting ${unit} from template ${template}.`;
}

/** What a save of doc needs first, judged against the stored raw and its resolved document. */
export type SavePlan =
  | { kind: 'save'; doc: Stream }
  | { kind: 'refuse'; message: string }
  | { kind: 'template'; doc: Stream; lines: string[] }
  | { kind: 'inherit'; doc: Stream; units: Unit[]; template: string };

const tpl = (s: Stream) => s.template ?? '';

/**
 * The template confirm's lines (R3-4): the units inherited now and where
 * they come from after the change, then what protection may go. The
 * console cannot see a template's own units, so a new template may drop
 * protection as well as no template.
 */
export function templateLines(raw: Stream, resolved: Stream, doc: Stream, inherited: Unit[]): string[] {
  const from = tpl(raw);
  const to = tpl(doc);
  const lines = [
    `This stream inherits ${inherited.join(', ')} from ${from}.` +
      (to === '' ? ' After the change they are off.' : ` After the change they come from ${to}.`),
  ];
  if (inherited.includes('outputs')) {
    const play = resolved.outputs?.play_auth === true;
    const pass = (resolved.outputs?.srt_passphrase ?? '') !== '';
    if (play && pass) lines.push('This stream may no longer require a play token, and its SRT passphrase may go.');
    else if (play) lines.push(NO_PLAY_TOKEN);
    else if (pass) lines.push('Its SRT passphrase may go.');
  }
  // With no template it surely goes: protectionLost says that.
  if (to !== '' && inherited.includes('playback_policy') && (resolved.playback_policy ?? '') !== '')
    lines.push(POLICY_MAY_GO(resolved.playback_policy ?? ''));
  return lines;
}

/**
 * The checks every save of a stream's document passes, from the form and
 * from the JSON tab alike (R-CN13, N-5, R3-4, R4-6):
 * - a template change with an inherited unit's edit is refused;
 * - a template change alone is confirmed when the stream inherits a unit now;
 * - each newly written inherited unit is confirmed;
 * - anything else saves.
 */
export function planSave(raw: Stream, resolved: Stream, doc: Stream): SavePlan {
  const inherited = inheritedUnits(raw, resolved);
  const written = writtenUnits(raw, doc, inherited);
  if (tpl(raw) !== tpl(doc)) {
    if (written.length > 0) return { kind: 'refuse', message: TEMPLATE_FIRST };
    if (inherited.length > 0) return { kind: 'template', doc, lines: templateLines(raw, resolved, doc, inherited) };
    return { kind: 'save', doc };
  }
  if (written.length > 0) return { kind: 'inherit', doc, units: written, template: tpl(raw) };
  return { kind: 'save', doc };
}

/** The line that warns of a playback policy that a template not read yet may not give back. */
export const POLICY_MAY_GO = (code: string) => `Its playback policy ${code} may no longer apply.`;

/** The line that warns of a playback policy that a save drops. */
export const POLICY_LOST = (code: string) =>
  `Its playback policy ${code} will no longer apply: anyone may play unless play_auth asks for a token.`;

/** The units that protect a stream. */
type Protection = 'outputs' | 'playback_policy';

/**
 * Every protection the stream has now that a save of doc drops, of the
 * units asked for: the play token and the SRT passphrase, which newly
 * written outputs replace, and the playback policy, when doc turns it off
 * or leaves it out with no template to give one. raw is the stored record:
 * a policy that raw writes and doc leaves out under a template may go,
 * since the template's own is not known. One that raw inherits adds
 * nothing there: it is still inherited, or templateLines says it.
 */
export function protectionLost(
  resolved: Stream,
  doc: Stream,
  units: readonly Protection[] = ['outputs', 'playback_policy'],
  raw?: Stream,
): string[] {
  const out: string[] = [];
  if (units.includes('outputs')) {
    const now = resolved.outputs;
    const next = doc.outputs;
    if (now?.play_auth === true && next?.play_auth !== true) out.push(NO_PLAY_TOKEN);
    if ((now?.srt_passphrase ?? '') !== '' && (next?.srt_passphrase ?? '') === '')
      out.push('Its SRT passphrase will go.');
  }
  if (units.includes('playback_policy')) {
    const now = resolved.playback_policy ?? '';
    const next = doc.playback_policy ?? (tpl(doc) === '' ? '' : undefined);
    const own = raw?.playback_policy ?? '';
    if (now !== '' && next === '') out.push(POLICY_LOST(now));
    else if (own !== '' && next === undefined) out.push(POLICY_MAY_GO(own));
  }
  return out;
}

/** JSON with object keys sorted, so two documents compare by content, not key order. */
export function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x !== null && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x as Record<string, unknown>).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0)),
        )
      : x,
  );
}

/** The top-level keys whose values differ between a and b, sorted: what an edit changed. */
export function changedKeys(a: Stream, b: Stream): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return [...keys].filter((k) => canonical(ra[k]) !== canonical(rb[k])).sort();
}

/** Whether two documents are the same JSON. */
export function sameDoc(a: Stream, b: Stream): boolean {
  return changedKeys(a, b).length === 0;
}
