import { describe, expect, it } from 'vitest';
import { ApiError } from './client';
import { type ActivateResult, type PolicyStatus, REFUSAL_REASONS, type RefusalReason, routeMissing } from './contract';

const zero = Object.fromEntries(REFUSAL_REASONS.map((r) => [r, 0])) as Record<RefusalReason, number>;

describe('contract', () => {
  it('routeMissing tells an unknown route from no such policy', () => {
    expect(routeMissing(new ApiError(404, 'http_404', ''))).toBe(true);
    expect(routeMissing(new ApiError(404, 'not_found', 'no such policy'))).toBe(false);
    expect(routeMissing(new ApiError(500, 'http_500', ''))).toBe(false);
    expect(routeMissing(new Error('x'))).toBe(false);
    expect(routeMissing(null)).toBe(false);
  });

  it("the server plan's example bodies fit the types", () => {
    const switching = { stream: 'cam1', input: 1, state: 'switching', pinned_input: 1 } satisfies ActivateResult;
    const active = { stream: 'cam1', input: 0, state: 'active', pinned_input: -1 } satisfies ActivateResult;
    const status = {
      code: 'geo-vn',
      streams: ['cam1'],
      templates: ['cams'],
      refused: {
        ip_denied: 0,
        ip_not_allowed: 0,
        country_denied: 0,
        country_not_allowed: 0,
        user_agent_denied: 0,
        user_agent_not_allowed: 0,
        domain_not_allowed: 0,
        geoip_unavailable: 0,
        missing: 0,
        invalid: 0,
        expired: 0,
      },
    } satisfies PolicyStatus;
    expect(switching.state).toBe('switching');
    expect(active.pinned_input).toBe(-1);
    expect(status.refused).toEqual(zero);
  });

  it("REFUSAL_REASONS lists contract G's eleven reasons in its order", () => {
    expect(REFUSAL_REASONS).toEqual([
      'ip_denied',
      'ip_not_allowed',
      'country_denied',
      'country_not_allowed',
      'user_agent_denied',
      'user_agent_not_allowed',
      'domain_not_allowed',
      'geoip_unavailable',
      'missing',
      'invalid',
      'expired',
    ]);
  });
});
