import { describe, expect, it } from 'vitest';
import { REFUSAL_REASONS, type RefusalReason } from '../../api/contract';
import { policyStatus } from '../../test/v201';
import { grownReasons, REFUSAL_SETTLE_MS, refusalText } from './refusal';

const st = (o: Partial<Record<RefusalReason, number>> = {}) =>
  policyStatus('geo-vn', { refused: { ...policyStatus('geo-vn').refused, ...o } });

describe('grownReasons', () => {
  it('orders by growth, and leaves out the reasons that did not grow', () => {
    const before = st({ ip_denied: 100, country_denied: 2, missing: 5 });
    const after = st({ ip_denied: 101, country_denied: 5, missing: 5, expired: 2 });
    expect(grownReasons(before, after)).toEqual(['country_denied', 'expired', 'ip_denied']);
  });

  it("equal growth keeps the contract's order", () => {
    const after = st(Object.fromEntries([...REFUSAL_REASONS].reverse().map((r) => [r, 1])));
    expect(grownReasons(st(), after)).toEqual([...REFUSAL_REASONS]);
  });

  it('without a before every non-zero reason counts', () => {
    expect(grownReasons(undefined, st({ missing: 1, ip_denied: 3 }))).toEqual(['ip_denied', 'missing']);
    expect(grownReasons(undefined, st())).toEqual([]);
  });

  it('counts that fell (the server restarted) did not grow', () => {
    expect(grownReasons(st({ missing: 9 }), st({ missing: 1 }))).toEqual([]);
  });
});

describe('refusalText', () => {
  it('without a policy: what the player says today', () => {
    expect(refusalText(undefined, [], false)).toBe('The media server refused this stream (HTTP 403).');
    expect(refusalText('', ['missing'], true)).toBe('The media server refused this stream (HTTP 403).');
  });

  it('with a policy whose counts are not read again: the policy alone', () => {
    expect(refusalText('geo-vn', null, true)).toBe(
      'The media server refused this stream: its playback policy geo-vn does not allow this browser.',
    );
  });

  it('read again with no reason that grew: the policy counted none, so something else refused it', () => {
    expect(refusalText('geo-vn', [], true)).toBe(
      'The media server refused this stream (HTTP 403). Its playback policy geo-vn counted no refusal: the viewer may have been kicked, or the token refused.',
    );
  });

  it('with reasons: each in words', () => {
    expect(refusalText('geo-vn', ['domain_not_allowed'], true)).toBe(
      'The media server refused this stream: its playback policy geo-vn refused it (page domain not allowed).',
    );
    expect(refusalText('geo-vn', ['ip_denied', 'geoip_unavailable'], false)).toBe(
      'The media server refused this stream: its playback policy geo-vn refused it (address denied, no GeoIP database).',
    );
  });

  it('a missing token, for a user who cannot mint: who can', () => {
    const base = 'The media server refused this stream: its playback policy tok refused it (no token).';
    expect(refusalText('tok', ['missing'], true)).toBe(
      `${base} A token from an editor or a token user would let it play.`,
    );
    expect(refusalText('tok', ['missing'], false)).toBe(base);
  });

  it('the status is read again 1.5 s after the refusal', () => {
    expect(REFUSAL_SETTLE_MS).toBe(1_500);
  });
});
