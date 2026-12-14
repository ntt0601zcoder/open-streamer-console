import type { Status, StreamList } from '../../api/queries';
import { redactText, redactUrl } from '../../lib/redact';
import { type OutputName, servedOutputs } from '../play/urls';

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
  state: Status['state'] | 'disabled';
  /** The input in use, redacted; absent when none is. */
  activeInput?: string;
  served: string[];
  /** The outputs that are on, from the status; [] with no status. */
  outputs: OutputName[];
  /** Live play sessions over every output. */
  viewers: number;
  /** Redacted. */
  lastError?: string;
}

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

/** The live play sessions of a status, over every output. */
export function viewersOf(st: Status): number {
  let n = 0;
  for (const v of Object.values(st.sessions)) n += v;
  return n;
}

function fromStatus(row: StreamRow, st: Status | undefined): StreamRow {
  if (st === undefined) return row;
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
  };
  if (template !== undefined && template !== '') row.template = template;
  return row;
}

/**
 * The rows of list joined with statuses, by name in natural order. A stream with no status
 * yet is stopped. A runtime stream that /status reports before /streams
 * does (an auto-publish between the two reads) is shown; a configured
 * name that /streams no longer lists (deleted between them) is not.
 */
export function buildRows(list: StreamList, statuses: Status[]): StreamRow[] {
  const byName = new Map<string, Status>();
  for (const st of statuses) byName.set(st.name, st);
  const rows: StreamRow[] = [];
  const seen = new Set<string>();
  for (const s of list.streams) {
    const name = s.name ?? '';
    if (name === '' || seen.has(name)) continue;
    seen.add(name);
    rows.push(fromStatus(base(name, 'configured', s.disabled === true, s.template), byName.get(name)));
  }
  for (const r of list.runtime) {
    if (seen.has(r.name)) continue;
    seen.add(r.name);
    rows.push(fromStatus(base(r.name, 'runtime', false, r.template), byName.get(r.name)));
  }
  for (const st of statuses) {
    if (seen.has(st.name) || st.runtime !== true) continue;
    seen.add(st.name);
    rows.push(fromStatus(base(st.name, 'runtime', false, st.template), st));
  }
  return rows.sort((a, b) => nameOrder.compare(a.name, b.name));
}
