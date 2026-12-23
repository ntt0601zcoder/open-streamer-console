import type { InputStat, Policy, Rendition, RenditionStat } from '../../../api/contract';
import type { Status, Stream } from '../../../api/queries';
import type { components } from '../../../api/schema';
import { redactText, redactUrl } from '../../../lib/redact';
import { formatAgo, formatCount, formatDateTime } from '../../../ui/format';
import type { IconName } from '../../../ui/icons';
import { ALL_OUTPUTS, type Endpoints } from '../../play/urls';
import { NO_POLICIES, rulesSummary, tokenText } from '../../policies/rules';
import {
  bframesDefault,
  CODECS,
  codecOf,
  deinterlaceLabel,
  encoderLabel,
  encoderOf,
  presetsFor,
  profileLabel,
  resizeLabel,
} from '../editor/codecs';
import { FAILED_LIMITS, inputOf, isDown, partOf } from '../health';
import { OUTPUT_LABEL } from '../rows';
import { canSwitch, formatKbps, hasStats, inputWord, lossText, renditionFigures, trackLine } from '../stats';
import { LISTENER_REFUSED, listenerGap } from './listeners';
import type { SectionId } from './sections';
import { DEFAULT_SEGMENT_SEC, DEFAULT_WINDOW, keyframeEvery, LIVE_OFF, liveOf, playlistText } from './segments';

/**
 * What the stream page's read-only configuration cards show (ConfigView):
 * pure functions from the resolved stream, its live status and /me's
 * endpoints. The wording states the value that runs, defaults included
 * (the server's picture/watermark.go and thumbnail.go, transcode.go and
 * native/pipeline.go resolveRung and resolveAudio), never a bare 0.
 *
 * No secret is echoed: a passphrase reads Set or Not set, a header shows
 * its name only, and every URL and error passes through redactUrl or
 * redactText.
 */

type Input = components['schemas']['Input'];
type Push = components['schemas']['Push'];
type StatusPush = components['schemas']['StatusPush'];

/** The live facts merged into the cards. failed: the inputs seen failing (health.ts). */
export interface LiveFacts {
  status: Status | undefined;
  failed: readonly number[];
  /** The server's playback policies, null until they are read; missing on a server older than v2.0.1, failed when the read did. */
  policies?: { list: readonly Policy[] | null; missing: boolean; failed?: boolean };
  /** false on a server older than v2.0.1 (useV201), which lacks the settings that came with it: no row for them. */
  v201?: boolean;
}

export interface ViewRow {
  /** The FIELD_PATHS path the row shows (or a unit root, for a row that sums one up). */
  path: string;
  label: string;
  text: string;
  mono?: boolean;
  /** A text people wrote, in any script: its line breaks are kept, and its own direction. */
  prose?: boolean;
  icon?: IconName;
  /** An in-app link the row holds; ConfigView shows it only to a role that may open it. */
  link?: { href: string; text: string };
}

export interface ViewCell {
  text: string;
  mono?: boolean;
  icon?: IconName;
  title?: string;
  /**
   * A disclosure in place of text: ConfigView renders it as a native
   * <details>, so keyboard and touch reach the lines (no title-only content).
   */
  details?: { summary: string; lines: string[] };
}

export interface ViewColumn<T> {
  id: string;
  header: string;
  /** The FIELD_PATHS path of the field the column shows, if it shows one; several, separated by a space. */
  path?: string;
  cell(item: T, i: number, live: LiveFacts): ViewCell;
}

export interface ViewTable {
  columns: { id: string; header: string; path?: string }[];
  rows: { key: string; cells: ViewCell[] }[];
}

export interface SectionView {
  rows: ViewRow[];
  table?: ViewTable;
  /** Shown instead of rows and a table when the section has nothing to show. */
  empty?: string;
  notes?: string[];
  /** Notes that warn: a listener the output needs is off, a watermark that cannot draw. */
  warnings?: string[];
}

export { CODEC_TEXT, codecText } from '../codecText';

const count = (n: number) => formatCount(n);
const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const onOff = (v: unknown) => (v === true ? 'On' : 'Off');
const boolIcon = (v: unknown): IconName => (v === true ? 'check' : 'close');

const POSITION: Record<string, string> = {
  '': 'Top left',
  tl: 'Top left',
  tr: 'Top right',
  bl: 'Bottom left',
  br: 'Bottom right',
  c: 'Centre',
};

/** The rung a rendition leaf belongs to, for the defaults that depend on its codec, encoder, profile or size. */
const rungOf = (h: Record<string, unknown>) => ({
  codec: str(h.codec),
  encoder: str(h.encoder),
  profile: str(h.profile),
});

/** A rung's preset: its own, or the encoder's default (native/encoder.go). */
const presetText = (preset: unknown, h: Record<string, unknown>) =>
  str(preset) !== '' ? str(preset) : `${presetsFor(codecOf(str(h.codec)), encoderOf(rungOf(h))).dflt} (default)`;

/** A rung's codec: "H.265 (HEVC)", or "H.264 (default)" when it writes none. */
const codecLeaf = (v: unknown) => {
  const c = str(v);
  if (c === '') return `${CODECS.h264.label} (default)`;
  return codecOf(c) === c ? CODECS[codecOf(c)].label : c;
};

