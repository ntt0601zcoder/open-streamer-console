import type { Status } from '../../api/contract';
import type { MetricFamily } from '../metrics/parse';
import { hasStats, ingestKbps } from '../streams/stats';

/**
 * What the dashboard's Ingest bitrate and Transcoders cards read from
 * /metrics (R-CN13 as amended 2026-12-14). /metrics is large on a server
 * with many streams, so the dashboard reads it on mount and then every
 * METRICS_POLL_MS, never while its tab is hidden.
 */
export const METRICS_POLL_MS = 30_000;

/** The ingest counter the server is asked to add (hand-over H3); absent on server main d314694. */
export const INGEST_FAMILY = 'openstreamer_stream_input_bytes_total';

/** Written for any child, a transcoder's or a thumbnailer's. */
const UP_FAMILY = 'openstreamer_transcoder_up';
/** Written only for a stream with a ladder (server status.go collectChild). */
const LADDER_FAMILY = 'openstreamer_transcoder_frames_in_total';

const byName = (families: MetricFamily[], name: string) => families.find((f) => f.name === name);

/** The bytes read from every stream's input so far, or null when the server doesn't report them. */
export function ingestBytes(families: MetricFamily[]): number | null {
  const f = byName(families, INGEST_FAMILY);
  if (f === undefined) return null;
  let sum = 0;
  for (const s of f.samples) if (Number.isFinite(s.value)) sum += s.value;
  return sum;
}

/**
 * The ingest rate in bit/s from a v2.0.1 status list: the sum of each
 * running stream's active input rate (contract A). It reads each input's
 * own rate, so it neither drops when an input closes nor spikes when one
 * opens, as a sum of /metrics byte counters does. null when no status
 * carries input_stats (an older server: the card keeps its /metrics path).
 */
export function ingestFromStatuses(list: readonly Status[]): number | null {
  let stats = false;
  let kbps = 0;
  for (const st of list) {
    if (!hasStats(st)) continue;
    stats = true;
    if (st.state === 'running') kbps += ingestKbps(st) ?? 0;
  }
  return stats ? kbps * 1000 : null;
}

/** Bits per second between two reads; null when no time passed or the counter went back (a restart). */
export function bitrate(prev: { at: number; bytes: number }, next: { at: number; bytes: number }): number | null {
  const dt = (next.at - prev.at) / 1000;
  if (dt <= 0 || next.bytes < prev.bytes) return null;
  return ((next.bytes - prev.bytes) * 8) / dt;
}

/**
 * The streams with a ladder (a frames_in sample) and, of those, the ones
 * whose transcoder is up. A thumbnail-only child has an up sample and no
 * frames_in, so it is never counted.
 */
export function ladderCounts(families: MetricFamily[]): { running: number; ladders: number } {
  const ladders = new Set<string>();
  for (const s of byName(families, LADDER_FAMILY)?.samples ?? []) {
    const stream = s.labels.stream;
    if (stream !== undefined) ladders.add(stream);
  }
  const up = new Set<string>();
  for (const s of byName(families, UP_FAMILY)?.samples ?? []) {
    const stream = s.labels.stream;
    if (stream !== undefined && s.value === 1) up.add(stream);
  }
  let running = 0;
  for (const l of ladders) if (up.has(l)) running++;
  return { running, ladders: ladders.size };
}
