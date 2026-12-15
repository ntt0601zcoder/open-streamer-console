import type { Stream } from '../../../api/queries';
import { MASK } from '../../../lib/redact';
import { NAME_RULE, validName } from '../actions';
import {
  asciiLower,
  type CheckContext,
  effectiveUnit,
  storedHeader,
  storedInputUrls,
  storedPushUrls,
} from './effective';
import { MAX_HEADERS, MAX_INPUTS, MAX_PIDS, MAX_PUSHES, MAX_TIMEOUT_SEC } from './fields';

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
  program: 'A whole number from 0 to 65535.',
  pids: 'Whole numbers from 0 to 8191, separated by commas.',
  pidsMany: `At most ${MAX_PIDS} PIDs.`,
  headerName: 'Give the header a name, or remove the row.',
  headerToken: "A header name holds letters, digits and ! # $ % & ' * + - . ^ _ ` | ~ only, with no spaces.",
  headerLong: 'At most 64 bytes.',
  headersMany: `At most ${MAX_HEADERS} headers.`,
  valueEmpty: 'Give the header a value, or remove the row.',
  valueLong: 'At most 2048 bytes.',
  valueMaskWord: "A value can't hold xxxxx beside other text: type the whole value.",
  valueBlank: 'No space or tab at either end of the value.',
  valueBytes: 'Visible ASCII, spaces and tabs only.',
  maskName: 'xxxxx keeps a stored value only under its stored name: type the value, or set the name back.',
  maskUrl: "This input's URL changed: type this header's value again, or set the URL back.",
  passphrase: '10 to 79 of A–Z, a–z, 0–9, . _ ~ -.',
  passphraseSrt: 'Turn SRT on, or leave this empty.',
  push: 'Give this destination a URL, or remove it.',
  pushRepeat: 'This URL is already a push destination.',
  pushMany: `At most ${MAX_PUSHES} push destinations.`,
  retention: 'A whole number from 0 to 8760.',
  maxSize: 'Empty, 0, or a whole number from 100 to 104857600.',
  maxSizeNeeds: 'Set Keep for (hours) above 0 too, or leave this empty.',
  interval: 'A whole number from 0 to 3600.',
  height: 'Empty, 0, or an even whole number from 2 to 720.',
  quality: 'A whole number from 0 to 100.',
} as const;

/** "{name} is already a header of this input." */
export const headerRepeat = (name: string) => `${name} is already a header of this input.`;
/** "{n} is listed twice." */
export const pidRepeat = (n: number) => `${n} is listed twice.`;

/** An RFC 9110 token: one or more tchar (headerName in internal/spec/validate.go). */
const TOKEN = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/;
/** Visible ASCII, spaces and tabs (headerValue). */
const VALUE_BYTES = /^[\x20-\x7e\t]+$/;
const blank = (c: string | undefined) => c === ' ' || c === '\t';
/** The SRT passphrase's bytes (passphraseByte). */
const PASSPHRASE = /^[A-Za-z0-9._~-]+$/;

/** A header name's own check: a token of at most 64 bytes. An empty name is the row's (rowChecks). */
export function headerNameCheck(name: string): string | undefined {
  if (name === '') return TEXT.headerName;
  if (!TOKEN.test(name)) return TEXT.headerToken;
  if (bytes(name) > 64) return TEXT.headerLong;
  return undefined;
}

/**
 * A header value's check (checkHeaderValue), then the mask rules: xxxxx
 * keeps a stored value only under a stored input's URL and that input's
 * header of the same name (spec.KeepHeaders). With no stored stream (a new
 * one) a mask is left to the server.
 */
export function headerValueCheck(value: string, name: string, url: string, ctx: CheckContext): string | undefined {
  if (value === '') return TEXT.valueEmpty;
  if (bytes(value) > 2048) return TEXT.valueLong;
  if (value === MASK) {
    if (ctx.resolved === undefined) return undefined;
    if (!storedInputUrls(ctx).includes(url)) return TEXT.maskUrl;
    if (!storedHeader(ctx, url, name)) return TEXT.maskName;
    return undefined;
  }
  if (value.split(/[ \t]/).includes(MASK)) return TEXT.valueMaskWord;
  if (blank(value[0]) || blank(value[value.length - 1])) return TEXT.valueBlank;
  if (!VALUE_BYTES.test(value)) return TEXT.valueBytes;
  return undefined;
}

const isWhole = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/**
 * The client's checks of doc, by 422 path. headerRows false leaves each
 * header's own checks out: the form runs them on its rows (headerRowChecks),
 * where they land on the row's name or value.
 */