/** How a rung fits: its mode, "Pad (default)" with both sides and none written, or "Not set". */
const resizeText = (v: unknown, h: Record<string, unknown>) =>
  str(v) !== '' ? resizeLabel(str(v)) : num(h.width) !== 0 && num(h.height) !== 0 ? 'Pad (default)' : 'Not set';

/** A rung's size: "1280 × 720 · Pad (default)", or "auto × 720" when one side follows the source. */
function sizeText(r: Rendition): string {
  const w = num(r.width);
  const h = num(r.height);
  if (w === 0 && h === 0) return 'Not set';
  const size = `${w === 0 ? 'auto' : w} × ${h === 0 ? 'auto' : h}`;
  return w !== 0 && h !== 0 ? `${size} · ${resizeText(r.resize_mode, { width: w, height: h })}` : size;
}

const channelsText = (v: unknown) => {
  const n = num(v);
  if (n === 0) return '2 (stereo, default)';
  if (n === 1) return '1 (mono)';
  if (n === 2) return '2 (stereo)';
  return String(n);
};

const layoutText = (v: unknown) => {
  const l = Array.isArray(v) ? (v as string[]) : [];
  const video = l.includes('video');
  const audio = l.includes('audio');
  if (video === audio) return 'Video and audio';
  return video ? 'Video only' : 'Audio only';
};

/** A text or a list of texts for people, redacted as every server text is; None without one. */
const proseText = (v: unknown) => {
  const s = Array.isArray(v) ? v.join(', ') : str(v);
  return s === '' ? 'None' : redactText(s);
};

/** An audio gain: "+3 dB", "-2.5 dB", or "0 dB (no change)". */
const gainText = (v: unknown) => (num(v) === 0 ? '0 dB (no change)' : `${num(v) > 0 ? '+' : ''}${num(v)} dB`);

/** A watermark's distance from its corner, where 0 is a distance and not the default; the centre has none. */
const marginText = (of: string) => (v: unknown, h: Record<string, unknown>) => {
  if (str(h.position) === 'c') return 'None: it is centred';
  return typeof v === 'number' ? `${v} % of the ${of}` : '2 % of the height (default)';
};

/** Which renditions are recorded: all, the first, or their labels. */
const recordedText = (v: unknown) => {
  if (Array.isArray(v)) return v.length === 0 ? 'None chosen' : v.join(', ');
  if (str(v) === '') return 'All (default)';
  return v === 'all' ? 'All' : v === 'first' ? 'The first of the ladder' : str(v);
};

/**
 * One leaf's wording. holder is the object that holds it (a rung, the
 * watermark), for the defaults that depend on a sibling: the preset on the
 * encoder, a rung's defaults on its codec, the watermark's size on whether
 * it draws an image.
 */
type Leaf = (v: unknown, holder: Record<string, unknown>) => string;

