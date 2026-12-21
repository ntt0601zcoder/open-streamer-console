import { describe, expect, it } from 'vitest';
import { EXPOSITION, ingestExposition, LADDERS } from '../../test/metrics';
import { V201_EXPOSITION } from '../../test/v201';
import { FAMILY_GROUPS, groupsPresent } from './groups';
import { parseMetrics } from './parse';

const labels = (gs: readonly { label: string }[]) => gs.map((g) => g.label);

describe('FAMILY_GROUPS', () => {
  it('six groups, in order, each with its name prefix', () => {
    expect(FAMILY_GROUPS).toEqual([
      { label: 'Inputs', prefix: 'openstreamer_stream_input_' },
      { label: 'Tracks', prefix: 'openstreamer_track_' },
      { label: 'Transcoders', prefix: 'openstreamer_transcoder_' },
      { label: 'Sessions', prefix: 'openstreamer_sessions_' },
      { label: 'Play refusals', prefix: 'openstreamer_play_refused_' },
      { label: 'Policies', prefix: 'openstreamer_policy_' },
    ]);
  });

  it('a v2.0.1 exposition has all six', () => {
    expect(labels(groupsPresent(parseMetrics(V201_EXPOSITION)))).toEqual([
      'Inputs',
      'Tracks',
      'Transcoders',
      'Sessions',
      'Play refusals',
      'Policies',
    ]);
  });

  it('a v2.0.0 exposition has the inputs and the transcoders only', () => {
    const v200 = EXPOSITION + LADDERS + ingestExposition(1000);
    expect(labels(groupsPresent(parseMetrics(v200)))).toEqual(['Inputs', 'Transcoders']);
  });

  it('an exposition with none of the families has no group', () => {
    expect(groupsPresent(parseMetrics(EXPOSITION))).toEqual([]);
  });
});
