import type { Dvr, Push, TranscodeVideo } from '../../../api/contract';
import type { Stream } from '../../../api/queries';
import { MASK } from '../../../lib/redact';
import { NAME_RULE, validName } from '../actions';
import { liveOf, MAX_LIVE_SEC, MAX_SEGMENT_SEC, MAX_WINDOW, MIN_WINDOW } from '../config/segments';
import { writes } from '../inherit';
import {
  CODECS,
  codecOf,
  ENCODER_LABEL,
  encoderLabel,
  encoderOf,
  FRAMERATE_RE,
  framerateFps,
  hasBframes,
  knownCodec,
  MAX_AV1_KBPS,
  MAX_H,
  MAX_KEYFRAME_SEC,
  MAX_W,
  presetsFor,
  takesEncoder,
  videoOff,
} from './codecs';
import { asciiLower, type CheckContext, effectiveUnit, storedHeader, storedInputUrls, storedPushes } from './effective';
import {
  knownOnly,
  MAX_HEADERS,
  MAX_INPUTS,
  MAX_PIDS,
  MAX_PUSHES,
  MAX_RENDITIONS,
  MAX_TIMEOUT_SEC,
  unknownKeys,
} from './fields';
import { SOFTWARE_PRESETS } from './presets';
import { carriageLines, isAv1, refusingOutputs } from './review';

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
/** A text's length as the server counts it: in Unicode code points, of any script. */
export const chars = (s: string) => [...s].length;

/** The limits of the texts for people (spec.MaxTitleChars and the rest), in characters. */
export const MAX_TITLE = 128;
export const MAX_DESCRIPTION = 1024;
export const MAX_TAGS = 16;
export const MAX_TAG = 32;
export const MAX_PUSH_NAME = 64;
/** The audio gain's bound, up and down, in dB. */
export const MAX_GAIN = 30;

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
  control: 'No control characters, such as a tab.',
  controlLines: 'No control characters but line breaks.',
  tagsMany: `At most ${MAX_TAGS} tags.`,
  pushNameBlank: 'Type a name, or leave this empty.',
  pushNameUrl: "A name can't hold a URL: the address goes in the URL field.",
  pushNameMask: "xxxxx can't be a name.",
  segment: `Empty, 0, or a whole number from 1 to ${MAX_SEGMENT_SEC}.`,
  window: `Empty, 0, or a whole number from ${MIN_WINDOW} to ${MAX_WINDOW}.`,
  record: 'Choose at least one rendition, or all of them.',
  recordWord: 'all, first, or a list of labels.',
  recordNeeds: 'Set Keep for (hours) above 0 too, or leave this out.',
  gain: `A number from -${MAX_GAIN} to ${MAX_GAIN}, in steps of 0.1, with a decimal point and no + sign, such as -2.5.`,
  margin: 'A number from 0 to 100 with a decimal point, such as 2.5, or empty.',
  marginCentre: 'The centre takes no margin: clear this, or choose a corner.',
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
  rungLabel: `A label follows the stream name rule. ${NAME_RULE}`,
  rungsMany: `At most ${MAX_RENDITIONS} renditions.`,
  copyOnly: 'A copy of the source sets nothing but its label.',
  rungHeight: 'An even whole number from 2 to 4320.',
  rungBitrate: 'A whole number above 0.',
  zeroOrMore: 'A whole number, 0 or more.',
  encoder: 'Default (x264), x264 or NVENC.',
  noFallback: 'Only NVENC falls back to software: choose NVENC, or turn this off.',
  nvencPreset: 'NVENC presets are p1 to p7, or empty.',
  x264Preset: 'x264 knows ultrafast to placebo; another name fails when the stream runs.',
  bframes: 'B-frames go from none to 3.',
  codec: 'Choose H.264, H.265 or AV1.',
  av1Level: 'AV1 takes no level.',
  av1Bitrate: `AV1 takes at most ${MAX_AV1_KBPS} kbit/s.`,
  noSize: 'Set a height, a width, or both.',
  resizeSides: 'Choose how it fits only when both width and height are set.',
  framerate: 'A whole number from 1 to 120, N/D such as 30000/1001, or 23.976, 29.97 or 59.94.',
  framerateRange: 'From 1 to 120 frames a second.',
  bframesRange: '-1 to 3.',
  baselineBframes: 'Baseline has no B-frames: choose None or another profile.',
  av1Bframes: 'AV1 takes no B-frames: clear the field.',
  keyframe: `A whole number of seconds from 0 to ${MAX_KEYFRAME_SEC} (0 follows the source).`,
  keyframeCopy: "A copy rendition keeps the source's keys: remove it, or set 0.",
  videoNoLadder: 'Video settings need a ladder: add a rendition, or turn them off.',
  channels: 'The transcoder can encode 1, 2, 6 or 8 channels.',
  audioNoLadder: 'Without a ladder the audio can only be copied. Add a copy rendition to keep the source video.',
  audioTemplate: "The template's audio is encoded: turn Copy the source's audio on.",
  wmNoLadder: 'A watermark needs at least one rendition.',
  wmTemplate: "The template's watermark draws: choose Off.",
  wmBoth: 'Set an image or a text, not both.',
  wmNeither: 'Set an image or a text, or choose Off.',
  wmImage: 'Choose an image.',
  wmImageName: 'A PNG or JPEG asset name, such as logo.png.',
  wmText: 'Type the text to draw.',
  textLong: 'At most 256 bytes.',
  textPercent: 'A % goes before Y, m, d, H, M, S or another %.',
  textControl: 'No control characters, such as a tab or a line break.',
  fontNeedsText: 'A font is for text: choose Text, or leave the built-in font.',
  fontName: 'A TTF or OTF asset name, such as mono.ttf.',
  position: 'Top left, Top right, Bottom left, Bottom right or Centre.',
  opacity: 'A whole number from 0 to 100.',
  sizeText: 'A whole number from 0 to 50 for text.',
  sizeImage: 'A whole number from 0 to 100 for an image.',
  tzLocal: 'Use an IANA name such as Asia/Ho_Chi_Minh, not Local.',
  tzUnknown: "This browser doesn't list that zone. The server checks it when the stream starts.",
} as const;

