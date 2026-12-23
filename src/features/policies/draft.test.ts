import { describe, expect, it } from 'vitest';
import type { Policy } from '../../api/contract';
import { MASK } from '../../lib/redact';
import { docOf, schemas, VARIANTS } from '../../test/schemaDocs';
import { policy } from '../../test/v201';
import { EMPTY_DRAFT, fromPolicy, LIST_KEYS, prettyPolicy, toPolicy } from './draft';
import { LIST_LABEL, unknownIn } from './rules';

const FULL: Policy = {
  code: 'geo-vn',
  name: 'Vietnam only',
  description: 'For the public site',
  require_token: true,
  token_secret: MASK,
  allow_ips: ['192.0.2.1', '2001:db8::/32'],
  deny_ips: ['10.0.0.0/8'],
  allow_countries: ['VN', 'la'],
  deny_countries: ['US'],
  allow_user_agents: ['VLC media'],
  deny_user_agents: ['Bot/1.0'],
  allowed_domains: ['example.com'],
};

describe('the policy draft', () => {
  it('fromPolicy and toPolicy round-trip a full policy', () => {
    const d = fromPolicy(FULL);
    expect(d.lists.allow_countries).toBe('VN\nla');
    expect(d.token_secret).toBe(MASK);
    expect(toPolicy(d)).toEqual(FULL);
    expect(toPolicy(fromPolicy(policy('p')))).toEqual({ code: 'p' });
    expect(fromPolicy({ code: '' })).toEqual(EMPTY_DRAFT);
  });

  it('toPolicy trims lines, drops empty ones and leaves out empty fields', () => {
    const d = {
      ...EMPTY_DRAFT,
      code: 'p',
      lists: { ...EMPTY_DRAFT.lists, deny_ips: ' 10.0.0.0/8 \n\n::1/128\n', deny_countries: ' \t\r\n' },
    };
    expect(toPolicy(d)).toEqual({ code: 'p', deny_ips: ['10.0.0.0/8', '::1/128'] });
  });

  it('toPolicy keeps white space that is not ASCII, for the checks to name', () => {
    const d = { ...EMPTY_DRAFT, code: 'p', lists: { ...EMPTY_DRAFT.lists, deny_ips: ' 10.0.0.1' } };
    expect(toPolicy(d).deny_ips).toEqual([' 10.0.0.1']);
  });

  it('the lists have the names the policy pages show', () => {
    expect([...LIST_KEYS]).toEqual(Object.keys(LIST_LABEL));
  });

  it("prettyPolicy shows a set secret as xxxxx, typed or stored, in the contract's order", () => {
    const typed = prettyPolicy({ token_secret: 'abcdefghijklmnop1', code: 'p' });
    expect(typed).toContain('"token_secret": "xxxxx"');
    expect(typed).not.toContain('abcdefgh');
    expect(prettyPolicy(FULL)).toContain('"token_secret": "xxxxx"');
    expect(Object.keys(JSON.parse(prettyPolicy(FULL)))).toEqual([
      'code',
      'name',
      'description',
      'require_token',
      'token_secret',
      'allow_ips',
      'deny_ips',
      'allow_countries',
      'deny_countries',
      'allow_user_agents',
      'deny_user_agents',
      'allowed_domains',
    ]);
  });

  it('prettyPolicy leaves out what is empty, and redacts a secret pasted in the text', () => {
    expect(
      JSON.parse(prettyPolicy({ code: 'p', name: '', deny_ips: [], token_secret: '', require_token: false })),
    ).toEqual({ code: 'p' });
    const text = prettyPolicy({
      code: 'p',
      description: 'See http://u:hunter2@host/a',
      deny_user_agents: ['x token=abc9'],
    });
    expect(text).toContain('http://xxxxx@host/a');
    expect(text).not.toMatch(/hunter2|abc9/);
  });
});

/**
 * The form builds the PUT body from its fields, so a key it does not know
 * would be dropped at a save. The documents here come from the server's
 * Policy schema: a key the server gains fails the first test until the form
 * has it, and the others show that a form which lacks it keeps it.
 */
describe('a policy goes through the form unchanged', () => {
  const numbers = Array.from({ length: VARIANTS }, (_, n) => n);
  /** The schema's policy number n; newer adds a key that this console does not know, an object. */
  const doc = (n: number, newer = false): Policy => {
    const all = schemas();
    if (newer) {
      all.Zz = { type: 'object', properties: { code: { type: 'string' }, on: { type: 'boolean' } } };
      Object.assign(all.Policy?.properties ?? {}, { zz_new: { $ref: '#/components/schemas/Zz' } });
    }
    return docOf(all, 'Policy', n) as unknown as Policy;
  };

  it.each(numbers)("every key of the server's schema (%i)", (n) => {
    expect(toPolicy(fromPolicy(doc(n)))).toEqual(doc(n));
    expect(unknownIn(doc(n))).toEqual({});
  });

  it.each(numbers)('a key the form does not know is kept, and named (%i)', (n) => {
    const p = doc(n, true);
    expect(p).toHaveProperty('zz_new');
    expect(toPolicy(fromPolicy(p))).toEqual(p);
    expect(Object.keys(unknownIn(p))).toEqual(['zz_new']);
  });

  it('whatever it holds: nothing, off or a list', () => {
    for (const zz of [null, false, 0, '', [], {}, ['a', { b: 1 }]]) {
      const p = { code: 'p', zz } as unknown as Policy;
      expect(toPolicy(fromPolicy(p))).toEqual(p);
    }
  });

  it('the diff shows it after the keys it knows, with no secret in it', () => {
    const p = {
      code: 'p',
      zz_hook: { url: 'https://u:hunter2@h/x', signing_key: 'abc9', list: ['token=abc9'], on: false, max: 3 },
      zz_secret: 'abc9',
      zz_tokens: ['abc9', 12345],
      zz_secret_from: { value: 'abc9', rotate: { days: 3 } },
      zz_keys_by_secret: [{ value: 'abc9' }, {}],
      deny_ips: ['10.0.0.0/8'],
    } as unknown as Policy;
    const text = prettyPolicy(p);
    expect(JSON.parse(text)).toEqual({
      code: 'p',
      deny_ips: ['10.0.0.0/8'],
      zz_hook: { url: 'https://xxxxx@h/x', signing_key: MASK, list: ['token=xxxxx'], on: false, max: 3 },
      zz_secret: MASK,
      zz_tokens: [MASK, MASK],
      zz_secret_from: MASK,
      zz_keys_by_secret: [MASK, {}],
    });
    expect(Object.keys(JSON.parse(text))[1]).toBe('deny_ips');
  });
});
