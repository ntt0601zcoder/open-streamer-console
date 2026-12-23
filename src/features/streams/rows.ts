import type { Status, StreamList } from '../../api/queries';
import { redactText, redactUrl } from '../../lib/redact';
import { type OutputName, servedOutputs } from '../play/urls';
import { failedOf, type Health, healthOf, type InputMemo } from './health';
import { labelsOf } from './labels';
import { hasStats, measuring } from './stats';

/**
 * One line of the Streams list: a configured stream (from /streams'
 * streams) or a runtime stream (from its runtime array), joined with its
 * entry of the one /status read (R-CN11). A runtime stream has no record,
 * so it is never disabled and can't be deleted.
 */
export interface StreamRow {
  name: string;
  kind: 'configured' | 'runtime';
  disabled: boolean;
  template?: string;
  /** Its document's title and tags (server v2.0.1), redacted; absent without one. */
  title?: string;
  tags?: readonly string[];
  state: Status['state'] | 'disabled';
  /** The input in use, redacted; absent when none is. */
  activeInput?: string;
  served: string[];
  /** The outputs that are on, from the status; [] with no status. */
  outputs: OutputName[];
  /** Live play sessions over every output. */
  viewers: number;
  /** Redacted; kept for the sort and the filter. */
  lastError?: string;
  /** The row's whole status, read by the State, Input and Health cells. */
  status?: Status;
  /** The inputs seen failing (health.ts), for status's inputs. */
  failed?: readonly number[];
  /** Exhausted or Degraded, or no label (health.ts). */
  health?: Health;
  /** Its open recording gets media (/metrics' openstreamer_dvr_recording): the REC chip. */
  recording?: boolean;
  /**
   * Its generation was first seen less than MEASURE_MS before the read (stats.ts),
   * so a rate of 0 says Measuring… and not an amber dash. Computed when the
   * rows are built, so the read time itself never reaches a row; false
   * without stats or without a read time.
   */
  measuring: boolean;
}

/** Notes a status in the shared input memory and returns the stream's memo (useInputMemos().note). */
export type NoteStatus = (st: Status) => InputMemo;

export type RowState = StreamRow['state'];

/** An output's word: a protocol chip, a viewer count. */
export const OUTPUT_LABEL: Record<OutputName, string> = {
  hls: 'HLS',
  dash: 'DASH',
  httpts: 'HTTP-TS',
  rtmp: 'RTMP',
  rtsp: 'RTSP',
  srt: 'SRT',
};

/** Names in natural order: cam2 before cam10. */
export const nameOrder = new Intl.Collator('en', { numeric: true });

/** Every row state, trouble first: the order of a sort by state. */
export const STATE_ORDER: readonly RowState[] = ['no_input', 'backoff', 'starting', 'running', 'stopped', 'disabled'];

/** Where state falls in STATE_ORDER. */
export function stateRank(state: RowState): number {
  return STATE_ORDER.indexOf(state);
}

/**
 * Whether a stream wants a look: labelled Exhausted or Degraded, or in
 * backoff or with no input. A disabled stream never does.
 */
export function needsAttention(r: StreamRow): boolean {
  if (r.disabled) return false;
  return (r.health !== undefined && r.health.label !== null) || r.state === 'backoff' || r.state === 'no_input';
}

/** The live play sessions of a status, over every output. */
export function viewersOf(st: Status): number {
  let n = 0;
  for (const v of Object.values(st.sessions)) n += v;
  return n;
}

function fromStatus(
  row: StreamRow,
  st: Status | undefined,
  note: NoteStatus | undefined,
  at: number | undefined,
): StreamRow {
  if (st === undefined) return row;
  row.status = st;
  const memo = note?.(st);
  row.measuring = at !== undefined && hasStats(st) && measuring(st, at, memo?.generation);
  row.failed = failedOf(st, memo);
  // A disabled stream is never labelled; its status is stopped anyway.
  row.health = row.disabled ? { label: null, reasons: [] } : healthOf(st, memo);
  if (!row.disabled) row.state = st.state;
  const input = st.active_input >= 0 ? st.inputs[st.active_input] : undefined;
  if (input !== undefined) row.activeInput = redactUrl(input);
  row.served = st.served;
  row.outputs = servedOutputs(st.outputs);
  row.viewers = viewersOf(st);
  if (st.last_error !== undefined && st.last_error !== '') row.lastError = redactText(st.last_error);
  return row;
}

function base(name: string, kind: StreamRow['kind'], disabled: boolean, template: string | undefined): StreamRow {
  const row: StreamRow = {
    name,
    kind,
    disabled,
    state: disabled ? 'disabled' : 'stopped',
    served: [],
    outputs: [],
    viewers: 0,
    measuring: false,
  };
  if (template !== undefined && template !== '') row.template = template;
  return row;
}

/**
 * The rows of list joined with statuses, by name in natural order. A stream with no status
 * yet is stopped. A runtime stream that /status reports before /streams
 * does (an auto-publish between the two reads) is shown; a configured
 * name that /streams no longer lists (deleted between them) is not.
 * note, when given, feeds each status to the shared input memory, whose
 * memo gives the row its failed inputs, its Exhausted label and when its
 * generation was first seen. recording names the streams whose recording
 * gets media. at is the read's time (dataUpdatedAt), which sets each row's
 * measuring; without it no row is measuring (there is no default: a 0
 * would make every row measure).
 */
export function buildRows(
  list: StreamList,
  statuses: Status[],
  note?: NoteStatus,
  recording?: ReadonlySet<string>,
  at?: number,
): StreamRow[] {
  const byName = new Map<string, Status>();
  for (const st of statuses) byName.set(st.name, st);
  const rows: StreamRow[] = [];
  const seen = new Set<string>();
  for (const s of list.streams) {
    const name = s.name ?? '';
    if (name === '' || seen.has(name)) continue;
    seen.add(name);
    const row = { ...base(name, 'configured', s.disabled === true, s.template), ...labelsOf(s) };
    rows.push(fromStatus(row, byName.get(name), note, at));
  }
  for (const r of list.runtime) {
    if (seen.has(r.name)) continue;
    seen.add(r.name);
    rows.push(fromStatus(base(r.name, 'runtime', false, r.template), byName.get(r.name), note, at));
  }
  for (const st of statuses) {
    if (seen.has(st.name) || st.runtime !== true) continue;
    seen.add(st.name);
    rows.push(fromStatus(base(st.name, 'runtime', false, st.template), st, note, at));
  }
  if (recording !== undefined) for (const r of rows) if (recording.has(r.name)) r.recording = true;
  return rows.sort((a, b) => nameOrder.compare(a.name, b.name));
}