const LEAVES: Record<string, Leaf> = {
  name: (v) => str(v),
  title: proseText,
  description: proseText,
  tags: proseText,
  template: (v) => (str(v) === '' ? 'None' : str(v)),
  disabled: onOff,
  'inputs[].url': (v) => redactUrl(str(v)),
  'inputs[].timeout_sec': (v) => (num(v) === 0 ? '10 s (default)' : `${count(num(v))} s`),
  'inputs[].program': (v) => (num(v) === 0 ? 'First program' : String(num(v))),
  'inputs[].pids': (v) => (Array.isArray(v) && v.length > 0 ? v.join(', ') : 'All'),
  'inputs[].headers': (v) => {
    const names = v !== null && typeof v === 'object' ? Object.keys(v) : [];
    return names.length === 0 ? 'None' : names.join(', ');
  },
  layout: layoutText,
  audio_language: (v) => (str(v) === '' ? 'Not declared' : str(v)),
  ...Object.fromEntries(ALL_OUTPUTS.map((o) => [`outputs.${o}`, onOff])),
  'outputs.play_auth': onOff,
  'outputs.srt_passphrase': (v) => (str(v) === '' ? 'Not set' : 'Set'),
  'outputs.push[].url': (v) => redactUrl(str(v)),
  'outputs.push[].name': proseText,
  'outputs.push[].disabled': (v) => (v === true ? 'Switched off' : 'On'),
  playback_policy: (v) => (str(v) === '' ? 'None' : str(v)),
  'transcode.renditions[].label': (v) => str(v),
  'transcode.renditions[].copy': (v) => (v === true ? 'Copy of the source' : 'Off'),
  'transcode.renditions[].height': (v) => (num(v) === 0 ? 'Not set' : `${num(v)}p`),
  'transcode.renditions[].bitrate_kbps': (v) => (num(v) === 0 ? 'Not set' : `${count(num(v))} kbit/s`),
  'transcode.renditions[].max_bitrate_kbps': (v) => (num(v) === 0 ? 'Same as the bitrate' : `${count(num(v))} kbit/s`),
  'transcode.renditions[].codec': codecLeaf,
  'transcode.renditions[].encoder': (v, h) =>
    str(v) === '' ? `${encoderLabel(encoderOf(rungOf(h)))} (default)` : encoderLabel(str(v)),
  'transcode.renditions[].preset': presetText,
  'transcode.renditions[].profile': (v, h) =>
    str(v) === '' ? `Default (${CODECS[codecOf(str(h.codec))].profiles[0]})` : profileLabel(str(v)),
  'transcode.renditions[].level': (v) => (str(v) === '' ? 'Auto' : str(v)),
  'transcode.renditions[].width': (v) => (num(v) === 0 ? 'Not set' : `${num(v)} px`),
  'transcode.renditions[].resize_mode': resizeText,
  'transcode.renditions[].framerate': (v) => (str(v) === '' ? 'Source' : `${str(v)} fps`),
  'transcode.renditions[].b_frames': (v, h) => {
    // 0 is a choice, none, as -1 is; only a key left out is the default.
    if (typeof v !== 'number') return bframesDefault(codecOf(str(h.codec)), str(h.profile));
    return v === 0 || v === -1 ? 'None' : String(v);
  },
  'transcode.renditions[].no_fallback': onOff,
  'transcode.video.deinterlace': (v) => deinterlaceLabel(str(v)),
  'transcode.video.keyframe_interval_sec': (v) => (num(v) === 0 ? "Follows the source's key frames" : `${num(v)} s`),
  'transcode.audio.copy': onOff,
  'transcode.audio.bitrate_kbps': (v) => (num(v) === 0 ? '128 kbit/s (default)' : `${count(num(v))} kbit/s`),
  'transcode.audio.channels': channelsText,
  'transcode.audio.sample_rate': (v) => (num(v) === 0 ? '48000 Hz (default)' : `${num(v)} Hz`),
  'transcode.audio.gain_db': gainText,
  'transcode.watermark.text': (v) => (str(v) === '' ? 'None' : str(v)),
  'transcode.watermark.image': (v) => (str(v) === '' ? 'None' : str(v)),
  'transcode.watermark.font': (v) => (str(v) === '' ? 'Built-in DejaVu Sans' : str(v)),
  'transcode.watermark.position': (v) => POSITION[str(v)] ?? str(v),
  'transcode.watermark.margin_x_pct': marginText('width'),
  'transcode.watermark.margin_y_pct': marginText('height'),
  'transcode.watermark.opacity_pct': (v) => (num(v) === 0 ? '100 % (default)' : `${num(v)} %`),
  'transcode.watermark.size_pct': (v, h) => {
    if (num(v) !== 0) return `${num(v)} %`;
    return str(h.image) !== '' ? '15 % (default)' : '5 % (default)';
  },
  'transcode.watermark.time_zone': (v) => (str(v) === '' ? 'UTC (none set)' : str(v)),
  'dvr.retention_hours': (v) => (num(v) === 0 ? 'Off' : `${count(num(v))} h`),
  'dvr.max_size_mb': (v) => (num(v) === 0 ? 'No cap' : `${count(num(v))} MB`),
  'dvr.renditions': recordedText,
  'live.segment_sec': (v) => (num(v) === 0 ? `${DEFAULT_SEGMENT_SEC} s (default)` : `${num(v)} s`),
  'live.window_segments': (v) => (num(v) === 0 ? `${DEFAULT_WINDOW} (default)` : String(num(v))),
  'thumbnail.interval_sec': (v) => (num(v) === 0 ? 'Off' : `Every ${count(num(v))} s`),
  'thumbnail.height': (v) => (num(v) === 0 ? '180 px (default)' : `${num(v)} px`),
  'thumbnail.quality': (v) => (num(v) === 0 ? '80 (default)' : String(num(v))),
};

const leaf = (path: string, v: unknown, holder: Record<string, unknown> = {}) => {
  const f = LEAVES[path];
  return f === undefined ? String(v ?? '') : f(v, holder);
};

/**
 * One leaf in the cards' wording, for a FIELD_PATHS path or an indexed one
 * (transcode.renditions.1.preset): Task 8b's review writes its change lines
 * with it. An absent leaf reads as its zero value.
 */
export function formatLeaf(path: string, value: unknown, unit: Stream): string {
  const segs = path.split('.');
  let holder: Record<string, unknown> = {};
  const at = segs.findIndex((s) => /^\d+$/.test(s));
  if (at > 0 && segs.slice(0, at).join('.') === 'transcode.renditions')
    holder = (unit.transcode?.renditions?.[Number(segs[at])] ?? {}) as Record<string, unknown>;
  else if (path.startsWith('transcode.watermark.'))
    holder = (unit.transcode?.watermark ?? {}) as Record<string, unknown>;
  const norm = segs.map((s, i) => (/^\d+$/.test(s) ? null : /^\d+$/.test(segs[i + 1] ?? '') ? `${s}[]` : s));
  return leaf(norm.filter((s) => s !== null).join('.'), value, holder);
}

/** A cell from a leaf: its wording, mono for names and URLs, and the on/off icon for a boolean. */
function leafCell(path: string, item: object, key: string, o: { mono?: boolean; bool?: boolean } = {}): ViewCell {
  const v = (item as Record<string, unknown>)[key];
  const text = leaf(path, v, item as Record<string, unknown>);
  const cell: ViewCell = { text };
  if (o.mono === true) cell.mono = true;
  if (o.bool === true) cell.icon = boolIcon(v);
  return cell;
}

/**
 * An input's State cell: In use, Failed (seen failing, and not in use), or
 * Standby. The input the last error names says why and when in title.
 */
