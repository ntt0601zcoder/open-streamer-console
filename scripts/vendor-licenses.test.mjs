// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import config, { vendorLicenses } from '../vite.config.ts';

let dirs = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

function emitted(plugin) {
  const files = [];
  plugin.generateBundle.call({ emitFile: (f) => files.push(f) });
  return files;
}

function licences(tree) {
  const root = mkdtempSync(join(tmpdir(), 'osc-licences-'));
  dirs.push(root);
  for (const [path, body] of Object.entries(tree)) {
    mkdirSync(join(root, 'licenses', path, '..'), { recursive: true });
    writeFileSync(join(root, 'licenses', path), body);
  }
  const p = vendorLicenses('licenses');
  p.configResolved({ root });
  return p;
}

// The vendored code's licences ship inside site/ as licenses/<name>/<file>.txt.
describe('the vendor-licenses plugin', () => {
  it('emits every licence file of every vendor folder', () => {
    const repo = join(import.meta.dirname, '..');
    const p = vendorLicenses();
    p.configResolved({ root: repo });
    const files = emitted(p);
    expect(files.map((f) => f.fileName)).toEqual([
      'licenses/mpegts.js/LICENSE.txt',
      'licenses/mpegts.js/THIRD-PARTY-NOTICES.txt',
      'licenses/tabler/LICENSE.txt',
      'licenses/tabler-icons/LICENSE.txt',
    ]);
    for (const f of files) {
      expect(f.type).toBe('asset');
      const want = readFileSync(join(repo, 'src/assets', f.fileName), 'utf8');
      expect(f.source).toBe(want);
    }
    const byName = Object.fromEntries(files.map((f) => [f.fileName, f.source]));
    expect(byName['licenses/mpegts.js/LICENSE.txt']).toContain('Apache License');
    const notices = byName['licenses/mpegts.js/THIRD-PARTY-NOTICES.txt'];
    expect(notices).toContain('es6-promise');
    expect(notices).toContain('events (MIT), bundled in dist/mpegts.js:');
    expect(byName['licenses/tabler/LICENSE.txt']).toContain('MIT');
    expect(byName['licenses/tabler-icons/LICENSE.txt']).toContain('MIT');
  });

  it('fails the build when a folder has no LICENSE.txt', () => {
    const p = licences({ 'a/LICENSE.txt': 'licence a', 'b/NOTICE.txt': 'notice b' });
    expect(() => emitted(p)).toThrow('b has no LICENSE.txt');
  });

  it('fails the build on a licence file without .txt', () => {
    const p = licences({ 'a/LICENSE.txt': 'licence a', 'b/LICENSE': 'licence b' });
    expect(() => emitted(p)).toThrow('b/LICENSE does not end in .txt');
  });

  it('applies to builds only, and is part of the config', () => {
    expect(vendorLicenses().apply).toBe('build');
    expect(config.plugins.flat().some((p) => p && p.name === 'osc-vendor-licenses')).toBe(true);
  });
});
