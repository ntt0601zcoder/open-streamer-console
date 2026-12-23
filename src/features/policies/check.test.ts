import { describe, expect, it } from 'vitest';
import { MASK } from '../../lib/redact';
import { checkCidr, checkPolicy, placePolicyErrors, policyBytes } from './check';
import { EMPTY_DRAFT, LIST_KEYS, type ListKey, type PolicyDraft } from './draft';

const draft = (o: Partial<Omit<PolicyDraft, 'lists'>> = {}, lists: Partial<Record<ListKey, string>> = {}) => ({
  ...EMPTY_DRAFT,
  code: 'p',
  ...o,
  lists: { ...EMPTY_DRAFT.lists, ...lists },
});
const list = (key: ListKey, text: string) => checkPolicy(draft({}, { [key]: text }), true)[`lists.${key}`];

describe('checkCidr', () => {
  it('takes an address or a CIDR, IPv4 or IPv6', () => {
    for (const s of [
      '10.0.0.0/8',
      '192.0.2.1',
      '192.0.2.1/32',
      '0.0.0.0/0',
      '2001:db8::/32',
      '2001:DB8::/32',
      '::1',
      '::',
      '::/0',
      '1:2:3:4:5:6:7:8',
      '1:2:3:4:5:6:192.0.2.1',
      '64:ff9b::192.0.2.1',
    ])
      expect(checkCidr(s), s).toEqual({ ok: true });
  });

  it('gives the network of a CIDR with bits past its length', () => {
    const canonical = (s: string) => {
      const r = checkCidr(s);
      return r.ok ? null : r.canonical;
    };
    expect(canonical('10.0.0.1/8')).toBe('10.0.0.0/8');
    expect(canonical('192.0.2.200/25')).toBe('192.0.2.128/25');
    expect(canonical('10.0.0.1/0')).toBe('0.0.0.0/0');
    expect(canonical('2001:db8::1/32')).toBe('2001:db8::/32');
    // RFC 5952: lower case, the first of the longest runs of zeros shortened, never a lone zero.
    expect(canonical('2001:DB8:0:1:0:0:1:1/112')).toBe('2001:db8:0:1::1:0/112');
    expect(canonical('1:0:2:3:4:5:6:7/112')).toBe('1:0:2:3:4:5:6:0/112');
    expect(canonical('1:0:0:2:0:0:3:4/112')).toBe('1::2:0:0:3:0/112');
    expect(canonical('::1/0')).toBe('::/0');
  });

  it('marks an IPv4-mapped address', () => {
    for (const s of ['::ffff:192.0.2.1', '::ffff:c000:201', '::ffff:192.0.2.0/120', '0:0:0:0:0:FFFF:192.0.2.1'])
      expect(checkCidr(s), s).toEqual({ ok: false, mapped: true });
  });

  it('refuses anything else', () => {
    for (const s of [
      '',
      '10.0.0.0/33',
      '10.0.0.0/',
      '10.0.0.0/08',
      '10.0.0.0/+8',
      '10.0.0.0/8/8',
      '1.2.3',
      '1.2.3.4.5',
      '1.2.3.256',
      '01.2.3.4',
      'example.com',
      '2001:db8::/129',
      '1:2:3:4:5:6:7',
      '1:2:3:4:5:6:7:8:9',
      '1:2:3:4::5:6:7:8',
      '1::2::3',
      ':::',
      ':1',
      '12345::',
      '::g',
      '::1.2.3',
      'fe80::1%eth0',
      '10.0.0.1 ',
    ])
      expect(checkCidr(s), s).toEqual({ ok: false });
  });
});