/** "At most 128 characters: this has 130." */
export const tooLong = (max: number, n: number) => `At most ${max} characters: this has ${n}.`;
/** The error of a tag that is too long, holds a control character or repeats another. */
export const tagTooLong = (tag: string) => `A tag has at most ${MAX_TAG} characters: ${tag} has ${chars(tag)}.`;
export const tagRepeat = (tag: string) => `${tag} is written twice.`;
/** "Segments of 10 s, 60 of them, are 600 s: …". */
export const liveTooLong = (sec: number, n: number) =>
  `Segments of ${sec} s, ${n} of them, are ${sec * n} s: at most ${MAX_LIVE_SEC} s, since they are kept in memory. To go back further, record the stream.`;
/** "720p is not a rendition of this stream: …". */
export const notInLadder = (label: string) => `${label} is not a rendition of this stream: leave it out.`;

/** A rung's width or height, by its codec: "An even whole number from 64 to 7680." */
export const rungSide = (codec: string | undefined, max: number) =>
  `An even whole number from ${CODECS[codecOf(codec)].minSide} to ${max}.`;
/** "{label} is already the label of another rendition." */
export const labelRepeat = (label: string) => `${label} is already the label of another rendition.`;
/** R-C5: "{label} copies the source's video and can't carry a watermark." */
export const copyCarries = (label: string) => `${label} copies the source's video and can't carry a watermark.`;
/** A watermark's asset the list lacks: a warning, since the server judges it. */
export const notInAssets = (name: string) =>
  `${name} is not in Assets. Upload it first: the server refuses a watermark it can't read.`;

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

// biome-ignore lint/suspicious/noControlCharactersInRegex: the control characters are what is looked for.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** A text for people (spec.checkText): at most max characters, none of them a control character. */
function textCheck(v: unknown, max: number, lines = false): string | undefined {
  if (typeof v !== 'string') return undefined;
  if (chars(v) > max) return tooLong(max, chars(v));
  if (CONTROL.test(lines ? v.replace(/[\r\n]/g, ' ') : v)) return lines ? TEXT.controlLines : TEXT.control;
  return undefined;
}