function inputState(i: number, live: LiveFacts): ViewCell {
  const st = live.status;
  const cell: ViewCell =
    st?.active_input === i
      ? { text: 'In use' }
      : live.failed.includes(i)
        ? { text: 'Failed', icon: 'warn' }
        : { text: 'Standby' };
  const err = st?.last_error;
  if (err !== undefined && inputOf(err) === i) {
    const at = st?.last_error_at;
    cell.title = `${partOf(err).text}${at === undefined ? '' : `, ${formatAgo(at)}`}`;
  }
  return cell;
}

export const INPUT_COLUMNS: readonly ViewColumn<Input>[] = [
  { id: 'input', header: 'Input', cell: (_, i) => ({ text: `Input ${i + 1}` }) },
  {
    id: 'state',
    header: 'State',
    cell: (_, i, live) => inputState(i, live),
  },
  {
    id: 'url',
    header: 'URL',
    path: 'inputs[].url',
    cell: (item) => {
      const text = redactUrl(item.url);
      return { text, mono: true, title: text };
    },
  },
  {
    id: 'timeout',
    header: 'Start limit',
    path: 'inputs[].timeout_sec',
    cell: (item) => leafCell('inputs[].timeout_sec', item, 'timeout_sec'),
  },
  {
    id: 'program',
    header: 'Program',
    path: 'inputs[].program',
    cell: (item) => leafCell('inputs[].program', item, 'program'),
  },
  { id: 'pids', header: 'PIDs', path: 'inputs[].pids', cell: (item) => leafCell('inputs[].pids', item, 'pids') },
  {
    id: 'headers',
    header: 'Headers',
    path: 'inputs[].headers',
    cell: (item) => leafCell('inputs[].headers', item, 'headers', { mono: item.headers !== undefined }),
  },
];

/** Input i's statistics, or null without stats (a v2.0.0 server) or without an entry for i. */
function statOf(i: number, live: LiveFacts): InputStat | null {
  const st = live.status;
  if (!hasStats(st)) return null;
  return st.input_stats.find((s) => s.index === i) ?? null;
}

/**
 * An input's State cell with stats: the server's state word (Active,
 * Standby, Opening, Retrying, Idle), "· pinned" for the input an operator
 * pinned, the warn icon while it retries, and the last error's title as
 * today. An idle input that failed (live.failed) reads Failed, with its own
 * last error and what the word rests on. Without stats for i, today's cell.
 */
function liveInputState(i: number, live: LiveFacts): ViewCell {
  const stat = statOf(i, live);
  const old = inputState(i, live);
  if (stat === null) return old;
  const pinned = live.status?.pinned_input === i;
  const failed = stat.state === 'idle' && live.failed.includes(i);
  const cell: ViewCell = { text: `${inputWord(stat.state, failed)}${pinned ? ' · pinned' : ''}` };
  if (live.status !== undefined && isDown(live.status, i, live.failed)) cell.icon = 'warn';
  const err = stat.errors.at(-1);
  if (failed && err !== undefined) cell.title = `${redactText(err.message)}, ${formatAgo(err.at)}. ${FAILED_LIMITS}`;
  else if (old.title !== undefined) cell.title = old.title;
  return cell;
}

/** An input's recent errors: None, or a disclosure "2, last 3 min ago" with one line per error, oldest first, redacted. */
function errorsCell(stat: InputStat): ViewCell {
  const last = stat.errors.at(-1);
  if (last === undefined) return { text: 'None' };
  const summary = `${count(stat.errors.length)}, last ${formatAgo(last.at)}`;
  return {
    text: summary,
    details: { summary, lines: stat.errors.map((e) => `${formatDateTime(e.at)}: ${redactText(e.message)}`) },
  };
}

/**
 * INPUT_COLUMNS with the live statistics (server v2.0.1, contract A):
 * State from input_stats, then Bitrate, Packet loss and Recent errors.
 * viewOf uses it when the status carries input_stats.
 */
export const INPUT_LIVE_COLUMNS: readonly ViewColumn<Input>[] = [
  ...INPUT_COLUMNS.slice(0, 1),
  { id: 'state', header: 'State', cell: (_, i, live) => liveInputState(i, live) },
  {
    id: 'bitrate',
    header: 'Bitrate',
    cell: (_, i, live) => {
      const r = statOf(i, live)?.bitrate_kbps ?? 0;
      return { text: r > 0 ? formatKbps(r) : '—' };
    },
  },
  {
    id: 'loss',
    header: 'Packet loss',
    cell: (_, i, live) => {
      const l = statOf(i, live)?.packet_loss;
      return { text: l === undefined ? 'Not measured' : lossText(l) };
    },
  },
  {
    id: 'errors',
    header: 'Recent errors',
    cell: (_, i, live) => {
      const stat = statOf(i, live);
      return stat === null ? { text: 'None' } : errorsCell(stat);
    },
  },
  ...INPUT_COLUMNS.slice(2),
];

/** A configured push beside the status entry it matched; or a status entry no configured push matched. */
export interface PushRow extends Push {
  live?: StatusPush;
}

const STATE_WORD = (s: string) => (s === '' ? 'Not running' : `${s[0]?.toUpperCase() ?? ''}${s.slice(1)}`);

