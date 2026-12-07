// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const cases = JSON.parse(readFileSync(new URL('../contract/servers-cases.json', import.meta.url), 'utf8'));

// The rows Task 15's Step 1 requires; Go and Vitest both read this file.
const REQUIRED = [
  '',
  'a=10.0.0.5:8081',
  ' A b = https://H.example:8443 , c=[::1]:1',
  '=1.2.3.4:1',
  'a=h',
  'a=h:0',
  'a=h:65536',
  'a=http://h:1/x',
  'a=u@h:1',
  'a=ftp://h:1',
  'a=h:1,A=h:2',
];

describe('contract/servers-cases.json', () => {
  it('holds every required env row, a 41-character name and 33 entries', () => {
    const envs = cases.servers.map((c) => c.env);
    for (const env of REQUIRED) expect(envs).toContain(env);
    expect(envs).toContain(`${'n'.repeat(41)}=h:1`);
    expect(envs.some((e) => e.split(',').length === 33)).toBe(true);
  });

  it('gives each case exactly one outcome', () => {
    for (const c of cases.servers) expect('servers' in c !== 'error' in c).toBe(true);
    for (const c of cases.addresses) expect('url' in c !== 'error' in c).toBe(true);
  });

  it('never echoes a value in an error', () => {
    for (const c of cases.servers.filter((c) => 'error' in c)) {
      expect(c.error).toMatch(/^console: servers: /);
      for (const entry of c.env.split(',')) {
        for (const part of entry.split('=')) {
          const v = part.trim();
          if (v.length > 2) expect(c.error).not.toContain(v);
        }
      }
    }
  });

  it('covers the env address forms as typed addresses', () => {
    const inputs = cases.addresses.map((c) => c.input);
    for (const a of ['10.0.0.5:8081', '[::1]:1', 'h', 'h:0', 'h:65536', 'http://h:1/x', 'u@h:1', 'ftp://h:1']) {
      expect(inputs).toContain(a);
    }
  });

  // strconv.Atoi takes both; Go's ParseAddress must refuse them as the
  // TypeScript parser does (Task 6's review).
  it('refuses a signed port and a six-digit port', () => {
    for (const input of ['h:+80', 'h:000080']) {
      const row = cases.addresses.find((c) => c.input === input);
      expect(row?.error).toBe('the address is not [http:// or https://]host:port');
    }
    for (const env of ['a=h:+80', 'a=h:000080']) {
      expect(cases.servers.find((c) => c.env === env)?.error).toMatch(/^console: servers: entry 1: the address/);
    }
  });
});
