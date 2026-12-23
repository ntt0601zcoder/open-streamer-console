import { describe, expect, it } from 'vitest';
import { type Policy, REFUSAL_REASONS } from '../../api/contract';
import { MASK } from '../../lib/redact';
import { policy } from '../../test/v201';
import { LIST_LABEL, NO_POLICIES, REASON_TEXT, reasonWords, rulesSummary, tokenText } from './rules';

describe('tokenText', () => {
  it('says whether a token is required, and whose secret signs it', () => {
    expect(tokenText(policy('p', { require_token: true, token_secret: MASK }))).toBe('Required, own secret');
    expect(tokenText(policy('p', { require_token: true }))).toBe('Required, server secret');
    expect(tokenText(policy('p', { token_secret: MASK }))).toBe('Not required, own secret kept');
    expect(tokenText(policy('p', { require_token: false, token_secret: '' }))).toBe('Not required');
    expect(tokenText(policy('p'))).toBe('Not required');
  });
});

describe('rulesSummary', () => {
  it.each([
    [{ deny_ips: ['10.0.0.0/8', '::1'] }, 'Deny 2 address rules'],
    [{ allow_ips: ['10.0.0.1'] }, 'Allow 1 address rule'],
    [{ deny_countries: ['cn'] }, 'Deny CN'],
    [{ allow_countries: ['vn', 'th', 'la'] }, 'Allow VN, TH, LA'],
    [{ deny_user_agents: ['curl', 'vlc', 'wget'] }, 'Deny 3 players'],
    [{ allow_user_agents: ['Mozilla'] }, 'Allow 1 player'],
    [{ allowed_domains: ['a.example', 'b.example'] }, '2 page domains'],
    [{ allowed_domains: ['a.example'] }, '1 page domain'],
  ])('%j is %s', (o, text) => {
    expect(rulesSummary(policy('p', o))).toBe(text);
  });

  it('names three countries, then counts the rest', () => {
    expect(rulesSummary(policy('p', { allow_countries: ['vn', 'th', 'la', 'kh', 'mm'] }))).toBe(
      'Allow VN, TH, LA and 2 more',
    );
  });

  it("joins all seven in LIST_LABEL's order", () => {
    const all = policy('p', {
      allowed_domains: ['a.example'],
      allow_user_agents: ['Mozilla'],
      deny_user_agents: ['curl'],
      allow_countries: ['vn'],
      deny_countries: ['cn'],
      allow_ips: ['10.0.0.1'],
      deny_ips: ['::1'],
    });
    expect(rulesSummary(all)).toBe(
      'Deny 1 address rule · Allow 1 address rule · Deny CN · Allow VN · Deny 1 player · Allow 1 player · 1 page domain',
    );
  });

  it('a setting that this console does not know is counted: it may be a rule', () => {
    const newer = (o: object) => ({ code: 'p', ...o }) as unknown as Policy;
    expect(rulesSummary(newer({ zz: 1 }))).toBe('1 unknown setting');
    expect(rulesSummary(newer({ deny_ips: ['10.0.0.1'], zz: 1, yy: 2 }))).toBe(
      'Deny 1 address rule · 2 unknown settings',
    );
  });

  it('No rules with no list, or empty ones', () => {
    expect(rulesSummary(policy('p'))).toBe('No rules');
    expect(rulesSummary(policy('p', { deny_ips: [] }))).toBe('No rules');
  });
});

describe('reasonWords', () => {
  it('is a reason inside a sentence, and an unknown one as the server names it', () => {
    expect(reasonWords('country_not_allowed')).toBe('country not allowed');
    expect(reasonWords('geoip_unavailable')).toBe('no GeoIP database');
    expect(reasonWords('moon_phase')).toBe('moon_phase');
    expect(reasonWords('constructor')).toBe('constructor');
  });
});

describe('the fixed texts', () => {
  it('REASON_TEXT words every refusal reason, held, unknown_policy and the player limits', () => {
    expect(REASON_TEXT).toEqual({
      ip_denied: 'Address denied',
      ip_not_allowed: 'Address not allowed',
      country_denied: 'Country denied',
      country_not_allowed: 'Country not allowed',
      user_agent_denied: 'Player denied',
      user_agent_not_allowed: 'Player not allowed',
      domain_not_allowed: 'Page domain not allowed',
      geoip_unavailable: 'No GeoIP database',
      missing: 'No token',
      invalid: 'Bad token',
      expired: 'Token expired',
      held: 'Kicked a moment ago',
      unknown_policy: 'Unknown policy',
      address_limit: 'Too many players from its address',
      stream_limit: 'Too many players on the stream',
      server_limit: 'Too many players on the server',
    });
    for (const r of REFUSAL_REASONS) expect(REASON_TEXT[r]).toBeTruthy();
  });

  it('LIST_LABEL names the seven lists in order', () => {
    expect(Object.entries(LIST_LABEL)).toEqual([
      ['deny_ips', 'Denied addresses'],
      ['allow_ips', 'Allowed addresses'],
      ['deny_countries', 'Denied countries'],
      ['allow_countries', 'Allowed countries'],
      ['deny_user_agents', 'Denied players'],
      ['allow_user_agents', 'Allowed players'],
      ['allowed_domains', 'Allowed page domains'],
    ]);
  });

  it('NO_POLICIES', () => {
    expect(NO_POLICIES).toBe('This server has no playback policies: they arrive with Open Streamer v2.0.1.');
  });
});