/** Whether a push is switched off: in the config, or in a status that has not caught up with it. */
const pushOff = (p: PushRow) => p.disabled === true || p.live?.state === 'disabled';

const pushState = (p: PushRow) =>
  pushOff(p) ? 'Switched off' : p.live === undefined ? 'Not running' : STATE_WORD(p.live.state);

/** A count of a push that may run; a dash for one that is switched off, or that no status names. */
const pushCount = (p: PushRow, k: 'connects' | 'failures') =>
  p.live === undefined || pushOff(p) ? '—' : count(p.live[k]);

export const PUSH_COLUMNS: readonly ViewColumn<PushRow>[] = [
  { id: 'push', header: 'Push', cell: (_, i) => ({ text: `Push ${i + 1}` }) },
  {
    id: 'name',
    header: 'Name',
    path: 'outputs.push[].name',
    cell: (item) => ({ text: str(item.name) === '' ? '—' : redactText(str(item.name)) }),
  },
  {
    id: 'url',
    header: 'URL',
    path: 'outputs.push[].url',
    cell: (item) => {
      const text = redactUrl(item.url);
      return { text, mono: true, title: text };
    },
  },
  {
    id: 'state',
    header: 'State',
    path: 'outputs.push[].disabled',
    cell: (item) => ({ text: pushState(item) }),
  },
  {
    id: 'connects',
    header: 'Connects',
    cell: (item) => ({ text: pushCount(item, 'connects') }),
  },
  {
    id: 'failures',
    header: 'Failures',
    cell: (item) => ({ text: pushCount(item, 'failures') }),
  },
  {
    id: 'last_error',
    header: 'Last error',
    cell: (item) => {
      const e = item.live?.last_error ?? '';
      if (e === '') return { text: '—' };
      const text = redactText(e);
      return { text, title: text };
    },
  },
];

/** PUSH_COLUMNS as the server knows them: no names on one older than v2.0.1. */
const pushColumns = (live: LiveFacts) =>
  live.v201 === false ? PUSH_COLUMNS.filter((c) => c.id !== 'name') : PUSH_COLUMNS;

/**
 * The configured pushes beside their status entries. An entry matches a
 * push when its target is the push's redacted URL. Among those that redact
 * alike every push first takes an entry of its own name; then the pushes
 * and the entries left are matched in order. An entry that matches no push is
 * listed after them, with its target as the URL.
 */
export function matchPushes(pushes: readonly Push[], entries: readonly StatusPush[]): PushRow[] {
  const free = [...entries];
  const take = (p: Push, sameName: boolean): StatusPush | undefined => {
    const target = redactUrl(p.url);
    const at = free.findIndex((e) => e.target === target && (!sameName || str(e.name) === str(p.name)));
    return at < 0 ? undefined : free.splice(at, 1)[0];
  };
  const named = pushes.map((p) => take(p, true));
  const rows: PushRow[] = pushes.map((p, i) => {
    const live = named[i] ?? take(p, false);
    return live === undefined ? { ...p } : { ...p, live };
  });
  for (const e of free) rows.push({ url: e.target, ...(e.name === undefined ? {} : { name: e.name }), live: e });
  return rows;
}

const rungCell = (path: string, key: keyof Rendition, o: { mono?: boolean; bool?: boolean; encode?: boolean } = {}) =>
  ((item: Rendition) =>
    o.encode === true && item.copy === true ? { text: '—' } : leafCell(path, item, key, o)) satisfies (
    item: Rendition,
  ) => ViewCell;

const rung = (
  id: string,
  header: string,
  key: keyof Rendition,
  o: { mono?: boolean; bool?: boolean; encode?: boolean } = {},
) => {
  const path = `transcode.renditions[].${key}`;
  return { id, header, path, cell: rungCell(path, key, o) };
};

export const RUNG_COLUMNS: readonly ViewColumn<Rendition>[] = [
  rung('label', 'Label', 'label', { mono: true }),
  rung('copy', 'Copy', 'copy', { bool: true }),
  rung('height', 'Height', 'height', { encode: true }),
  rung('bitrate', 'Bitrate', 'bitrate_kbps', { encode: true }),
  rung('peak', 'Peak', 'max_bitrate_kbps', { encode: true }),
  rung('encoder', 'Encoder', 'encoder', { encode: true }),
  rung('preset', 'Preset', 'preset', { encode: true }),
  rung('b_frames', 'B-frames', 'b_frames', { encode: true }),
  rung('no_fallback', 'No fallback', 'no_fallback', { bool: true, encode: true }),
];

/**
 * RUNG_COLUMNS with server v2.0.1's fields: Codec, Size (the width, the
 * height and how the source fits) in Height's place, Frame rate, Profile
 * and Level.
 */
