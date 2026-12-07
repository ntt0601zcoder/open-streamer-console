import { describe, expect, it } from 'vitest';
import { EXPOSITION } from '../../test/metrics';
import { filterByPrefix, parseMetrics } from './parse';

describe('parseMetrics', () => {
  it('a metricstest exposition fixture: families, labels, values; filter by prefix', () => {
    const fams = parseMetrics(EXPOSITION);
    expect(fams.map((f) => [f.name, f.type])).toEqual([
      ['openstreamer_streams', 'gauge'],
      ['openstreamer_stream_restarts_total', 'counter'],
      ['openstreamer_event_feed_subscribers', 'gauge'],
      ['process_cpu_seconds_total', 'counter'],
    ]);
    expect(fams[0]).toEqual({
      name: 'openstreamer_streams',
      help: 'Streams, by state.',
      type: 'gauge',
      samples: [
        { labels: { state: 'running' }, value: 41 },
        { labels: { state: 'starting' }, value: 2 },
      ],
    });
    expect(fams[1]?.samples[1]).toEqual({ labels: { stream: 'cam"7\\x\n', reason: 'edit' }, value: 1e6 });
    expect(fams[2]?.help).toBe('Live event feeds open.\nOne per browser and user.');
    expect(fams[2]?.samples).toEqual([{ labels: {}, value: 2 }]);
    expect(fams[3]?.samples[0]?.value).toBe(12.5);

    expect(filterByPrefix(fams, 'openstreamer_stream').map((f) => f.name)).toEqual([
      'openstreamer_streams',
      'openstreamer_stream_restarts_total',
    ]);
    expect(filterByPrefix(fams, 'process_')).toHaveLength(1);
    expect(filterByPrefix(fams, '  ')).toHaveLength(4);
    expect(filterByPrefix(fams, 'nope')).toEqual([]);
  });

  it('reads what other exporters write, and skips what it cannot read', () => {
    const fams = parseMetrics(
      [
        '# HELP h A histogram.',
        '# TYPE h histogram',
        'h_bucket{le="0.5"} 1',
        'h_bucket{le="+Inf"} 3',
        'h_sum 2.5',
        'h_count 3',
        'untyped_one 7 1700000000000',
        'g NaN',
        'g2 -Inf',
        'broken{x=} 1',
        'not a sample',
        '# a comment',
      ].join('\r\n'),
    );
    expect(fams.map((f) => [f.name, f.type, f.samples.length])).toEqual([
      ['h', 'histogram', 4],
      ['untyped_one', 'untyped', 1],
      ['g', 'untyped', 1],
      ['g2', 'untyped', 1],
    ]);
    expect(fams[0]?.samples[1]).toEqual({ labels: { le: '+Inf', __name__: 'h_bucket' }, value: 3 });
    expect(fams[1]?.samples[0]?.value).toBe(7);
    expect(fams[2]?.samples[0]?.value).toBeNaN();
    expect(fams[3]?.samples[0]?.value).toBe(Number.NEGATIVE_INFINITY);
    expect(parseMetrics('')).toEqual([]);
  });
});
