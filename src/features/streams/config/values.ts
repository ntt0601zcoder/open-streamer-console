import type { Rendition } from '../../../api/contract';
import type { Status, Stream } from '../../../api/queries';
import type { components } from '../../../api/schema';
import { redactText, redactUrl } from '../../../lib/redact';
import { formatAgo, formatCount } from '../../../ui/format';
import type { IconName } from '../../../ui/icons';
import { ALL_OUTPUTS, type Endpoints } from '../../play/urls';
import { inputOf, partOf } from '../health';
import { OUTPUT_LABEL } from '../rows';
import { LISTENER_REFUSED, listenerGap } from './listeners';
import type { SectionId } from './sections';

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
}

export interface ViewRow {
  /** The FIELD_PATHS path the row shows (or a unit root, for a row that sums one up). */
  path: string;
  label: string;
  text: string;
  mono?: boolean;
  icon?: IconName;
  /** An in-app link the row holds; ConfigView shows it only to a role that may open it. */
  link?: { href: string; text: string };
}

export interface ViewCell {
  text: string;
  mono?: boolean;
  icon?: IconName;
  title?: string;
}

export interface ViewColumn<T> {
  id: string;
  header: string;
  /** The FIELD_PATHS path of the field the column shows, if it shows one. */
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

/** Codec names as people write them; any other is upper-cased. */
export const CODEC_TEXT: Record<string, string> = {
  h264: 'H.264',
  h265: 'H.265',
  hevc: 'H.265',
  aac: 'AAC',
  opus: 'Opus',
  mp3: 'MP3',
  av1: 'AV1',
};

export const codecText = (codec: string): string => CODEC_TEXT[codec.toLowerCase()] ?? codec.toUpperCase();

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

const ENCODER: Record<string, string> = { '': 'x264 (default)', x264: 'x264', nvenc: 'NVENC' };

/** A rung's preset: its own, or the encoder's default (native/encoder.go). */
const presetText = (preset: unknown, encoder: unknown) =>
  str(preset) !== '' ? str(preset) : encoder === 'nvenc' ? 'p4 (default)' : 'veryfast (default)';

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

/**
 * One leaf's wording. holder is the object that holds it (a rung, the
 * watermark), for the defaults that depend on a sibling: the preset on the
 * encoder, the watermark's size on whether it draws an image.
 */
type Leaf = (v: unknown, holder: Record<string, unknown>) => string;

const LEAVES: Record<string, Leaf> = {
  name: (v) => str(v),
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
  'transcode.renditions[].label': (v) => str(v),
  'transcode.renditions[].copy': (v) => (v === true ? 'Copy of the source' : 'Off'),
  'transcode.renditions[].height': (v) => (num(v) === 0 ? 'Not set' : `${num(v)}p`),
  'transcode.renditions[].bitrate_kbps': (v) => (num(v) === 0 ? 'Not set' : `${count(num(v))} kbit/s`),
  'transcode.renditions[].max_bitrate_kbps': (v) => (num(v) === 0 ? 'Same as the bitrate' : `${count(num(v))} kbit/s`),
  'transcode.renditions[].encoder': (v) => ENCODER[str(v)] ?? str(v),
  'transcode.renditions[].preset': (v, h) => presetText(v, h.encoder),
  'transcode.renditions[].b_frames': (v) => {
    const n = num(v);
    if (n === 0) return 'Encoder default (2)';
    return n === -1 ? 'None' : String(n);
  },
  'transcode.renditions[].no_fallback': onOff,
  'transcode.audio.copy': onOff,
  'transcode.audio.bitrate_kbps': (v) => (num(v) === 0 ? '128 kbit/s (default)' : `${count(num(v))} kbit/s`),
  'transcode.audio.channels': channelsText,
  'transcode.audio.sample_rate': (v) => (num(v) === 0 ? '48000 Hz (default)' : `${num(v)} Hz`),
  'transcode.watermark.text': (v) => (str(v) === '' ? 'None' : str(v)),
  'transcode.watermark.image': (v) => (str(v) === '' ? 'None' : str(v)),
  'transcode.watermark.font': (v) => (str(v) === '' ? 'Built-in DejaVu Sans' : str(v)),
  'transcode.watermark.position': (v) => POSITION[str(v)] ?? str(v),
  'transcode.watermark.opacity_pct': (v) => (num(v) === 0 ? '100 % (default)' : `${num(v)} %`),
  'transcode.watermark.size_pct': (v, h) => {
    if (num(v) !== 0) return `${num(v)} %`;
    return str(h.image) !== '' ? '15 % (default)' : '5 % (default)';
  },
  'transcode.watermark.time_zone': (v) => (str(v) === '' ? 'UTC (none set)' : str(v)),
  'dvr.retention_hours': (v) => (num(v) === 0 ? 'Off' : `${count(num(v))} h`),
  'dvr.max_size_mb': (v) => (num(v) === 0 ? 'No cap' : `${count(num(v))} MB`),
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

/** A configured push beside the status entry it matched; or a status entry no configured push matched. */
export interface PushRow extends Push {
  live?: StatusPush;
}

const STATE_WORD = (s: string) => (s === '' ? 'Not running' : `${s[0]?.toUpperCase() ?? ''}${s.slice(1)}`);

export const PUSH_COLUMNS: readonly ViewColumn<PushRow>[] = [
  { id: 'push', header: 'Push', cell: (_, i) => ({ text: `Push ${i + 1}` }) },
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
    cell: (item) => ({ text: item.live === undefined ? 'Not running' : STATE_WORD(item.live.state) }),
  },
  {
    id: 'connects',
    header: 'Connects',
    cell: (item) => ({ text: item.live === undefined ? '—' : count(item.live.connects) }),
  },
  {
    id: 'failures',
    header: 'Failures',
    cell: (item) => ({ text: item.live === undefined ? '—' : count(item.live.failures) }),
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

/**
 * The configured pushes beside their status entries. An entry matches a
 * push when its target is the push's redacted URL; among pushes and
 * entries that redact alike, the k-th push takes the k-th entry. An entry
 * that matches no push is listed after them, with its target as the URL.
 */
export function matchPushes(pushes: readonly Push[], entries: readonly StatusPush[]): PushRow[] {
  const free = [...entries];
  const rows: PushRow[] = pushes.map((p) => {
    const at = free.findIndex((e) => e.target === redactUrl(p.url));
    if (at < 0) return { url: p.url };
    const [live] = free.splice(at, 1);
    return live === undefined ? { url: p.url } : { url: p.url, live };
  });
  for (const e of free) rows.push({ url: e.target, live: e });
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
  o: { mono?: boolean; bool?: boolean; icon?: IconName } = {},
): ViewRow {
  const h = (holder ?? {}) as Record<string, unknown>;
  const v = h[key];
  const r: ViewRow = { path, label, text: leaf(path, v, h) };
  if (o.mono === true && str(v) !== '') r.mono = true;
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
  switch (id) {
    case 'general':
      return {
        rows: [
          { path: 'name', label: 'Name', text: resolved.name ?? '', mono: true },
          leafRow('template', 'Template', resolved, 'template', { mono: true }),
          leafRow('disabled', 'Disabled', resolved, 'disabled', { bool: true }),
        ],
      };

    case 'inputs': {
      const inputs = resolved.inputs ?? [];
      const view: SectionView = { rows: [] };
      if (inputs.length === 0) view.empty = 'No inputs: the stream has nothing to read.';
      else view.table = tableOf(INPUT_COLUMNS, inputs, live, (i) => `input-${i}`);
      if (st !== undefined) view.notes = [plural(st.input_switches, 'input switch', 'input switches')];
      return view;
    }

    case 'tracks':
      return {
        rows: [
          leafRow('layout', 'Layout', resolved, 'layout'),
          leafRow('audio_language', 'Audio language', resolved, 'audio_language', { mono: true }),
        ],
      };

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

    case 'push': {
      const items = matchPushes(resolved.outputs?.push ?? [], st?.pushes ?? []);
      if (items.length === 0) return { rows: [], empty: 'No push destinations.' };
      return { rows: [], table: tableOf(PUSH_COLUMNS, items, live, (i) => `push-${i}`) };
    }

    case 'transcoder': {
      const ladder = ladderOf(resolved);
      const audio = resolved.transcode?.audio;
      if (ladder.length === 0 && audio === undefined)
        return { rows: [{ path: 'transcode', label: 'Transcoder', text: 'No transcoder: the source as it comes' }] };
      const view: SectionView = { rows: [] };
      if (ladder.length > 0) view.table = tableOf(RUNG_COLUMNS, ladder, live, (i) => `rung-${i}`);
      else
        view.rows.push({
          path: 'transcode.renditions',
          label: 'Renditions',
          text: 'None: the source video as it comes',
        });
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
      const c = child(live);
      if (ladder.length > 0 && st !== undefined)
        view.notes =
          c === undefined
            ? ['Not running']
            : [
                c.pid > 0 ? 'Running' : 'Not running',
                `${count(c.spawns)} starts, ${count(c.exits)} exits, ${count(c.encoder_fallbacks)} encoder fallbacks, ${count(c.encoder_refusals)} refusals`,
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
      if (num(d?.retention_hours) > 0)
        rows.push({
          path: 'dvr',
          label: 'Recording',
          text: '',
          link: { href: `/dvr/${encodeURIComponent(resolved.name ?? '')}`, text: 'Open the DVR page' },
        });
      return { rows };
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