export const RUNG_V201_COLUMNS: readonly ViewColumn<Rendition>[] = [
  rung('label', 'Label', 'label', { mono: true }),
  rung('copy', 'Copy', 'copy', { bool: true }),
  rung('codec', 'Codec', 'codec', { encode: true }),
  {
    id: 'size',
    header: 'Size',
    path: ['width', 'height', 'resize_mode'].map((k) => `transcode.renditions[].${k}`).join(' '),
    cell: (item) => ({ text: item.copy === true ? '—' : sizeText(item) }),
  },
  rung('framerate', 'Frame rate', 'framerate', { encode: true }),
  rung('bitrate', 'Bitrate', 'bitrate_kbps', { encode: true }),
  rung('peak', 'Peak', 'max_bitrate_kbps', { encode: true }),
  rung('encoder', 'Encoder', 'encoder', { encode: true }),
  rung('preset', 'Preset', 'preset', { encode: true }),
  rung('profile', 'Profile', 'profile', { encode: true }),
  rung('level', 'Level', 'level', { encode: true }),
  rung('b_frames', 'B-frames', 'b_frames', { encode: true }),
  rung('no_fallback', 'No fallback', 'no_fallback', { bool: true, encode: true }),
];

const V201_KEYS = ['codec', 'width', 'resize_mode', 'framerate', 'profile', 'level'] as const;

/**
 * The ladder's columns: v2.0.1's when the status is one of its (canSwitch)
 * or a rung writes one of its fields; else the columns of a v2.0.0 server.
 */
const rungBase = (ladder: readonly Rendition[], live: LiveFacts) =>
  canSwitch(live.status) || ladder.some((r) => V201_KEYS.some((k) => r[k] !== undefined))
    ? RUNG_V201_COLUMNS
    : RUNG_COLUMNS;

/** Whether the stream has video settings to show: a v2.0.1 server's status, or a document that writes them. */
export const showsVideo = (s: Stream, live: LiveFacts) => canSwitch(live.status) || s.transcode?.video !== undefined;

/** A rung's live figures: its size, frame rate, rate against its target and speed, e.g. "1280×720 · 29.97 fps · 2.4 of 2.5 Mbit/s · 1.00×". */
export function rungNow(r: RenditionStat): string {
  return renditionFigures(r);
}

/** The codecs a rung is served with ("avc1.4D401F,mp4a.40.2"): the server's string, or its tracks' own. */
const rungCodecs = (r: RenditionStat) =>
  r.codecs ?? r.tracks.flatMap((t) => (t.codecs === undefined || t.codecs === '' ? [] : [t.codecs])).join(',');

/**
 * The ladder's columns (rungBase), with Now and Codecs after Label when the status lists the
 * running renditions (server v2.0.1). A rung is matched to its rendition
 * by label; one with none reads Not running.
 */
function rungColumns(ladder: readonly Rendition[], live: LiveFacts): readonly ViewColumn<Rendition>[] {
  const base = rungBase(ladder, live);
  const running = live.status?.renditions;
  if (running === undefined) return base;
  const of = (item: Rendition) => running.find((r) => r.label === item.label);
  const nowColumns: ViewColumn<Rendition>[] = [
    {
      id: 'now',
      header: 'Now',
      cell: (item) => {
        const r = of(item);
        return { text: r === undefined ? 'Not running' : rungNow(r) || '—' };
      },
    },
    {
      id: 'codecs',
      header: 'Codecs',
      cell: (item) => {
        const r = of(item);
        if (r === undefined) return { text: 'Not running' };
        const c = rungCodecs(r);
        return c === '' ? { text: '—' } : { text: c, mono: true };
      },
    },
  ];
  return [...base.slice(0, 1), ...nowColumns, ...base.slice(1)];
}

/** The note for B-frame caps: NVENC encoding fewer B-frames than asked is information, never a warning. */
const bframesNote = (n: number) =>
  `${plural(n, 'B-frame cap', 'B-frame caps')}: the GPU's NVENC encodes fewer B-frames than asked, and those renditions still run on the GPU.`;

/** A table of items under columns. */
export function tableOf<T>(
  columns: readonly ViewColumn<T>[],
  items: readonly T[],
  live: LiveFacts,
  key: (i: number) => string,
): ViewTable {
  return {
    columns: columns.map((c) =>
      c.path === undefined ? { id: c.id, header: c.header } : { id: c.id, header: c.header, path: c.path },
    ),
    rows: items.map((item, i) => ({ key: key(i), cells: columns.map((c) => c.cell(item, i, live)) })),
  };
}

/** A row for one leaf of holder. */
function leafRow(
  path: string,
  label: string,
  holder: object | undefined,
  key: string,
  o: { mono?: boolean; bool?: boolean; prose?: boolean; icon?: IconName } = {},
): ViewRow {
  const h = (holder ?? {}) as Record<string, unknown>;
  const v = h[key];
  const r: ViewRow = { path, label, text: leaf(path, v, h) };
  if (o.mono === true && str(v) !== '') r.mono = true;
  if (o.prose === true) r.prose = true;
  if (o.bool === true) r.icon = boolIcon(v);
  if (o.icon !== undefined) r.icon = o.icon;
  return r;
}

const ladderOf = (s: Stream) => s.transcode?.renditions ?? [];

/** The child process's counters, or nothing without a status entry for it. */
const child = (live: LiveFacts) => live.status?.transcoder;

/**
 * What section id shows for resolved: rows, a table, an empty line and
 * notes, the live state merged in. endpoints is /me's, for the listener
 * warnings of Outputs.
 */
