import { describe, expect, it } from 'vitest';
import { configStatus, status, webhooks } from '../../test/streams';
import { parseMetrics } from '../metrics/parse';
import { attention, CERT_WARN_DAYS, geoipRefusals, pushFailing } from './attention';

const NOW = new Date('2026-12-07T12:00:00Z');
const DAY = 86_400_000;
const quiet = { config: configStatus(), webhooks: webhooks(), now: NOW };

describe('attention', () => {
  it('nothing when all is well', () => {
    expect(attention({ ...quiet, statuses: [status('cam1'), status('cam2', { state: 'stopped' })] })).toEqual([]);
  });

  it('no_input and backoff with last_error', () => {
    const items = attention({
      ...quiet,
      statuses: [
        status('cam7', {
          state: 'no_input',
          last_error: 'input 1: timeout',
          last_error_at: '2026-12-07T11:58:00Z',
        }),
        status('cams-c2', { state: 'backoff', last_error: 'transcoder: exit 1' }),
        status('cam8', { state: 'no_input' }),
        status('ok', { state: 'starting', last_error: 'old' }),
      ],
    });
    expect(items).toEqual([
      {
        kind: 'stream',
        state: 'no_input',
        text: 'cam7: input 1: timeout',
        href: '/streams/cam7',
        since: '2026-12-07T11:58:00Z',
      },
      { kind: 'stream', state: 'no_input', text: 'cam8', href: '/streams/cam8', since: '2026-12-07T08:00:00Z' },
      {
        kind: 'stream',
        state: 'backoff',
        text: 'cams-c2: transcoder: exit 1',
        href: '/streams/cams-c2',
        since: '2026-12-07T08:00:00Z',
      },
    ]);
  });

  it('an error older than the generation is left out, and the age counts from the generation', () => {
    const items = attention({
      ...quiet,
      statuses: [
        status('cam7', {
          state: 'no_input',
          since: '2026-12-07T11:59:00Z',
          last_error: 'input 1: timeout',
          last_error_at: '2026-12-06T14:00:00Z',
        }),
        status('cam8', {
          state: 'backoff',
          since: null,
          last_error: 'transcoder: exit 1',
          last_error_at: '2026-12-06T14:00:00Z',
        }),
      ],
    });
    expect(items).toEqual([
      { kind: 'stream', state: 'no_input', text: 'cam7', href: '/streams/cam7', since: '2026-12-07T11:59:00Z' },
      // Between generations there is nothing newer to compare with: the error stands.
      {
        kind: 'stream',
        state: 'backoff',
        text: 'cam8: transcoder: exit 1',
        href: '/streams/cam8',
        since: '2026-12-06T14:00:00Z',
      },
    ]);
  });

  it('a stream name is encoded in its link, and a last error is redacted', () => {
    const [item] = attention({
      ...quiet,
      statuses: [status('a-b', { state: 'no_input', last_error: 'dial rtmp://u:secret@h/app: refused', since: null })],
    });
    expect(item?.text).toBe('a-b: dial rtmp://xxxxx@h/app: refused');
    expect(item?.text).not.toContain('secret');
    expect(item).not.toHaveProperty('since');
  });

  it('a push with failures', () => {
    const items = attention({
      ...quiet,
      statuses: [
        status('cam1', {
          pushes: [
            {
              id: 'a1b2c3d4',
              target: 'rtmp://yt/live/xxxxx',
              state: 'backoff',
              connects: 1,
              failures: 3,
              last_error: 'refused',
            },
            { id: 'b', target: 'rtmp://ok/live', state: 'publishing', connects: 2, failures: 1 },
            { id: 'c', target: 'rtmp://never/live', state: 'connecting', connects: 0, failures: 0 },
          ],
        }),
      ],
    });
    expect(items).toEqual([
      {
        kind: 'push',
        text: 'cam1: the push to rtmp://yt/live/xxxxx is failing (3 failures): refused',
        href: '/streams/cam1',
      },
    ]);
  });

  it('a push needs attention in backoff, or connecting after a failure', () => {
    const p = (state: string, connects: number, failures: number) => ({
      id: 'a',
      target: 'rtmp://x/y',
      state,
      connects,
      failures,
    });
    expect(pushFailing(p('backoff', 3, 4))).toBe(true);
    // A republish held back after repeated codec changes: not sending.
    expect(pushFailing(p('backoff', 0, 0))).toBe(true);
    expect(pushFailing(p('connecting', 0, 2))).toBe(true);
    // The first attempt, not yet failed.
    expect(pushFailing(p('connecting', 0, 0))).toBe(false);
    // Retrying after it connected before: still failing.
    expect(pushFailing(p('connecting', 3, 2))).toBe(true);
    // A republish after a codec change, with no failure.
    expect(pushFailing(p('connecting', 3, 0))).toBe(false);
    expect(pushFailing(p('publishing', 3, 9))).toBe(false);
    // Between generations: the stream's own line says so.
    expect(pushFailing(p('waiting', 0, 5))).toBe(false);
    // Switched off by an editor (server v2.0.1): nothing is wrong.
    expect(pushFailing(p('disabled', 0, 0))).toBe(false);
    expect(pushFailing(p('stopped', 1, 5))).toBe(false);
    expect(pushFailing(p('idle', 0, 0))).toBe(false);
  });

  it('a push that connected before and is retrying stays listed while connecting', () => {
    const push = (state: string) =>
      attention({
        ...quiet,
        statuses: [
          status('cam1', {
            pushes: [{ id: 'a', target: 'rtmp://dark/x', state, connects: 4, failures: 3, last_error: 'timeout' }],
          }),
        ],
      }).map((i) => i.text);
    const line = 'cam1: the push to rtmp://dark/x is failing (3 failures): timeout';
    // The pusher cycles backoff → connecting while the target is dark: the line holds through both.
    expect(push('backoff')).toEqual([line]);
    expect(push('connecting')).toEqual([line]);
    expect(push('publishing')).toEqual([]);
  });

  it('a republish, waiting or stopped push is not listed; a backoff with no failure is a held-back republish', () => {
    const items = attention({
      ...quiet,
      statuses: [
        status('cam1', {
          pushes: [
            { id: 'a', target: 'rtmp://republish/x', state: 'connecting', connects: 2, failures: 0 },
            { id: 'b', target: 'rtmp://wait/x', state: 'waiting', connects: 0, failures: 3 },
            { id: 'c', target: 'rtmp://stop/x', state: 'stopped', connects: 1, failures: 3 },
            // Held back after 3 codec changes in 60 s: backoff with no failure counted.
            { id: 'd', target: 'rtmp://codec/x', state: 'backoff', connects: 5, failures: 0 },
          ],
        }),
      ],
    });
    expect(items.map((i) => i.text)).toEqual([
      'cam1: the push to rtmp://codec/x is waiting after repeated codec changes',
    ]);
  });

  it('a push with one failure and no last error', () => {
    const [item] = attention({
      ...quiet,
      statuses: [
        status('cam1', { pushes: [{ id: 'a', target: 'rtmp://x/y', state: 'connecting', connects: 0, failures: 1 }] }),
      ],
    });
    expect(item?.text).toBe('cam1: the push to rtmp://x/y is failing (1 failure)');
  });

  it('stale, load_errors, restart_required', () => {
    const items = attention({
      ...quiet,
      statuses: [],
      config: configStatus({
        stale: true,
        load_errors: ['streams.cam9: no input can be opened', 'webhooks.ops: bad url'],
        restart_required: ['server.http.addr', 'server.tls'],
      }),
    });
    expect(items).toEqual([
      { kind: 'load', text: 'Not loaded: streams.cam9: no input can be opened', href: '/config' },
      { kind: 'load', text: 'Not loaded: webhooks.ops: bad url', href: '/config' },
      {
        kind: 'stale',
        text: 'The config file changed on disk: reload it before the next edit.',
        href: '/config',
      },
      {
        kind: 'restart',
        text: 'Restart the server to apply: server.http.addr, server.tls',
        href: '/config',
      },
    ]);
  });

  it('a failed reload is a load item with its time', () => {
    const [item] = attention({
      ...quiet,
      statuses: [],
      config: configStatus({ last_reload_error: 'line 3: bad', last_reload_at: '2026-12-07T11:00:00Z' }),
    });
    expect(item).toEqual({
      kind: 'load',
      text: 'The last reload failed: line 3: bad',
      href: '/config',
      since: '2026-12-07T11:00:00Z',
    });
  });

  it('a long restart list names the first five and counts the rest', () => {
    const [item] = attention({
      ...quiet,
      statuses: [],
      config: configStatus({ restart_required: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }),
    });
    expect(item?.text).toBe('Restart the server to apply: a, b, c, d, e and 2 more');
  });

  const cert = (days: number, extra: object = {}) =>
    configStatus({
      certificate: {
        loaded_at: '2026-12-01T00:00:00Z',
        names: ['edge.example'],
        not_after: new Date(NOW.getTime() + days * DAY).toISOString(),
        ...extra,
      },
    });

  it('a certificate within 14 days, not at 15', () => {
    expect(CERT_WARN_DAYS).toBe(14);
    expect(attention({ ...quiet, statuses: [], config: cert(15) })).toEqual([]);
    const at14 = attention({ ...quiet, statuses: [], config: cert(14) });
    expect(at14).toHaveLength(1);
    expect(at14[0]).toMatchObject({ kind: 'cert' });
    expect(at14[0]?.text).toMatch(/^The TLS certificate expires \d{4}-\d{2}-\d{2}$/);
    expect(attention({ ...quiet, statuses: [], config: cert(2) })).toHaveLength(1);
  });

  it('an expired certificate, and a certificate that failed to reload', () => {
    const [expired] = attention({ ...quiet, statuses: [], config: cert(-1) });
    expect(expired?.text).toMatch(/^The TLS certificate expired \d{4}-\d{2}-\d{2}$/);
    const [failed] = attention({ ...quiet, statuses: [], config: cert(90, { last_error: 'open: no such file' }) });
    expect(failed).toEqual({ kind: 'cert', text: 'The TLS certificate failed to reload: open: no such file' });
  });

  it('a failing webhook target', () => {
    const target = {
      kind: 'http' as const,
      target: 'https://hooks.example',
      delivered: 4,
      dropped: 0,
      queued: 2,
      disabled: false,
    };
    const items = attention({
      ...quiet,
      statuses: [],
      webhooks: webhooks({
        targets: [
          {
            ...target,
            name: 'ops',
            failures: 3,
            last_error: 'status 503',
            last_error_at: '2026-12-07T11:59:00Z',
            last_delivered_at: '2026-12-07T11:00:00Z',
          },
          // Recovered: delivered after its last failure.
          {
            ...target,
            name: 'old',
            failures: 1,
            last_error: 'timeout',
            last_error_at: '2026-12-07T10:00:00Z',
            last_delivered_at: '2026-12-07T11:00:00Z',
          },
          // Disabled: nothing is sent to it.
          { ...target, name: 'off', disabled: true, failures: 1, last_error_at: '2026-12-07T11:59:00Z' },
          // Never delivered, failing.
          { ...target, name: 'new', failures: 1, last_error_at: '2026-12-07T11:30:00Z' },
        ],
      }),
    });
    expect(items).toEqual([
      { kind: 'webhook', text: 'Webhook ops is failing: status 503', href: '/webhooks', since: '2026-12-07T11:59:00Z' },
      { kind: 'webhook', text: 'Webhook new is failing', href: '/webhooks', since: '2026-12-07T11:30:00Z' },
    ]);
  });

  it('most severe first', () => {
    const items = attention({
      statuses: [
        status('a', {
          state: 'backoff',
          pushes: [{ id: 'p', target: 'rtmp://t/x', state: 'backoff', connects: 0, failures: 2 }],
        }),
        status('b', { state: 'no_input' }),
      ],
      config: configStatus({
        stale: true,
        load_errors: ['x'],
        restart_required: ['k'],
        certificate: { loaded_at: '2026-12-01T00:00:00Z', names: [], not_after: '2026-12-10T00:00:00Z' },
      }),
      webhooks: webhooks({
        targets: [
          {
            name: 'w',
            kind: 'file',
            target: 'hooks.jsonl',
            delivered: 0,
            dropped: 0,
            queued: 0,
            failures: 1,
            disabled: false,
            last_error_at: '2026-12-07T11:00:00Z',
          },
        ],
      }),
      now: NOW,
    });
    expect(items.map((i) => (i.kind === 'stream' ? `stream:${i.state}` : i.kind))).toEqual([
      'stream:no_input',
      'stream:backoff',
      'load',
      'push',
      'stale',
      'cert',
      'webhook',
      'restart',
    ]);
    const [expired] = attention({
      ...quiet,
      statuses: [status('b', { state: 'backoff' })],
      config: cert(-2),
    });
    expect(expired?.kind).toBe('cert');
  });

  describe('the GeoIP policy line', () => {
    /** geoipRefusals of an exposition of openstreamer_policy_refused_total with one sample per [policy, reason, count]. */
    const refused = (...rows: [string, string, number][]) =>
      geoipRefusals(
        parseMetrics(
          [
            '# HELP openstreamer_policy_refused_total Play requests a policy refused, by reason.',
            '# TYPE openstreamer_policy_refused_total counter',
            ...rows.map(([p, r, n]) => `openstreamer_policy_refused_total{policy="${p}",reason="${r}"} ${n}`),
            '',
          ].join('\n'),
        ),
      );
    const line = {
      kind: 'policy',
      text: 'Playback policy geo-vn refused 2 plays since the last read: no GeoIP database is in force (sessions.geoip_db).',
      href: '/policies/geo-vn',
    };
    const quietStreams = { ...quiet, statuses: [status('cam1')] };

    it('a policy refusing for want of GeoIP needs attention', () => {
      const items = attention({
        ...quietStreams,
        metrics: {
          before: refused(['geo-vn', 'geoip_unavailable', 3]),
          now: refused(['geo-vn', 'geoip_unavailable', 5]),
        },
      });
      expect(items).toEqual([line]);
    });

    it('it is ordered with the load tier', () => {
      const items = attention({
        ...quiet,
        statuses: [
          status('a', {
            state: 'backoff',
            pushes: [{ id: 'p', target: 'rtmp://t/x', state: 'backoff', connects: 0, failures: 2 }],
          }),
        ],
        config: configStatus({ stale: true, load_errors: ['x'] }),
        metrics: {
          before: refused(['geo-vn', 'geoip_unavailable', 3]),
          now: refused(['geo-vn', 'geoip_unavailable', 5]),
        },
      });
      expect(items.map((i) => i.kind)).toEqual(['stream', 'load', 'policy', 'push', 'stale']);
    });

    it('the GeoIP line clears when the count stops growing', () => {
      const items = attention({
        ...quietStreams,
        metrics: {
          before: refused(['geo-vn', 'geoip_unavailable', 5]),
          now: refused(['geo-vn', 'geoip_unavailable', 5]),
        },
      });
      expect(items).toEqual([]);
    });

    it('a first read alone raises nothing', () => {
      const items = attention({
        ...quietStreams,
        metrics: { before: null, now: refused(['geo-vn', 'geoip_unavailable', 3]) },
      });
      expect(items).toEqual([]);
    });

    it('a growth of another reason adds nothing', () => {
      const items = attention({
        ...quietStreams,
        metrics: {
          before: refused(['geo-vn', 'geoip_unavailable', 3], ['geo-vn', 'ip_denied', 1]),
          now: refused(['geo-vn', 'geoip_unavailable', 3], ['geo-vn', 'ip_denied', 9]),
        },
      });
      expect(items).toEqual([]);
    });

    it('a code only in now (created since) counts from 0, and one play is singular', () => {
      const items = attention({
        ...quietStreams,
        metrics: {
          before: refused(['geo-vn', 'geoip_unavailable', 2]),
          now: refused(['geo-vn', 'geoip_unavailable', 2], ['geo-th', 'geoip_unavailable', 1]),
        },
      });
      expect(items).toEqual([
        {
          kind: 'policy',
          text: 'Playback policy geo-th refused 1 play since the last read: no GeoIP database is in force (sessions.geoip_db).',
          href: '/policies/geo-th',
        },
      ]);
    });

    it('a counter that went back (a server restart) raises nothing', () => {
      const items = attention({
        ...quietStreams,
        metrics: {
          before: refused(['geo-vn', 'geoip_unavailable', 9]),
          now: refused(['geo-vn', 'geoip_unavailable', 2]),
        },
      });
      expect(items).toEqual([]);
    });

    it("a policy label that holds a URL's credentials is redacted in the line", () => {
      const code = 'rtmp://u:secret@h/x';
      const items = attention({
        ...quietStreams,
        metrics: {
          before: refused([code, 'geoip_unavailable', 1]),
          now: refused([code, 'geoip_unavailable', 2]),
        },
      });
      expect(items).toHaveLength(1);
      expect(items[0]?.text).toMatch(/^Playback policy .* refused 1 play since the last read/);
      expect(items[0]?.text).not.toContain('secret');
    });

    it('metrics: null, or no metrics at all, adds nothing', () => {
      expect(attention({ ...quietStreams, metrics: null })).toEqual([]);
      expect(attention(quietStreams)).toEqual([]);
    });

    it("a policy's link escapes its code", () => {
      const [item] = attention({
        ...quietStreams,
        metrics: { before: new Map(), now: refused(['a b', 'geoip_unavailable', 1]) },
      });
      expect(item?.href).toBe('/policies/a%20b');
    });
  });
});
