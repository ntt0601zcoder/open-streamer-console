import type { MetricFamily } from './parse';

/**
 * The Metrics page's family groups: a name prefix each, so one press
 * filters the page to a subsystem's families (contract G names the input,
 * track and policy families; v2.0.0 already has the transcoder, session and
 * play-refused ones).
 */
export const FAMILY_GROUPS: readonly { label: string; prefix: string }[] = [
  { label: 'Inputs', prefix: 'openstreamer_stream_input_' },
  { label: 'Tracks', prefix: 'openstreamer_track_' },
  { label: 'Transcoders', prefix: 'openstreamer_transcoder_' },
  { label: 'Sessions', prefix: 'openstreamer_sessions_' },
  { label: 'Play refusals', prefix: 'openstreamer_play_refused_' },
  { label: 'Policies', prefix: 'openstreamer_policy_' },
];

/** The groups with at least one family in families, in FAMILY_GROUPS's order. */
export function groupsPresent(families: readonly MetricFamily[]): typeof FAMILY_GROUPS {
  return FAMILY_GROUPS.filter((g) => families.some((f) => f.name.startsWith(g.prefix)));
}