export function viewOf(id: SectionId, resolved: Stream, live: LiveFacts, endpoints: Endpoints): SectionView {
  const st = live.status;
  const v201 = live.v201 !== false;
  switch (id) {
    case 'general':
      return {
        rows: [
          { path: 'name', label: 'Name', text: resolved.name ?? '', mono: true },
          ...(v201
            ? [
                leafRow('title', 'Title', resolved, 'title', { prose: true }),
                leafRow('description', 'Description', resolved, 'description', { prose: true }),
                leafRow('tags', 'Tags', resolved, 'tags', { prose: true }),
              ]
            : []),
          leafRow('template', 'Template', resolved, 'template', { mono: true }),
          leafRow('disabled', 'Disabled', resolved, 'disabled', { bool: true }),
        ],
      };

    case 'inputs': {
      const inputs = resolved.inputs ?? [];
      const view: SectionView = { rows: [] };
      if (inputs.length === 0) view.empty = 'No inputs: the stream has nothing to read.';
      else view.table = tableOf(hasStats(st) ? INPUT_LIVE_COLUMNS : INPUT_COLUMNS, inputs, live, (i) => `input-${i}`);
      if (st !== undefined) view.notes = [plural(st.input_switches, 'input switch', 'input switches')];
      return view;
    }

    case 'tracks': {
      const view: SectionView = {
        rows: [
          leafRow('layout', 'Layout', resolved, 'layout'),
          leafRow('audio_language', 'Audio language', resolved, 'audio_language', { mono: true }),
        ],
      };
      // The measured tracks, one line each (server v2.0.1); a v2.0.0 status measures none.
      if (hasStats(st) && st.tracks.length > 0)
        view.notes = st.tracks.map((t) => `Track ${t.track}, ${t.kind}: ${trackLine(t)}`);
      return view;
    }

    case 'outputs': {
      const o = resolved.outputs ?? {};
      const warnings: string[] = [];
      const rows = ALL_OUTPUTS.map((k) => {
        const r = leafRow(`outputs.${k}`, OUTPUT_LABEL[k], o, k, { bool: true });
        if (o[k] === true) {
          if (st !== undefined) r.text += ` · ${plural(st.sessions[k] ?? 0, 'viewer', 'viewers')}`;
          const gap = listenerGap(k, endpoints);
          if (gap !== null)
            warnings.push(
              `${OUTPUT_LABEL[k]}: ${gap}${k === 'rtmp' || k === 'rtsp' || k === 'srt' ? ` ${LISTENER_REFUSED}` : ''}`,
            );
        }
        return r;
      });
      return warnings.length === 0 ? { rows } : { rows, warnings };
    }

    case 'protection': {
      const o = resolved.outputs ?? {};
      const set = str(o.srt_passphrase) !== '';
      return {
        rows: [
          leafRow('outputs.play_auth', 'Play token required', o, 'play_auth', { bool: true }),
          set
            ? { path: 'outputs.srt_passphrase', label: 'SRT passphrase', text: 'Set', icon: 'lock' }
            : { path: 'outputs.srt_passphrase', label: 'SRT passphrase', text: 'Not set' },
        ],
      };
    }

    case 'policy': {
      if (live.policies?.missing === true) return { rows: [], empty: NO_POLICIES };
      const path = 'playback_policy';
      const code = resolved.playback_policy ?? '';
      const row = leafRow(path, 'Policy', resolved, path, { mono: true });
      if (code === '') return { rows: [row] };
      const linked = { ...row, link: { href: `/policies/${encodeURIComponent(code)}`, text: code } };
      if (live.policies?.failed === true) return { rows: [linked], warnings: ['The policies could not be read.'] };
      const p = live.policies?.list?.find((x) => x.code === code);
      return {
        rows: [
          linked,
          { path, label: 'Token', text: p === undefined ? '—' : tokenText(p) },
          { path, label: 'Rules', text: p === undefined ? '—' : redactText(rulesSummary(p)) },
        ],
      };
    }

    case 'push': {
      const items = matchPushes(resolved.outputs?.push ?? [], st?.pushes ?? []);
      if (items.length === 0) return { rows: [], empty: 'No push destinations.' };
      return { rows: [], table: tableOf(pushColumns(live), items, live, (i) => `push-${i}`) };
    }

    case 'transcoder': {
      const ladder = ladderOf(resolved);
      const audio = resolved.transcode?.audio;
      if (ladder.length === 0 && audio === undefined)
        return { rows: [{ path: 'transcode', label: 'Transcoder', text: 'No transcoder: the source as it comes' }] };
      const view: SectionView = { rows: [] };
      if (ladder.length > 0) view.table = tableOf(rungColumns(ladder, live), ladder, live, (i) => `rung-${i}`);
      else
        view.rows.push({
          path: 'transcode.renditions',
          label: 'Renditions',
          text: 'None: the source video as it comes',
        });
      if (ladder.length > 0 && showsVideo(resolved, live))
        view.rows.push(
          leafRow('transcode.video.deinterlace', 'Deinterlace', resolved.transcode?.video, 'deinterlace'),
          leafRow(
            'transcode.video.keyframe_interval_sec',
            'Key frame every',
            resolved.transcode?.video,
            'keyframe_interval_sec',
          ),
        );
      if (audio === undefined)
        view.rows.push({
          path: 'transcode.audio',
          label: 'Audio',
          text: `Encoded: ${leaf('transcode.audio.bitrate_kbps', 0)}, ${leaf('transcode.audio.sample_rate', 0)}, ${leaf('transcode.audio.channels', 0)}`,
        });
      else
        view.rows.push(
          leafRow('transcode.audio.copy', 'Audio copied from the source', audio, 'copy', { bool: true }),
          leafRow('transcode.audio.bitrate_kbps', 'Audio bitrate', audio, 'bitrate_kbps'),
          leafRow('transcode.audio.channels', 'Channels', audio, 'channels'),
          leafRow('transcode.audio.sample_rate', 'Sample rate', audio, 'sample_rate'),
        );
      if (audio !== undefined && v201) {
        const gain = leafRow('transcode.audio.gain_db', 'Gain', audio, 'gain_db');
        if (audio.copy === true && num(audio.gain_db) !== 0) gain.text += ': does nothing beside a copy';
        view.rows.push(gain);
      }
      const c = child(live);
      if (ladder.length > 0 && st !== undefined)
        view.notes =
          c === undefined
            ? ['Not running']
            : [
                c.pid > 0 ? 'Running' : 'Not running',
                `${count(c.spawns)} starts, ${count(c.exits)} exits, ${count(c.encoder_fallbacks)} encoder fallbacks, ${count(c.encoder_refusals)} refusals`,
                ...((c.bframes_capped ?? 0) > 0 ? [bframesNote(c.bframes_capped ?? 0)] : []),
              ];
      return view;
    }

    case 'watermark': {
      const w = resolved.transcode?.watermark;
      if (w === undefined || (str(w.text) === '' && str(w.image) === ''))
        return { rows: [], empty: 'No watermark: nothing is drawn.' };
      const view: SectionView = {
        rows: [
          leafRow('transcode.watermark.text', 'Text', w, 'text'),
          leafRow('transcode.watermark.image', 'Image', w, 'image', { mono: true }),
          leafRow('transcode.watermark.font', 'Font', w, 'font', { mono: true }),
          leafRow('transcode.watermark.position', 'Position', w, 'position'),
          ...(v201
            ? [
                leafRow('transcode.watermark.margin_x_pct', 'Margin from the side', w, 'margin_x_pct'),
                leafRow('transcode.watermark.margin_y_pct', 'Margin from the top or bottom', w, 'margin_y_pct'),
              ]
            : []),
          leafRow('transcode.watermark.opacity_pct', 'Opacity', w, 'opacity_pct'),
          leafRow('transcode.watermark.size_pct', 'Size', w, 'size_pct'),
          leafRow('transcode.watermark.time_zone', 'Time zone', w, 'time_zone', { mono: true }),
        ],
      };
      if (ladderOf(resolved).length === 0) view.warnings = ['It draws only on renditions, and this stream has none.'];
      return view;
    }

    case 'dvr': {
      const d = resolved.dvr;
      const rows = [
        leafRow('dvr.retention_hours', 'Keep for', d, 'retention_hours'),
        leafRow('dvr.max_size_mb', 'Size cap', d, 'max_size_mb'),
      ];
      // Which renditions: a stream with no ladder has none to choose from.
      const ladder = ladderOf(resolved);
      if (v201 && num(d?.retention_hours) > 0 && ladder.length > 0) {
        const r = leafRow('dvr.renditions', 'Renditions recorded', d, 'renditions');
        if (d?.renditions === 'first') r.text = `The first: ${ladder[0]?.label ?? ''}`;
        rows.push(r);
      }
      if (num(d?.retention_hours) > 0)
        rows.push({
          path: 'dvr',
          label: 'Recording',
          text: '',
          link: { href: `/dvr/${encodeURIComponent(resolved.name ?? '')}`, text: 'Open the DVR page' },
        });
      return { rows };
    }

    case 'live': {
      const o = resolved.outputs ?? {};
      const view: SectionView = {
        rows: [
          leafRow('live.segment_sec', 'Segment length', resolved.live, 'segment_sec'),
          leafRow('live.window_segments', 'Segments listed', resolved.live, 'window_segments'),
          {
            path: 'live',
            label: 'Playlist',
            text: playlistText(liveOf(resolved.live), keyframeEvery(resolved.transcode)),
          },
        ],
      };
      if (o.hls !== true && o.dash !== true) view.notes = [LIVE_OFF];
      return view;
    }

    case 'thumbnail': {
      const t = resolved.thumbnail;
      const view: SectionView = {
        rows: [
          leafRow('thumbnail.interval_sec', 'Shots', t, 'interval_sec'),
          leafRow('thumbnail.height', 'Height', t, 'height'),
          leafRow('thumbnail.quality', 'JPEG quality', t, 'quality'),
        ],
      };
      const c = child(live);
      if (c !== undefined) {
        const notes = [plural(c.thumbnails, 'shot made', 'shots made')];
        // Without a ladder the child is the thumbnailer, which reports no PID: it runs while started more than it exited.
        if (ladderOf(resolved).length === 0)
          notes.push(
            c.spawns > c.exits
              ? `Thumbnailer: Running · ${count(c.spawns)} starts, ${count(c.exits)} exits`
              : 'Thumbnailer: Not running',
          );
        view.notes = notes;
      }
      return view;
    }
  }
}