/** The tags' check (spec.checkMetadata), the first fault of the list. */
function tagsCheck(tags: readonly string[]): string | undefined {
  if (tags.length > MAX_TAGS) return TEXT.tagsMany;
  for (const [i, t] of tags.entries()) {
    if (chars(t) > MAX_TAG) return tagTooLong(t);
    if (CONTROL.test(t)) return TEXT.control;
    if (tags.indexOf(t) < i) return tagRepeat(t);
  }
  return undefined;
}

/** A push target's name (spec.checkPushName): it is shown to everyone who sees the status, so it holds no URL. */
export function pushNameCheck(name: unknown): string | undefined {
  if (typeof name !== 'string' || name === '') return undefined;
  if (chars(name) > MAX_PUSH_NAME) return tooLong(MAX_PUSH_NAME, chars(name));
  if (name.trim() === '') return TEXT.pushNameBlank;
  if (name === MASK) return TEXT.pushNameMask;
  if (name.includes('://')) return TEXT.pushNameUrl;
  return textCheck(name, MAX_PUSH_NAME);
}

const isWhole = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/**
 * The client's checks of doc, by 422 path. headerRows false leaves each
 * header's own checks out: the form runs them on its rows (headerRowChecks),
 * where they land on the row's name or value.
 *
 * A key that the form does not know breaks no rule here, for no rule here
 * knows it: sent is judged without such keys, its own and the template's,
 * and the server judges them. So a copy rendition, or a block that is off,
 * is still one with a newer server's key in it.
 */
