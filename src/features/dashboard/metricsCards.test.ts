import { describe, expect, it } from 'vitest';
import { EXPOSITION, ingestExposition, LADDERS } from '../../test/metrics';
import { status } from '../../test/streams';
import { inputStat, statsStatus } from '../../test/v201';
import { parseMetrics } from '../metrics/parse';
import { bitrate, INGEST_FAMILY, ingestBytes, ingestFromStatuses, ladderCounts, METRICS_POLL_MS } from './metricsCards';

describe('metricsCards', () => {
  it('reads /metrics every 30 s, and the ingest family by its name', () => {
    expect(METRICS_POLL_MS).toBe(30_000);
    expect(INGEST_FAMILY).toBe('openstreamer_stream_input_bytes_total');
  });

  it('sums the family', () => {
    expect(ingestBytes(parseMetrics(ingestExposition(3_750_001)))).toBe(3_750_001);
  });

  it('absent family is null', () => {
    expect(ingestBytes(parseMetrics(EXPOSITION))).toBeNull();
  });

  it('bitrate: 1,250,000 bytes in 10 s is 1,000,000 bit/s', () => {
    expect(bitrate({ at: 0, bytes: 0 }, { at: 10_000, bytes: 1_250_000 })).toBe(1_000_000);
  });

  it('a counter reset or zero time gives null', () => {
    expect(bitrate({ at: 0, bytes: 500 }, { at: 10_000, bytes: 100 })).toBeNull();
    expect(bitrate({ at: 5_000, bytes: 0 }, { at: 5_000, bytes: 100 })).toBeNull();
    expect(bitrate({ at: 6_000, bytes: 0 }, { at: 5_000, bytes: 100 })).toBeNull();
  });

  it('ladderCounts counts streams with a ladder, and of those the ones up', () => {
    expect(ladderCounts(parseMetrics(LADDERS))).toEqual({ running: 1, ladders: 2 });
  });

  it('no frames_in family: 0 of 0', () => {
    expect(ladderCounts(parseMetrics(EXPOSITION))).toEqual({ running: 0, ladders: 0 });
  });

  it("ingestFromStatuses sums the running streams' active inputs", () => {
    const list = [
      statsStatus('a'),
      statsStatus('b', { input_stats: [inputStat(0, { state: 'active', bitrate_kbps: 2000 })] }),
      statsStatus('c', { state: 'stopped', input_stats: [inputStat(0, { state: 'active', bitrate_kbps: 3000 })] }),
    ];
    expect(ingestFromStatuses(list)).toBe(6_500_000);
  });

  it('ingestFromStatuses: a running stream with no active input adds nothing', () => {
    expect(ingestFromStatuses([statsStatus('a'), statsStatus('b', { active_input: -1 })])).toBe(4_500_000);
  });

  it("ingestFromStatuses: an older server's list, or an empty one, is null", () => {
    expect(ingestFromStatuses([status('a'), status('b')])).toBeNull();
    expect(ingestFromStatuses([])).toBeNull();
  });
});
