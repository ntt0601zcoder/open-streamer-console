// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import config, { keepGitkeep } from '../vite.config.ts';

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
