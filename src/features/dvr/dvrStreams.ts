import type { Status, StreamList } from '../../api/queries';
import { type MetricFamily, parseMetrics } from '../metrics/parse';
import { nameOrder } from '../streams/rows';

/** One series per open recording, labelled stream (server internal/dvr/collect.go). */
export const DVR_FAMILY = 'openstreamer_dvr_bytes';
/** 1 while an open recording gets media, 0 while it does not; labelled stream. */
export const DVR_RECORDING_FAMILY = 'openstreamer_dvr_recording';

/** A stream that records, for the DVR list. */
export interface DvrRow {
  name: string;
  kind: 'configured' | 'runtime';
  /** own: its raw record sets dvr.retention_hours above 0; inherited: from its template, seen as an open recording. */
  dvr: 'own' | 'inherited';
  /** The template an inherited DVR comes from. */
  template?: string;
  /** Whether the open recording gets media; null when /metrics does not say. */
  recording: boolean | null;
  state: Status['state'] | 'disabled';
}

/** The value of family's series for each stream label. */
function byStream(families: MetricFamily[] | null, family: string): Map<string, number> {
  const out = new Map<string, number>();
  const f = families?.find((x) => x.name === family);
  for (const s of f?.samples ?? []) {
    const stream = s.labels.stream;
    if (stream !== undefined) out.set(stream, s.value);
  }
  return out;
}

/** The streams whose open recording gets media now (DVR_RECORDING_FAMILY at 1): the Streams page's REC chip. */
export function recordingNow(families: MetricFamily[] | null): Set<string> {
  const out = new Set<string>();
  for (const [name, v] of byStream(families, DVR_RECORDING_FAMILY)) if (v === 1) out.add(name);
  return out;
}

/**
 * recordingNow of a whole /metrics text, parsing only DVR_RECORDING_FAMILY's
 * sample lines: the Streams page reads /metrics each minute for REC alone,
 * so the rest of the exposition is skipped, not parsed.
 */
export function recordingFromText(text: string): Set<string> {
  const mine: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith(DVR_RECORDING_FAMILY)) continue;
    const next = line.charAt(DVR_RECORDING_FAMILY.length);
    if (next === '{' || next === ' ' || next === '\t') mine.push(line);
  }
  return mine.length === 0 ? new Set() : recordingNow(parseMetrics(mine.join('\n')));
}

/**
 * The streams that record, in natural name order. /streams holds raw
 * records (no template merge) and /status has no DVR field, so a
 * template's DVR shows only through /metrics' open recordings:
 *
 * - a configured stream whose raw dvr.retention_hours is above 0 is own;
 * - a stream with an open recording (a DVR_FAMILY series) and no own DVR
 *   is inherited, its template from its raw record or, for a runtime
 *   stream, from its status;
 * - every other stream is left out: a raw dvr of 0 (it turns the
 *   template's off, so a series for it is stale), a stream with no
 *   template to inherit from, and a stream naming a template that has no
 *   open recording (that template may not record).
 *
 * With families null (/metrics unread or failed) only own rows are listed.
 */
export function dvrRows(list: StreamList, statuses: Status[], families: MetricFamily[] | null): DvrRow[] {
  const bytes = byStream(families, DVR_FAMILY);
  const rec = byStream(families, DVR_RECORDING_FAMILY);
  const statusOf = new Map(statuses.map((s) => [s.name, s]));
  const recording = (name: string) => {
    const v = rec.get(name);
    return v === undefined ? null : v === 1;
  };
  const rows: DvrRow[] = [];
  const seen = new Set<string>();

  for (const s of list.streams) {
    const name = s.name ?? '';
    if (name === '' || seen.has(name)) continue;
    seen.add(name);
    const state = s.disabled === true ? 'disabled' : (statusOf.get(name)?.state ?? 'stopped');
    if ((s.dvr?.retention_hours ?? 0) > 0) {
      rows.push({ name, kind: 'configured', dvr: 'own', recording: recording(name), state });
      continue;
    }
    if (s.dvr !== undefined || s.template === undefined || !bytes.has(name)) continue;
    rows.push({ name, kind: 'configured', dvr: 'inherited', template: s.template, recording: recording(name), state });
  }

  // Runtime streams: from /streams' runtime list and from /status (an auto-publish between the two reads).
  const runtime = new Set(list.runtime.map((r) => r.name));
  for (const st of statuses) if (st.runtime === true) runtime.add(st.name);
  for (const name of runtime) {
    if (seen.has(name) || !bytes.has(name)) continue;
    seen.add(name);
    const st = statusOf.get(name);
    const template = st?.template ?? list.runtime.find((r) => r.name === name)?.template;
    if (template === undefined) continue;
    rows.push({
      name,
      kind: 'runtime',
      dvr: 'inherited',
      template,
      recording: recording(name),
      state: st?.state ?? 'stopped',
    });
  }

  return rows.sort((a, b) => nameOrder.compare(a.name, b.name));
}