export function validate(sent: Stream, given: CheckContext, o: { headerRows?: boolean } = {}): Record<string, string> {
  const doc = knownOnly(sent);
  const ctx = given.resolved === undefined ? given : { ...given, resolved: knownOnly(given.resolved) };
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
  const texts = {
    title: textCheck(doc.title, MAX_TITLE),
    description: textCheck(doc.description, MAX_DESCRIPTION, true),
    tags: Array.isArray(doc.tags) ? tagsCheck(doc.tags) : undefined,
  };
  for (const [k, text] of Object.entries(texts)) if (text !== undefined) set(k, text);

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
      const name = pushNameCheck(x.name);
      if (name !== undefined) set(`outputs.push.${i}.name`, name);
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
  recordChecks(doc, ctx, set);
  const live = doc.live;
  if (live !== undefined) {
    const { segment_sec: sec, window_segments: win } = live;
    const secOk = sec === undefined || isWhole(sec, 0, MAX_SEGMENT_SEC);
    const winOk = win === undefined || win === 0 || isWhole(win, MIN_WINDOW, MAX_WINDOW);
    if (!secOk) set('live.segment_sec', TEXT.segment);
    if (!winOk) set('live.window_segments', TEXT.window);
    const l = liveOf(live);
    if (secOk && winOk && l.segment_sec * l.window_segments > MAX_LIVE_SEC)
      set('live', liveTooLong(l.segment_sec, l.window_segments));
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
  transcodeChecks(doc, ctx, set, unknownKeys(sent.transcode?.watermark, 'transcode.watermark') !== undefined);
  return out;
}

/**
 * Which renditions are recorded (spec.DVRRenditions): the block's own
 * rules, then each label against the ladder the stream would run, own or
 * inherited, as the server reads the resolved stream.
 */
function recordChecks(doc: Stream, ctx: CheckContext, set: (k: string, t: string) => void) {
  const key = 'dvr.renditions';
  const own = doc.dvr?.renditions;
  if (own !== undefined) {
    const hours = doc.dvr?.retention_hours;
    if (Array.isArray(own) ? own.length === 0 : own !== 'all' && own !== 'first')
      set(key, Array.isArray(own) ? TEXT.record : TEXT.recordWord);
    else if (hours === undefined || hours === 0) set(key, TEXT.recordNeeds);
    if (Array.isArray(own)) {
      if (own.length > MAX_RENDITIONS) set(key, TEXT.rungsMany);
      const twice = own.find((l, i) => own.indexOf(l) < i);
      if (twice !== undefined) set(key, tagRepeat(twice));
    }
  }
  const dvr = effectiveUnit(doc, ctx, 'dvr');
  const ladder = effectiveUnit(doc, ctx, 'transcode.renditions');
  if (!dvr.known || !ladder.known) return;
  const labels = (dvr.value as Dvr | undefined)?.renditions;
  const lad = rungs(ladder.value);
  if (!Array.isArray(labels) || lad.length === 0) return;
  const lost = labels.find((l) => !lad.some((r) => r.label === l));
  if (lost !== undefined) set(key, notInLadder(lost));
}

type Transcode = NonNullable<Stream['transcode']>;
type Rendition = NonNullable<Transcode['renditions']>[number];
type Watermark = NonNullable<Transcode['watermark']>;

/** The asset name rules (internal/spec/validate.go imageRE, fontRE). */
const IMAGE_NAME = /^[a-z0-9][a-z0-9_-]{0,63}\.(png|jpg|jpeg)$/;
const FONT_NAME = /^[a-z0-9][a-z0-9_-]{0,63}\.(ttf|otf)$/;
const POSITIONS = new Set(['', 'tl', 'tr', 'bl', 'br', 'c']);
const DIRECTIVE = new Set(['Y', 'm', 'd', 'H', 'M', 'S', '%']);

/** A watermark's text as picture.validateText takes it: at most 256 bytes, known directives, no control character. */
export function watermarkTextCheck(t: string): string | undefined {
  if (bytes(t) > 256) return TEXT.textLong;
  for (let i = 0; i < t.length; i++)
    if (t[i] === '%') {
      if (!DIRECTIVE.has(t[i + 1] ?? '')) return TEXT.textPercent;
      i++;
    }
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the control characters are what is looked for.
  if (/[\u0000-\u001f\u007f-\u009f]/.test(t)) return TEXT.textControl;
  return undefined;
}

/** Whether a watermark draws anything: one that sets nothing is off (spec, Watermark{}); a margin of 0 is set. */
const draws = (w: unknown): boolean =>
  w !== null &&
  typeof w === 'object' &&
  Object.entries(w).some(([k, v]) => v !== undefined && v !== '' && (v !== 0 || k.startsWith('margin_')));

const rungs = (v: unknown): Rendition[] => (Array.isArray(v) ? (v as Rendition[]) : []);

const KEYFRAME = 'transcode.video.keyframe_interval_sec';

type SetError = (k: string, t: string) => void;

/** A v2.0.1 rung's checks (spec.Rendition.validate with internal/codecs' table), but its label, bitrates and copy. */
function codecChecks(r: Rendition, at: string, set: SetError) {
  const codec = codecOf(r.codec);
  const c = CODECS[codec];
  const enc = r.encoder ?? '';
  // The rest of the table is judged only for a codec that is known, and the preset for an encoder that is.
  if (!knownCodec(r.codec)) set(`${at}.codec`, TEXT.codec);
  else {
    if (!takesEncoder(codec, enc))
      set(`${at}.encoder`, `${c.label} encodes with ${ENCODER_LABEL[c.software]} or NVENC.`);
    else {
      const e = encoderOf(r);
      const { list } = presetsFor(codec, e);
      if ((r.preset ?? '') !== '' && !list.includes(r.preset ?? ''))
        set(`${at}.preset`, `${encoderLabel(e)} takes these presets: ${list.join(', ')}.`);
    }
    if ((r.profile ?? '') !== '' && !c.profiles.includes(r.profile ?? ''))
      set(`${at}.profile`, `${c.label} takes the profiles ${c.profiles.join(', ')}.`);
    if ((r.level ?? '') !== '' && !c.levels.includes(r.level ?? ''))
      set(`${at}.level`, c.levels.length === 0 ? TEXT.av1Level : `${c.label} takes the levels ${c.levels.join(', ')}.`);
  }
  // 0 is a side left out, as the server reads it.
  const side = (v: unknown) => v !== undefined && v !== 0;
  const even = (v: unknown, max: number) => isWhole(v, c.minSide, max) && (v as number) % 2 === 0;
  if (side(r.width) && !even(r.width, MAX_W)) set(`${at}.width`, rungSide(r.codec, MAX_W));
  if (side(r.height) && !even(r.height, MAX_H)) set(`${at}.height`, rungSide(r.codec, MAX_H));
  if (!side(r.width) && !side(r.height)) set(`${at}.height`, TEXT.noSize);
  if ((r.resize_mode ?? '') !== '' && !(side(r.width) && side(r.height))) set(`${at}.resize_mode`, TEXT.resizeSides);
  const f = r.framerate ?? '';
  if (f !== '') {
    if (!FRAMERATE_RE.test(f)) set(`${at}.framerate`, TEXT.framerate);
    else if (framerateFps(f) === null) set(`${at}.framerate`, TEXT.framerateRange);
  }
  // Absent is the default; 0 and -1 are none, which every codec and profile takes.
  const b = r.b_frames;
  if (b === undefined) return;
  if (!isWhole(b, -1, 3)) set(`${at}.b_frames`, c.bframes ? TEXT.bframesRange : TEXT.av1Bframes);
  else if (b > 0 && !hasBframes(codec, r.profile ?? ''))
    set(`${at}.b_frames`, c.bframes ? TEXT.baselineBframes : TEXT.av1Bframes);
}

/** A v2.0.0 rung's checks: a height, x264 or NVENC, and NVENC's presets. */
function oldChecks(r: Rendition, at: string, set: SetError) {
  const h = r.height;
  if (!(isWhole(h, 2, MAX_H) && (h as number) % 2 === 0)) set(`${at}.height`, TEXT.rungHeight);
  const enc: string = r.encoder ?? '';
  if (enc !== '' && enc !== 'x264' && enc !== 'nvenc') set(`${at}.encoder`, TEXT.encoder);
  const p = r.preset ?? '';
  if (enc === 'nvenc' && p !== '' && !/^p[1-7]$/.test(p)) set(`${at}.preset`, TEXT.nvencPreset);
  if (r.b_frames !== undefined && !isWhole(r.b_frames, -1, 3)) set(`${at}.b_frames`, TEXT.bframes);
}

/**
 * One rung's own checks (spec.Rendition.validate, then transcode.New's
 * edit-time ranges): v201 false runs the older server's only.
 */
function rungChecks(r: Rendition, at: string, v201: boolean, set: SetError) {
  const label = typeof r.label === 'string' ? r.label : '';
  if (!validName(label)) set(`${at}.label`, TEXT.rungLabel);
  if (r.copy === true) {
    const others = Object.entries(r).filter(([k, v]) => k !== 'label' && k !== 'copy' && v !== undefined);
    if (others.length > 0) set(at, TEXT.copyOnly);
    return;
  }
  if (v201) codecChecks(r, at, set);
  else oldChecks(r, at, set);
  if (!isWhole(r.bitrate_kbps, 1, Number.MAX_SAFE_INTEGER)) set(`${at}.bitrate_kbps`, TEXT.rungBitrate);
  else if (v201 && r.codec === 'av1' && (r.bitrate_kbps as number) > MAX_AV1_KBPS)
    set(`${at}.bitrate_kbps`, TEXT.av1Bitrate);
  if (r.max_bitrate_kbps !== undefined && !isWhole(r.max_bitrate_kbps, 0, Number.MAX_SAFE_INTEGER))
    set(`${at}.max_bitrate_kbps`, TEXT.zeroOrMore);
  if (r.no_fallback === true && r.encoder !== 'nvenc') set(`${at}.no_fallback`, TEXT.noFallback);
}

const inRange = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
/** An audio gain the server takes: whole tenths of a dB, as near as a double holds one (validGain). */
const validGain = (v: unknown) => inRange(v, -MAX_GAIN, MAX_GAIN) && Math.abs(v * 10 - Math.round(v * 10)) < 1e-9;

/**
 * A watermark's own checks (spec.Watermark.validate, then picture.Watermark's
 * edit-time ranges). more: it has a key that the form does not know, which
 * may be what it draws, so it is not said to lack an image or a text.
 */
function watermarkChecks(w: Watermark, set: SetError, more: boolean) {
  if (!draws(w)) return;
  const W = 'transcode.watermark';
  const text = w.text ?? '';
  const image = w.image ?? '';
  if (text !== '' && image !== '') set(W, TEXT.wmBoth);
  else if (text === '' && image === '' && !more) set(W, TEXT.wmNeither);
  if (image !== '' && !IMAGE_NAME.test(image)) set(`${W}.image`, TEXT.wmImageName);
  const font = w.font ?? '';
  if (font !== '') {
    if (text === '') set(`${W}.font`, TEXT.fontNeedsText);
    else if (!FONT_NAME.test(font)) set(`${W}.font`, TEXT.fontName);
  }
  if (!POSITIONS.has(w.position ?? '')) set(`${W}.position`, TEXT.position);
  for (const k of ['margin_x_pct', 'margin_y_pct'] as const) {
    const m = w[k];
    if (m === undefined) continue;
    if (w.position === 'c') set(`${W}.${k}`, TEXT.marginCentre);
    else if (!inRange(m, 0, 100)) set(`${W}.${k}`, TEXT.margin);
  }
  if (text !== '') {
    const t = watermarkTextCheck(text);
    if (t !== undefined) set(`${W}.text`, t);
  }
  if (w.opacity_pct !== undefined && !isWhole(w.opacity_pct, 0, 100)) set(`${W}.opacity_pct`, TEXT.opacity);
  if (w.size_pct !== undefined) {
    const isText = text !== '' && image === '';
    if (!isWhole(w.size_pct, 0, isText ? 50 : 100)) set(`${W}.size_pct`, isText ? TEXT.sizeText : TEXT.sizeImage);
  }
  if (w.time_zone === 'Local') set(`${W}.time_zone`, TEXT.tzLocal);
}

/**
 * The transcoder's checks: each unit's own (the ladder, the audio, the
 * watermark, the video settings), then the rules across them on the effective units (own or
 * inherited, as spec.Validate reads the resolved stream), each skipped
 * when a unit it involves is unknown. moreInWatermark is watermarkChecks' more.
 */
function transcodeChecks(doc: Stream, ctx: CheckContext, set: SetError, moreInWatermark: boolean) {
  const t = doc.transcode;
  const R = 'transcode.renditions';
  const own = rungs(t?.renditions);
  if (own.length > MAX_RENDITIONS) set(R, TEXT.rungsMany);
  own.forEach((r, i) => {
    rungChecks(r, `${R}.${i}`, ctx.v201 !== false, set);
    const label = r.label ?? '';
    if (validName(label) && own.slice(0, i).some((o) => o.label === label)) set(`${R}.${i}.label`, labelRepeat(label));
  });
  const a = t?.audio;
  if (a !== undefined && a.copy !== true)
    for (const k of ['bitrate_kbps', 'channels', 'sample_rate'] as const)
      if (a[k] !== undefined && !isWhole(a[k], 0, Number.MAX_SAFE_INTEGER))
        set(`transcode.audio.${k}`, TEXT.zeroOrMore);
  if (a?.gain_db !== undefined && !validGain(a.gain_db)) set('transcode.audio.gain_db', TEXT.gain);
  if (t?.watermark !== undefined) watermarkChecks(t.watermark, set, moreInWatermark);
  const v201 = ctx.v201 !== false;
  const interval = t?.video?.keyframe_interval_sec;
  if (v201 && interval !== undefined && !isWhole(interval, 0, MAX_KEYFRAME_SEC)) set(KEYFRAME, TEXT.keyframe);

  const ladder = effectiveUnit(doc, ctx, 'transcode.renditions');
  if (!ladder.known) return;
  const lad = rungs(ladder.value);
  const audio = effectiveUnit(doc, ctx, 'transcode.audio');
  if (audio.known && lad.length === 0 && audio.value !== undefined && (audio.value as { copy?: boolean }).copy !== true)
    set('transcode.audio', writes(doc, 'transcode.audio') ? TEXT.audioNoLadder : TEXT.audioTemplate);
  if (v201) {
    const video = effectiveUnit(doc, ctx, 'transcode.video');
    if (video.known && lad.length === 0 && video.value !== undefined && !videoOff(video.value))
      set('transcode.video', TEXT.videoNoLadder);
    const every = video.known ? ((video.value as TranscodeVideo | undefined)?.keyframe_interval_sec ?? 0) : 0;
    if (every !== 0 && lad.some((r) => r.copy === true)) set(KEYFRAME, TEXT.keyframeCopy);
    // On the rung the form holds; an inherited one is not in it, so then on the first output named.
    const [error] = carriageLines(doc, ctx).errors;
    if (error !== undefined) {
      const at = own.findIndex(isAv1);
      const [output] = refusingOutputs(doc, ctx);
      set(at >= 0 ? `${R}.${at}.codec` : `outputs.${output}`, error);
    }
  }
  const wm = effectiveUnit(doc, ctx, 'transcode.watermark');
  if (wm.known && draws(wm.value)) {
    const mine = writes(doc, 'transcode.watermark');
    if (lad.length === 0) set('transcode.watermark', mine ? TEXT.wmNoLadder : TEXT.wmTemplate);
    else {
      const copy = lad.find((r) => r.copy === true);
      if (copy !== undefined) set('transcode.watermark', copyCarries(copy.label));
    }
  }
}

/**
 * Whether this browser knows the IANA zone, aliases included (Intl takes
 * Asia/Ho_Chi_Minh and Asia/Saigon alike; its list holds only one).
 */
export function knownZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The transcoder's warnings: never blocking. */
function transcodeWarnings(doc: Stream, ctx: CheckContext, out: Record<string, string>) {
  const t = doc.transcode;
  // An older server takes any x264 preset, and one x264 lacks fails when the stream runs; v2.0.1 refuses it (codecChecks).
  const x264: readonly string[] = SOFTWARE_PRESETS;
  rungs(ctx.v201 === false ? t?.renditions : undefined).forEach((r, i) => {
    const enc = r.encoder ?? '';
    const p = r.preset ?? '';
    if (r.copy !== true && enc !== 'nvenc' && p !== '' && !x264.includes(p))
      out[`transcode.renditions.${i}.preset`] = TEXT.x264Preset;
  });
  const a = t?.audio;
  if (a !== undefined && a.copy !== true && typeof a.channels === 'number' && ![0, 1, 2, 6, 8].includes(a.channels))
    out['transcode.audio.channels'] = TEXT.channels;
  const w = t?.watermark;
  if (w === undefined) return;
  const tz = w.time_zone ?? '';
  if (tz !== '' && tz !== 'Local' && !knownZone(tz)) out['transcode.watermark.time_zone'] = TEXT.tzUnknown;
  if (ctx.assets !== undefined)
    for (const k of ['image', 'font'] as const) {
      const n = w[k] ?? '';
      if (n !== '' && !ctx.assets.has(n)) out[`transcode.watermark.${k}`] = notInAssets(n);
    }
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

const pushWord = (i: number) => `Push ${i + 1}`;
const nameThem = 'Give each a name and save, before you move, remove or switch one.';

/**
 * The targets that show the same URL, since only the start of a key is
 * shown, and whose names do not tell them apart: their indexes, one group
 * per URL. One that is alone without a name is told apart by the others'.
 */
export function lookAlikes(pushes: readonly { url: string; name?: string }[]): number[][] {
  const urls = new Set(pushes.map((p) => p.url).filter((u) => u.includes(MASK)));
  return [...urls]
    .map((url) => {
      const same = pushes.flatMap((p, i) => (p.url === url ? [i] : []));
      const nameOf = (i: number) => pushes[i]?.name ?? '';
      return same.filter((i) => nameOf(i) === '' || same.some((j) => j !== i && nameOf(j) === nameOf(i)));
    })
    .filter((group) => group.length > 1);
}

/**
 * The warnings of push targets whose URLs show alike, by row index: what
 * the server's spec.KeepPushes will do with their masks, told before the
 * save. A mask takes the stored key of its name; what no name tells apart
 * takes the keys in order when there are as many, and is refused
 * otherwise, as is an edit that switches one such target on and another
 * off. The server judges it: the 422 lands on the same rows.
 */
export function pushWarnings(sent: readonly Push[], stored: readonly Push[]): Record<number, string> {
  const out: Record<number, string> = {};
  const forms = new Set(sent.map((p) => p.url).filter((u) => typeof u === 'string' && u.includes(MASK)));
  for (const url of forms) {
    const at = sent.flatMap((p, i) => (p.url === url ? [i] : []));
    const values = stored.filter((p) => p.url === url);
    const nameOf = (p: Push | undefined) => p?.name ?? '';
    if (values.length < 2) {
      if (at.length > 1 && values.length === 1)
        for (const i of at)
          out[i] =
            `${pushWord(at.find((j) => j !== i) ?? i)} shows the same URL, and the server holds one key for it: type this one's key again.`;
      continue;
    }
    const once = (list: readonly string[], n: string) => list.filter((x) => x === n).length === 1;
    const names = at.map((i) => nameOf(sent[i]));
    const kept = values.map(nameOf);
    const named = (n: string) => n !== '' && once(names, n) && once(kept, n);
    const of = new Map<number, number>();
    for (const i of at) if (named(nameOf(sent[i]))) of.set(i, kept.indexOf(nameOf(sent[i])));
    const left = at.filter((i) => !of.has(i));
    const free = values.map((_, n) => n).filter((n) => !named(kept[n] ?? ''));
    if (left.length > 0 && left.length !== free.length) {
      for (const i of left)
        out[i] =
          `This URL showed ${values.length} times when loaded, so the server can't tell whose key this one keeps, and refuses it: type its key again.`;
      continue;
    }
    left.forEach((i, n) => {
      of.set(i, free[n] ?? 0);
    });
    const turned = (rows: number[], off: boolean) =>
      rows.filter((i) => {
        const was = values[of.get(i) ?? 0]?.disabled === true;
        return was !== (sent[i]?.disabled === true) && was !== off;
      });
    const places = [...of.values()].sort((a, b) => a - b);
    const moved = (i: number) => places[at.indexOf(i)] !== of.get(i);
    const both = (rows: number[]) => turned(rows, true).length > 0 && turned(rows, false).length > 0;
    const unsure = both(left) ? left : both(at) && [...turned(at, true), ...turned(at, false)].some(moved) ? at : [];
    for (const i of unsure)
      out[i] =
        "This one and another show the same URL, one is switched on and one off, and the server can't tell which key goes where: save one of the two changes first.";
    if (unsure.length === 0 && left.length > 1)
      for (const i of left)
        out[i] =
          `${pushWord(left.find((j) => j !== i) ?? i)} shows the same URL. Without names the server gives their stored keys back in order, so one moved past the other takes its key. ${nameThem}`;
  }
  return out;
}

/** What Save shows under "Check these", never blocking: by 422 path. */
export function warnings(doc: Stream, ctx: CheckContext): Record<string, string> {
  const out: Record<string, string> = {};
  const urls = (doc.inputs ?? []).map((i) => (typeof i.url === 'string' ? i.url : ''));
  const w = maskCountWarnings(urls, storedInputUrls(ctx), { row: (i) => `Input ${i + 1}`, secret: 'secret' });
  for (const [i, text] of Object.entries(w)) out[`inputs.${i}.url`] = text;
  const push = doc.outputs?.push ?? [];
  const stored = storedPushes(ctx);
  // An older server knows no names: it matches the masks in order alone, as an input's.
  const pw =
    ctx.v201 === false
      ? maskCountWarnings(
          push.map((p) => (typeof p.url === 'string' ? p.url : '')),
          stored.map((p) => p.url),
          { row: pushWord, secret: 'key' },
        )
      : pushWarnings(push, stored);
  for (const [i, text] of Object.entries(pw)) out[`outputs.push.${i}.url`] = text;
  transcodeWarnings(doc, ctx, out);
  return out;
}
