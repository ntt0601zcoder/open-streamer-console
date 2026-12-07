import { describe, expect, it } from 'vitest';
import { hashPassword } from '../../lib/pbkdf2';
import { EXAMPLE_CONFIG, HASH_OPS, HASH_OTHER } from '../../test/config';
import { insertUser, outline, replaceHash } from './outline';

const NEW_HASH = 'pbkdf2-sha256$600000$ICEiIyQlJicoKSorLC0uLw$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

describe('insertUser', () => {
  it('insertUser keeps comments and indentation', () => {
    const y = [
      'version: 1',
      '# who may sign in',
      'users:',
      '    -   name: ops   # the operator',
      '        role: editor',
      `        password: "${HASH_OPS}"`,
      '    # a commented user stays where it is',
      '    # - name: old',
      'streams: []',
      '',
    ].join('\n');
    const out = insertUser(y, { name: 'noc', role: 'token', streams: ['cam1', 'cam-2'], hash: NEW_HASH });
    expect(out).toBe(
      [
        'version: 1',
        '# who may sign in',
        'users:',
        '    -   name: ops   # the operator',
        '        role: editor',
        `        password: "${HASH_OPS}"`,
        '    -   name: noc',
        '        role: token',
        '        streams: [cam1, cam-2]',
        `        password: "${NEW_HASH}"`,
        '    # a commented user stays where it is',
        '    # - name: old',
        'streams: []',
        '',
      ].join('\n'),
    );
    const u = outline(out).filter((o) => o.kind === 'user');
    expect(u.map((o) => [o.label, o.meta])).toEqual([
      ['ops', { role: 'editor', streams: null }],
      ['noc', { role: 'token', streams: ['cam1', 'cam-2'] }],
    ]);
  });

  it('the example config: added after the last user, before the comments and sections that follow', () => {
    const out = insertUser(EXAMPLE_CONFIG, { name: 'viewer2', role: 'viewer', hash: NEW_HASH });
    const lines = out.split('\n');
    const i = lines.indexOf('  - name: viewer2');
    expect(i).toBeGreaterThan(0);
    expect(lines[i - 1]).toBe(`    password: "${HASH_OTHER}"`);
    expect(lines.slice(i, i + 3)).toEqual(['  - name: viewer2', '    role: viewer', `    password: "${NEW_HASH}"`]);
    expect(lines[i + 3]).toBe('');
    expect(lines[i + 4]).toBe('sessions:');
    // Everything else is byte for byte the same.
    expect(out.replace(`\n${lines.slice(i, i + 3).join('\n')}`, '')).toBe(EXAMPLE_CONFIG);
  });

  it('names that YAML would read as another type are quoted', () => {
    const out = insertUser('users:\n  - name: a\n    role: editor\n    password: "x"\n', {
      name: 'null',
      role: 'token',
      streams: ['123', 'yes'],
      hash: NEW_HASH,
    });
    expect(out).toContain('  - name: "null"\n    role: token\n    streams: ["123", "yes"]\n');
    expect(outline(out).find((o) => o.label === 'null')?.meta).toEqual({ role: 'token', streams: ['123', 'yes'] });
  });

  it('no users key, an empty one, users: [] and a flow list', () => {
    const u = { name: 'ops', role: 'editor' as const, hash: NEW_HASH };
    expect(insertUser('version: 1', u)).toBe(
      `version: 1\nusers:\n  - name: ops\n    role: editor\n    password: "${NEW_HASH}"\n`,
    );
    expect(insertUser('users:\nstreams: []\n', u)).toBe(
      `users:\n  - name: ops\n    role: editor\n    password: "${NEW_HASH}"\nstreams: []\n`,
    );
    expect(insertUser('users: []\nstreams: []\n', u)).toBe(
      `users:\n  - name: ops\n    role: editor\n    password: "${NEW_HASH}"\nstreams: []\n`,
    );
    expect(insertUser('users: [{name: a, role: viewer, password: "x"}]\n', u)).toBe(
      `users: [{name: a, role: viewer, password: "x"}, {name: ops, role: editor, password: "${NEW_HASH}"}]\n`,
    );
  });

  it('a hash that could end its quotes is refused', () => {
    expect(() => insertUser('users: []', { name: 'a', role: 'viewer', hash: 'x"\nrole: editor' })).toThrow();
    expect(() => replaceHash(EXAMPLE_CONFIG, 'ops', 'a b')).toThrow();
  });
});

describe('replaceHash', () => {
  it("replaceHash changes only that user's line", () => {
    const out = replaceHash(EXAMPLE_CONFIG, 'grafana', NEW_HASH);
    const before = EXAMPLE_CONFIG.split('\n');
    const after = out.split('\n');
    expect(after).toHaveLength(before.length);
    const changed = after.flatMap((l, i) => (l === before[i] ? [] : [i]));
    expect(changed).toHaveLength(1);
    const i = changed[0] ?? -1;
    expect(before[i]).toBe(`    password: "${HASH_OTHER}"`);
    expect(after[i]).toBe(`    password: "${NEW_HASH}"`);
    // minter has the same hash as grafana, and keeps it.
    expect(out).toContain(`streams: [cam1, "lobby"]\n    password: "${HASH_OTHER}"`);
  });

  it('keeps a comment after the hash; adds a missing password key; flow entries', () => {
    expect(replaceHash('users:\n  - name: a\n    password: old   # note\n', 'a', NEW_HASH)).toBe(
      `users:\n  - name: a\n    password: "${NEW_HASH}"   # note\n`,
    );
    expect(replaceHash('users:\n  - name: a\n    role: viewer\n', 'a', NEW_HASH)).toBe(
      `users:\n  - name: a\n    role: viewer\n    password: "${NEW_HASH}"\n`,
    );
    expect(replaceHash('users: [{name: a, role: viewer}]\n', 'a', NEW_HASH)).toBe(
      `users: [{name: a, role: viewer, password: "${NEW_HASH}"}]\n`,
    );
    expect(replaceHash('users: [{name: a, password: "x"}]\n', 'a', NEW_HASH)).toBe(
      `users: [{name: a, password: "${NEW_HASH}"}]\n`,
    );
  });

  it('an unknown user is an error', () => {
    expect(() => replaceHash(EXAMPLE_CONFIG, 'nobody', NEW_HASH)).toThrow('no user named nobody');
  });
});

describe('the password', () => {
  it('the password never in the result', async () => {
    const password = 'console-test-password';
    const hash = await hashPassword(password);
    const added = insertUser(EXAMPLE_CONFIG, { name: 'noc', role: 'viewer', hash });
    const changed = replaceHash(added, 'ops', hash);
    for (const text of [added, changed]) {
      expect(text).not.toContain(password);
      expect(text).toContain(hash);
    }
  });
});