describe('checkPolicy', () => {
  it('passes a policy that fits, with every list', () => {
    const d = draft(
      { name: 'Việt Nam', description: 'x'.repeat(1024), token_secret: 'a'.repeat(16), require_token: true },
      {
        deny_ips: '10.0.0.0/8\n\n ::1 ',
        allow_ips: '192.0.2.1',
        deny_countries: 'VN\nus',
        allow_countries: 'la',
        deny_user_agents: 'Bot 1.0',
        allow_user_agents: '~',
        allowed_domains: 'example.com\nLOCALHOST\nxn--a.b-c.d',
      },
    );
    expect(checkPolicy(d, true)).toEqual({});
  });

  it("checks a new policy's code only", () => {
    const text = 'Use 1 to 64 letters, digits, - or _.';
    for (const code of ['', 'a b', 'ä', 'a'.repeat(65), 'a/b', 'a\n'])
      expect(checkPolicy(draft({ code }), true), code).toEqual({ code: text });
    expect(checkPolicy(draft({ code: 'a'.repeat(64) }), true)).toEqual({});
    expect(checkPolicy(draft({ code: '' }), false)).toEqual({});
  });

  it('bounds the name and the description in bytes, with no control character', () => {
    const name = 'At most 128 bytes, with no control characters.';
    const description = 'At most 1024 bytes, with no control characters.';
    expect(checkPolicy(draft({ name: 'x'.repeat(128) }), true)).toEqual({});
    // 65 characters of 2 bytes each.
    expect(checkPolicy(draft({ name: 'é'.repeat(65) }), true)).toEqual({ name });
    expect(checkPolicy(draft({ name: 'a\u0085b' }), true)).toEqual({ name });
    expect(checkPolicy(draft({ description: 'x'.repeat(1025) }), true)).toEqual({ description });
    expect(checkPolicy(draft({ description: 'one\ntwo' }), true)).toEqual({ description });
  });

  it('checks a typed token secret', () => {
    const token_secret = 'Empty, or 16 to 256 printable ASCII characters with no spaces.';
    for (const s of ['x'.repeat(15), 'x'.repeat(257), 'x'.repeat(16).concat(' '), 'é'.repeat(16)])
      expect(checkPolicy(draft({ token_secret: s }), false), s).toEqual({ token_secret });
    for (const s of ['', 'x!~'.repeat(6), 'y'.repeat(256)])
      expect(checkPolicy(draft({ token_secret: s }), true), s).toEqual({});
  });

  it('a new policy refuses the mask as its secret', () => {
    expect(checkPolicy({ ...EMPTY_DRAFT, code: 'p', token_secret: MASK }, true)).toEqual({
      token_secret: 'xxxxx stands for a stored secret, and a new policy has none: type a secret or leave it empty.',
    });
    expect(checkPolicy({ ...EMPTY_DRAFT, code: 'p', token_secret: MASK }, false)).toEqual({});
  });

  it('names a bad address, with the network to write when there is one', () => {
    for (const key of ['deny_ips', 'allow_ips'] as const) {
      expect(list(key, 'example.com')).toBe('Line 1: example.com is not an address or a CIDR such as 10.0.0.0/8.');
      expect(list(key, '10.0.0.1/8')).toBe('Line 1: 10.0.0.1/8 has bits past its length: write 10.0.0.0/8.');
      expect(list(key, '::ffff:192.0.2.1')).toBe('Line 1: write the IPv4 address itself, not ::ffff:192.0.2.1.');
    }
  });

  it('names a bad country, player and domain', () => {
    expect(list('allow_countries', 'VNM')).toBe('Line 1: VNM is not a two-letter country code such as VN.');
    expect(list('deny_user_agents', 'café')).toBe('Line 1: use 1 to 256 printable ASCII characters.');
    expect(list('allow_user_agents', 'x'.repeat(257))).toBe('Line 1: use 1 to 256 printable ASCII characters.');
    for (const v of [
      'https://example.com',
      'example.com:443',
      'example.com/a',
      '*.example.com',
      'a..b',
      '.a',
      'a_b.c',
      `${'a'.repeat(64)}.com`,
      `${'a.'.repeat(126)}com`,
    ])
      expect(list('allowed_domains', v), v).toBe(
        `Line 1: ${v} is not a host name such as example.com (no scheme, port, path or *).`,
      );
  });

  it('a list reports its first bad line and how many more', () => {
    expect(list('deny_countries', 'VN\nx\nUS\nLA\nyyy')).toBe(
      'Line 2: x is not a two-letter country code such as VN. (and 1 more)',
    );
    // A blank line counts as the text shows it.
    expect(list('deny_countries', '\n\nx')).toBe('Line 3: x is not a two-letter country code such as VN.');
  });

  it('a list holds at most 256 lines', () => {
    for (const key of LIST_KEYS) {
      expect(list(key, 'no good!é\n'.repeat(257))).toBe('At most 256 lines.');
    }
    expect(list('deny_countries', 'VN\n\n'.repeat(256))).toBeUndefined();
  });

  it('the size check counts UTF-8 bytes', () => {
    expect(policyBytes({ code: 'p' })).toBe(12);
    expect(policyBytes({ code: 'p', name: 'é' })).toBe(12 + ',"name":"é"'.length + 1);
    // Each list within its own limits, together over 64 KiB.
    const agents = Array.from({ length: 256 }, () => 'x'.repeat(200)).join('\n');
    const d = draft({}, { deny_user_agents: agents, allow_user_agents: agents });
    expect(checkPolicy(d, true)).toEqual({ size: 'The policy is larger than 64 KiB encoded: shorten its lists.' });
    expect(checkPolicy(draft({}, { deny_user_agents: agents }), true)).toEqual({});
  });
});

