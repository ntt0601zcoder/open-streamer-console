/**
 * An exposition as internal/metrics writes it, and as metricstest.Parse
 * accepts it: HELP then TYPE before each family, contiguous families,
 * values in Go's 'g' format, label values with \\, \" and \n escaped.
 */
export const EXPOSITION = [
  '# HELP openstreamer_streams Streams, by state.',
  '# TYPE openstreamer_streams gauge',
  'openstreamer_streams{state="running"} 41',
  'openstreamer_streams{state="starting"} 2',
  '# HELP openstreamer_stream_restarts_total Stream restarts, by reason.',
  '# TYPE openstreamer_stream_restarts_total counter',
  'openstreamer_stream_restarts_total{stream="cam1",reason="failure"} 3',
  'openstreamer_stream_restarts_total{stream="cam\\"7\\\\x\\n",reason="edit"} 1e+06',
  '# HELP openstreamer_event_feed_subscribers Live event feeds open.\\nOne per browser and user.',
  '# TYPE openstreamer_event_feed_subscribers gauge',
  'openstreamer_event_feed_subscribers 2',
  '# HELP process_cpu_seconds_total CPU time used.',
  '# TYPE process_cpu_seconds_total counter',
  'process_cpu_seconds_total 12.5',
  '',
].join('\n');

/**
 * The transcoder families as the server writes them (internal/stream
 * status.go collectChild): _up for any child, _frames_in_total only for a
 * stream with a ladder. Ladder a is up, ladder b is down, and thumb is a
 * thumbnail-only child (up, no frames_in).
 */
export const LADDERS = [
  '# HELP openstreamer_transcoder_up Whether the transcoder child is running.',
  '# TYPE openstreamer_transcoder_up gauge',
  'openstreamer_transcoder_up{stream="a"} 1',
  'openstreamer_transcoder_up{stream="b"} 0',
  'openstreamer_transcoder_up{stream="thumb"} 1',
  '# HELP openstreamer_transcoder_frames_in_total Frames the transcoder read from the source.',
  '# TYPE openstreamer_transcoder_frames_in_total counter',
  'openstreamer_transcoder_frames_in_total{stream="a"} 9000',
  'openstreamer_transcoder_frames_in_total{stream="b"} 120',
  '',
].join('\n');

/** An ingest-bytes family (the counter H3 asks the server for), split over two streams. */
export function ingestExposition(bytes: number): string {
  const half = Math.floor(bytes / 2);
  return [
    '# HELP openstreamer_stream_input_bytes_total Bytes read from the active input.',
    '# TYPE openstreamer_stream_input_bytes_total counter',
    `openstreamer_stream_input_bytes_total{stream="a"} ${half}`,
    `openstreamer_stream_input_bytes_total{stream="b"} ${bytes - half}`,
    '',
  ].join('\n');
}
