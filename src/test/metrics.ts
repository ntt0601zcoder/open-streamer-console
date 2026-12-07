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
