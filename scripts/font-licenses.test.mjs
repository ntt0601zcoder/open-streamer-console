// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import config, { fontLicenses } from '../vite.config.ts';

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

// Task 3's Minor 3: each font family's OFL.txt ships inside site/.
describe('the font-licenses plugin', () => {
  it("emits every family's OFL.txt as fonts/<family>/OFL.txt", () => {
    const p = fontLicenses();
    p.configResolved({ root: join(import.meta.dirname, '..') });
    const files = emitted(p);
    expect(files.map((f) => f.fileName)).toEqual([
      'fonts/atkinson-hyperlegible-next/OFL.txt',
      'fonts/jetbrains-mono/OFL.txt',
    ]);
    for (const f of files) {
      expect(f.type).toBe('asset');
      const family = f.fileName.split('/')[1];
      const want = readFileSync(join(import.meta.dirname, '..', 'src/assets/fonts', family, 'OFL.txt'), 'utf8');
      expect(f.source).toBe(want);
      expect(f.source).toContain('SIL OPEN FONT LICENSE');
    }
  });

  it('fails the build when a family has no OFL.txt', () => {
    const root = mkdtempSync(join(tmpdir(), 'osc-fonts-'));
    dirs.push(root);
    mkdirSync(join(root, 'fonts', 'a'), { recursive: true });
    mkdirSync(join(root, 'fonts', 'b'), { recursive: true });
    writeFileSync(join(root, 'fonts', 'a', 'OFL.txt'), 'licence a');
    const p = fontLicenses('fonts');
    p.configResolved({ root });
    expect(() => emitted(p)).toThrow('OFL.txt');
  });

  it('applies to builds only, and is part of the config', () => {
    expect(fontLicenses().apply).toBe('build');
    expect(config.plugins.flat().some((p) => p && p.name === 'osc-font-licenses')).toBe(true);
  });
});
