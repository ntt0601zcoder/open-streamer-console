import { describe, expect, it } from 'vitest';
import cases from '../../contract/servers-cases.json';
import { ADDRESS_ERROR, parseAddress } from './address';

describe('parseAddress', () => {
  it.each(cases.addresses.map((c) => [c.note ?? c.input, c] as const))('contract case %s', (_name, c) => {
    const got = parseAddress(c.input);
    if ('url' in c) expect(got).toEqual({ url: c.url });
    else expect(got).toEqual({ error: c.error });
  });

  it('refuses a bracketed host that is no IPv6 address, and never echoes the text', () => {
    expect(parseAddress('[1:2:3:4:5:6:7:8:9]:80')).toEqual({ error: ADDRESS_ERROR });
    expect(parseAddress('[::1]:80')).toEqual({ url: 'http://[::1]:80' });
    const r = parseAddress('secret-host.example');
    expect(JSON.stringify(r)).not.toContain('secret-host');
  });
});