describe('placePolicyErrors', () => {
  it('puts each line that names the policy, or no entry, on the control whose key it names', () => {
    const country = 'policies[0] (geo-vn).allow_countries: needs sessions.geoip_db';
    const token = 'policies[0] (geo-vn).require_token: needs token_secret or sessions.token_secret';
    const ip = 'spec: validate: deny_ips[3]: "x" is no address or CIDR';
    expect(placePolicyErrors([country, token, ip, 'something else'], 'geo-vn')).toEqual({
      placed: { 'lists.allow_countries': country, require_token: token, 'lists.deny_ips': ip },
      unplaced: ['something else'],
      elsewhere: false,
    });
  });

  it('reads a key only right after the policy it names, whatever that is called', () => {
    const size = 'policies[0] (name): the policy is larger than 65536 bytes encoded';
    const line = 'policies[0] (name): line 4: name: odd';
    expect(placePolicyErrors([size, line, 'nickname: no'], 'name')).toEqual({
      placed: {},
      unplaced: [size, line, 'nickname: no'],
      elsewhere: false,
    });
    const secret = 'policies[0] (code-name).token_secret: 3 bytes, want 16 to 256';
    expect(placePolicyErrors([secret], 'code-name').placed).toEqual({ token_secret: secret });
  });

  it.each([
    'policies[1] (c).allow_ips[0]: "x" is no address or CIDR, want one such as 192.0.2.7 or 10.0.0.0/8',
    'policies[1] (a-b).code: "a-b" is repeated (policies[0])',
    'policies[1] ("a b").code: "a b" is not a policy code (1 to 64 of A-Z, a-z, 0-9, _ and -)',
    'policies[1].code: is required',
    'sessions.token_secret: 3 bytes, want 16 to 256',
    'streams[0] (a): line 9: outputs.play_auth: needs sessions.token_secret',
    'templates[0] (a).name: "a" is repeated (templates[1])',
  ])('leaves a line about another entry off the controls, and says so: %s', (line) => {
    expect(placePolicyErrors([line], 'a')).toEqual({ placed: {}, unplaced: [line], elsewhere: true });
  });

  it("an entry left out for the policy's own error is nothing to fix elsewhere", () => {
    const own = 'policies[0] (a).allow_countries: needs sessions.geoip_db';
    const rest = [
      'templates[0] (cams).playback_policy: a was left out',
      'streams[0] (cam1): line 9: template: cams was left out',
      'and 3 more',
    ];
    expect(placePolicyErrors([own, ...rest], 'a')).toEqual({
      placed: { 'lists.allow_countries': own },
      unplaced: rest,
      elsewhere: false,
    });
  });

  it('joins two lines of one control', () => {
    expect(placePolicyErrors(['name: a.', 'name: b.'], 'a').placed).toEqual({ name: 'name: a. name: b.' });
  });
});
