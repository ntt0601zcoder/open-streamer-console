import type { Stream } from '../../../api/queries';
import { MASK } from '../../../lib/redact';
import { NAME_RULE, validName } from '../actions';
import { type CheckContext, effectiveUnit, storedInputUrls } from './effective';
import { MAX_INPUTS, MAX_TIMEOUT_SEC } from './fields';

/**
 * The editor's checks, run at Save and never while typing, on the
 * document a save would send. Each mirrors a server rule: spec.Validate
 * (internal/spec/validate.go) at every save, or the edit-time Check
 * (internal/stream/env.go) for a stream the edit starts or changes. What
 * the client can't know (listeners, assets, mounts, claims) is left to
 * the server's 422, which lands on the same controls. Keys are the 422's
 * index paths (inputs.0.url).
 */

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** media.ValidLanguage (internal/media/language.go). */
const LANGUAGE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;

export const TEXT = {
  name: 'Give the stream a name.',
  url: 'Give this input a URL, or remove it.',
  urlLong: 'At most 2048 bytes.',
  timeout: `A whole number from 0 to ${MAX_TIMEOUT_SEC}.`,
  noInput: 'Give the stream an input, or a template that has one.',
  tooMany: `At most ${MAX_INPUTS} inputs.`,
  language: 'A BCP 47 tag such as en or vi.',
  noAudio: 'The layout has no audio.',
  template: `A template's name follows the stream name rule. ${NAME_RULE}`,
} as const;

const isWhole = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** The client's checks of doc, by 422 path. */
export function validate(doc: Stream, ctx: CheckContext): Record<string, string> {
  const out: Record<string, string> = {};
  const set = (k: string, t: string) => {
    if (out[k] === undefined) out[k] = t;
  };
  if (ctx.isNew) {
    const n = doc.name ?? '';
    if (n === '') set('name', TEXT.name);
    else if (!validName(n)) set('name', NAME_RULE);
  }
  const t = doc.template ?? '';
  if (t !== '' && !validName(t)) set('template', TEXT.template);

  (doc.inputs ?? []).forEach((inp, i) => {
    const url = typeof inp.url === 'string' ? inp.url : '';
    if (url === '') set(`inputs.${i}.url`, TEXT.url);
    else if (bytes(url) > 2048) set(`inputs.${i}.url`, TEXT.urlLong);
    if (inp.timeout_sec !== undefined && !isWhole(inp.timeout_sec, 0, MAX_TIMEOUT_SEC))
      set(`inputs.${i}.timeout_sec`, TEXT.timeout);
  });
  const inputs = effectiveUnit(doc, ctx, 'inputs');
  if (inputs.known) {
    const n = Array.isArray(inputs.value) ? inputs.value.length : 0;
    if (n === 0) set('inputs', TEXT.noInput);
    else if (n > MAX_INPUTS) set('inputs', TEXT.tooMany);
  }

  const lang = doc.audio_language;
  if (typeof lang === 'string' && lang !== '' && (bytes(lang) > 35 || !LANGUAGE.test(lang)))
    set('audio_language', TEXT.language);
  const effLang = effectiveUnit(doc, ctx, 'audio_language');
  const effLayout = effectiveUnit(doc, ctx, 'layout');
  if (effLang.known && effLayout.known && typeof effLang.value === 'string' && effLang.value !== '') {
    const layout = Array.isArray(effLayout.value) ? (effLayout.value as string[]) : [];
    if (layout.length > 0 && !layout.includes('audio'))
      set(doc.audio_language !== undefined ? 'audio_language' : 'layout', TEXT.noAudio);
  }
  return out;
}

/**
 * The warnings of rows whose URLs show the same masked form, by row index
 * (spec.KeepSecrets, internal/spec/unmask.go: one distinct stored value
 * goes to every mask of its form; n distinct values to exactly n masks,
 * in order; any other count is refused). The client sees only masked
 * forms, so it warns rather than refuses:
 * - order: a row that shows the same URL as another;
 * - count: fewer rows of a form than were loaded, and at least one.
 */
export function maskCountWarnings(
  sent: readonly string[],
  stored: readonly string[],
  words: { row: (i: number) => string; secret: 'secret' | 'key' },
): Record<number, string> {
  const out: Record<number, string> = {};
  const count = (list: readonly string[], u: string) => list.filter((x) => x === u).length;
  sent.forEach((url, i) => {
    if (!url.includes(MASK)) return;
    const texts: string[] = [];
    const j = sent.findIndex((x, k) => k !== i && x === url);
    if (j >= 0)
      texts.push(
        `${words.row(j)} shows the same URL. The server gives their stored ${words.secret}s back in order, so moving one past the other swaps them: after such a move, type each one's ${words.secret} again.`,
      );
    const k = count(stored, url);
    if (count(sent, url) < k)
      texts.push(
        `This URL showed ${k} times when loaded. If they were different ${words.secret}s, the server can't tell which one this is and refuses it: type this one's ${words.secret} again.`,
      );
    if (texts.length > 0) out[i] = texts.join(' ');
  });
  return out;
}

/** What Save shows under "Check these", never blocking: by 422 path. */
export function warnings(doc: Stream, ctx: CheckContext): Record<string, string> {
  const out: Record<string, string> = {};
  const urls = (doc.inputs ?? []).map((i) => (typeof i.url === 'string' ? i.url : ''));
  const w = maskCountWarnings(urls, storedInputUrls(ctx), { row: (i) => `Input ${i + 1}`, secret: 'secret' });
  for (const [i, text] of Object.entries(w)) out[`inputs.${i}.url`] = text;
  return out;
}