export function validate(doc: Stream, ctx: CheckContext, o: { headerRows?: boolean } = {}): Record<string, string> {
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
    if (inp.program !== undefined && !isWhole(inp.program, 0, 65535)) set(`inputs.${i}.program`, TEXT.program);
    const pids: unknown = inp.pids;
    if (Array.isArray(pids)) {
      if (pids.length > MAX_PIDS) set(`inputs.${i}.pids`, TEXT.pidsMany);
      pids.forEach((p: unknown, j) => {
        if (!isWhole(p, 0, 8191)) set(`inputs.${i}.pids`, TEXT.pids);
        else if (pids.slice(0, j).includes(p)) set(`inputs.${i}.pids`, pidRepeat(p as number));
      });
    } else if (pids !== undefined) set(`inputs.${i}.pids`, TEXT.pids);
    const headers: unknown = inp.headers;
    if (headers !== null && typeof headers === 'object') {
      const entries = Object.entries(headers as Record<string, unknown>);
      if (entries.length > MAX_HEADERS) set(`inputs.${i}.headers`, TEXT.headersMany);
      if (o.headerRows !== false) {
        const seen = new Set<string>();
        for (const [name, value] of entries) {
          const n = headerNameCheck(name);
          // A name that is not a token is never quoted back: a value pasted in its place must not show.
          if (n !== undefined) {
            set(`inputs.${i}.headers`, n);
            continue;
          }
          const at = `inputs.${i}.headers.${name}`;
          if (seen.has(asciiLower(name))) set(at, headerRepeat(name));
          seen.add(asciiLower(name));
          const v = typeof value === 'string' ? headerValueCheck(value, name, url, ctx) : TEXT.valueBytes;
          if (v !== undefined) set(at, v);
        }
      }
    }
  });
  const inputs = effectiveUnit(doc, ctx, 'inputs');
  if (inputs.known) {
    const n = Array.isArray(inputs.value) ? inputs.value.length : 0;
    if (n === 0) set('inputs', TEXT.noInput);
    else if (n > MAX_INPUTS) set('inputs', TEXT.tooMany);
  }

  const outs = doc.outputs;
  if (outs !== undefined) {
    const p = outs.srt_passphrase;
    if (typeof p === 'string' && p !== '') {
      if (outs.srt !== true) set('outputs.srt_passphrase', TEXT.passphraseSrt);
      else if (p !== MASK && (bytes(p) < 10 || bytes(p) > 79 || !PASSPHRASE.test(p)))
        set('outputs.srt_passphrase', TEXT.passphrase);
    }
    const push = outs.push ?? [];
    if (push.length > MAX_PUSHES) set('outputs.push', TEXT.pushMany);
    push.forEach((x, i) => {
      const u = typeof x.url === 'string' ? x.url : '';
      if (u === '') set(`outputs.push.${i}.url`, TEXT.push);
      else if (bytes(u) > 2048) set(`outputs.push.${i}.url`, TEXT.urlLong);
      // Two equal URLs that hold xxxxx may be two stored keys on one app (spec.KeepSecrets): the server judges them.
      else if (!u.includes(MASK) && push.slice(0, i).some((q) => q.url === u))
        set(`outputs.push.${i}.url`, TEXT.pushRepeat);
    });
  }

  const dvr = doc.dvr;
  if (dvr !== undefined) {
    const r = dvr.retention_hours;
    const m = dvr.max_size_mb;
    if (r !== undefined && !isWhole(r, 0, 8760)) set('dvr.retention_hours', TEXT.retention);
    if (m !== undefined && m !== 0) {
      if (!isWhole(m, 100, 104857600)) set('dvr.max_size_mb', TEXT.maxSize);
      else if (r === undefined || r === 0) set('dvr.max_size_mb', TEXT.maxSizeNeeds);
    }
  }
  const th = doc.thumbnail;
  if (th !== undefined) {
    if (th.interval_sec !== undefined && !isWhole(th.interval_sec, 0, 3600))
      set('thumbnail.interval_sec', TEXT.interval);
    const h = th.height;
    if (h !== undefined && h !== 0 && !(isWhole(h, 2, 720) && h % 2 === 0)) set('thumbnail.height', TEXT.height);
    if (th.quality !== undefined && !isWhole(th.quality, 0, 100)) set('thumbnail.quality', TEXT.quality);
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
  const pushes = (doc.outputs?.push ?? []).map((p) => (typeof p.url === 'string' ? p.url : ''));
  const pw = maskCountWarnings(pushes, storedPushUrls(ctx), { row: (i) => `Push ${i + 1}`, secret: 'key' });
  for (const [i, text] of Object.entries(pw)) out[`outputs.push.${i}.url`] = text;
  return out;
}
