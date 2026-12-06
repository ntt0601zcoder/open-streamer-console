// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import config, { keepGitkeep, nodeRole } from '../vite.config.ts';

let dirs = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

// P-5: vite build empties site/, so the build writes site/.gitkeep back.
describe('site/.gitkeep', () => {
  it('is written back into the output directory after a build', () => {
    const out = mkdtempSync(join(tmpdir(), 'osc-site-'));
    dirs.push(out);
    const p = keepGitkeep();
    p.configResolved({ root: '/', build: { outDir: out } });
    p.closeBundle();
    expect(existsSync(join(out, '.gitkeep'))).toBe(true);
    expect(readFileSync(join(out, '.gitkeep'), 'utf8')).toBe('');
  });

  it('is part of the build config, with R-CN14 output settings', () => {
    expect(config.base).toBe('./');
    expect(config.build.outDir).toBe('site');
    expect(config.build.manifest).toBe(true);
    expect(config.plugins.flat().some((p) => p && p.name === 'osc-keep-gitkeep')).toBe(true);
  });
});

// R-CN14: a bare `vite build` is refused under another Node major too.
describe('the build-only node-role plugin', () => {
  const major = Number(process.versions.node.split('.')[0]);
  function root(nvmrc) {
    const d = mkdtempSync(join(tmpdir(), 'osc-role-'));
    dirs.push(d);
    writeFileSync(join(d, '.nvmrc'), nvmrc);
    return d;
  }

  it("refuses a build under another Node major than .nvmrc's", () => {
    const p = nodeRole();
    expect(() => p.configResolved({ root: root(`${major + 1}.0.0\n`) })).toThrow(
      `build with Node ${major + 1} (.nvmrc)`,
    );
  });

  it("accepts a build under .nvmrc's major", () => {
    expect(() => nodeRole().configResolved({ root: root(`${major}.0.0\n`) })).not.toThrow();
  });

  it('refuses a build without a readable .nvmrc', () => {
    const d = mkdtempSync(join(tmpdir(), 'osc-role-'));
    dirs.push(d);
    expect(() => nodeRole().configResolved({ root: d })).toThrow('.nvmrc');
  });

  it('applies to builds only, and is part of the config', () => {
    expect(nodeRole().apply).toBe('build');
    expect(config.plugins.flat().some((p) => p && p.name === 'osc-node-role')).toBe(true);
  });
});
