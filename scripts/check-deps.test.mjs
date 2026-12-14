// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkDeps, checkSingle, parseAllow, SINGLE } from './check-deps.mjs';

const root = new URL('../', import.meta.url);
const read = (name) => readFileSync(new URL(name, root), 'utf8');

const allow = parseAllow(`
# comment
[dependencies]
react

[devDependencies]
vite
@types/node
`);

function pkg(over = {}) {
  return {
    dependencies: { react: '19.3.1' },
    devDependencies: { vite: '8.3.8', '@types/node': '24.19.2' },
    ...over,
  };
}

describe('check-deps', () => {
  it('passes a package that keeps to deps.allow', () => {
    expect(checkDeps({ pkg: pkg(), allow, nvmrc: '24.22.3\n' })).toEqual([]);
  });

  it('fails a name outside deps.allow, naming it', () => {
    const errs = checkDeps({
      pkg: pkg({ dependencies: { react: '19.3.1', 'left-pad': '1.3.0' } }),
      allow,
      nvmrc: '24.22.3',
    });
    expect(errs).toHaveLength(1);
    expect(errs[0]).toContain('left-pad');
    expect(errs[0]).toContain('deps.allow');
  });

  it('fails a name in the wrong section', () => {
    const errs = checkDeps({
      pkg: pkg({ dependencies: { react: '19.3.1', vite: '8.3.8' } }),
      allow,
      nvmrc: '24.22.3',
    });
    expect(errs.join('\n')).toContain('vite');
    expect(errs.join('\n')).toContain('devDependencies');
  });

  it.each(['^19.3.1', '~19.3.1', '19.x', '*', 'latest', '>=19', '19.3', 'github:facebook/react'])(
    'fails the range %s',
    (range) => {
      const errs = checkDeps({ pkg: pkg({ dependencies: { react: range } }), allow, nvmrc: '24.22.3' });
      expect(errs).toHaveLength(1);
      expect(errs[0]).toContain('react');
      expect(errs[0]).toContain('exact');
    },
  );

  it('fails other dependency fields', () => {
    const errs = checkDeps({ pkg: pkg({ optionalDependencies: { react: '19.3.1' } }), allow, nvmrc: '24.22.3' });
    expect(errs.join('\n')).toContain('optionalDependencies');
  });

  it.each(['overrides', 'resolutions'])('fails %s of another package', (field) => {
    const errs = checkDeps({ pkg: pkg({ [field]: { 'left-pad': 'npm:evil@1.0.0' } }), allow, nvmrc: '24.22.3' });
    expect(errs).toHaveLength(1);
    expect(errs[0]).toContain(field);
  });

  it("lets overrides pin playwright-core to @playwright/test's exact version only", () => {
    const pw = (over) =>
      pkg({ devDependencies: { vite: '8.3.8', '@types/node': '24.19.2', '@playwright/test': '1.65.1' }, ...over });
    const all = parseAllow('[dependencies]\nreact\n[devDependencies]\nvite\n@types/node\n@playwright/test\n');
    const run = (overrides) => checkDeps({ pkg: pw({ overrides }), allow: all, nvmrc: '24.22.3' });
    expect(run({ 'playwright-core': '1.65.1' })).toEqual([]);
    for (const bad of ['1.65.2', '^1.65.1', 'npm:evil@1.65.1', { '.': '1.65.1' }]) {
      const errs = run({ 'playwright-core': bad });
      expect(errs).toHaveLength(1);
      expect(errs[0]).toContain('playwright-core');
    }
  });

  it("fails an @types/node major other than .nvmrc's", () => {
    const errs = checkDeps({
      pkg: pkg({ devDependencies: { vite: '8.3.8', '@types/node': '26.6.11' } }),
      allow,
      nvmrc: '24.22.3',
    });
    expect(errs.join('\n')).toContain('@types/node');
    expect(errs.join('\n')).toContain('.nvmrc');
  });

  it('passes the real package.json', () => {
    const errs = checkDeps({
      pkg: JSON.parse(read('package.json')),
      allow: parseAllow(read('deps.allow')),
      nvmrc: read('.nvmrc'),
    });
    expect(errs).toEqual([]);
  });

  it('allows exactly the 31 names of R-CN14 as amended (2026-12-14)', () => {
    const a = parseAllow(read('deps.allow'));
    expect(a.dependencies.size).toBe(15);
    expect(a.dependencies.has('@tabler/core')).toBe(true);
    expect(a.dependencies.has('mpegts.js')).toBe(true);
    expect(a.devDependencies.size).toBe(16);
  });

  it('the real lock holds one copy of each shared CodeMirror package', () => {
    expect(SINGLE).toContain('@codemirror/state');
    expect(checkSingle(JSON.parse(read('package-lock.json')))).toEqual([]);
  });

  it('fails a lock with a nested second copy of @codemirror/state', () => {
    const lock = {
      packages: {
        '': {},
        'node_modules/@codemirror/state': { version: '6.7.6' },
        'node_modules/@codemirror/merge/node_modules/@codemirror/state': { version: '6.6.0' },
        'node_modules/@codemirror/view': { version: '6.43.15' },
      },
    };
    const errs = checkSingle(lock);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toContain('@codemirror/state is installed 2 times');
  });
});
