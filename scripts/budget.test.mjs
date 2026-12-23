// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { measure } from './budget.mjs';

let dirs = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

/** A built site: files (path → body) plus .vite/manifest.json. */
function site(manifest, files) {
  const root = mkdtempSync(join(tmpdir(), 'osc-budget-'));
  dirs.push(root);
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  mkdirSync(join(root, '.vite'), { recursive: true });
  writeFileSync(join(root, '.vite', 'manifest.json'), JSON.stringify(manifest));
  return root;
}

const gz = (root, file) => gzipSync(readFileSync(join(root, file)), { level: 9 }).length;
const KiB = 1024;

describe('budget', () => {
  it('passes when the entry JS and its CSS are under budget', () => {
    const root = site(
      {
        'index.html': {
          file: 'assets/index-a.js',
          isEntry: true,
          css: ['assets/index-a.css'],
          imports: ['_vendor-b.js'],
        },
        '_vendor-b.js': { file: 'assets/vendor-b.js', css: ['assets/vendor-b.css'] },
      },
      {
        'assets/index-a.js': 'export const a = 1;\n',
        'assets/vendor-b.js': 'export const b = 2;\n',
        'assets/index-a.css': 'body{color:red}\n',
        'assets/vendor-b.css': '.x{margin:0}\n',
      },
    );
    const m = measure(root);
    expect(m.failed).toBe(false);
    expect(m.entryJs).toBe(gz(root, 'assets/index-a.js') + gz(root, 'assets/vendor-b.js'));
    expect(m.cssTotal).toBe(gz(root, 'assets/index-a.css') + gz(root, 'assets/vendor-b.css'));
    const css = m.lines.find((l) => l.startsWith('css total'));
    expect(css).toMatch(/^css total \d+\.\d KiB of 110\.0 KiB$/);
    expect(m.lines.some((l) => l.startsWith('entry total'))).toBe(true);
  });

  it('fails with "css total … OVER" when the entry\'s CSS is over 110 KiB gzip', () => {
    const root = site(
      { 'index.html': { file: 'assets/index-a.js', isEntry: true, css: ['assets/index-a.css'] } },
      { 'assets/index-a.js': 'export const a = 1;\n', 'assets/index-a.css': randomBytes(200 * KiB) },
    );
    const m = measure(root);
    expect(m.cssTotal).toBeGreaterThan(110 * KiB);
    expect(m.failed).toBe(true);
    expect(m.lines.find((l) => l.startsWith('css total'))).toMatch(/^css total \d+\.\d KiB of 110\.0 KiB {2}OVER$/);
  });

  it('does not count the CSS of a lazy chunk', () => {
    const root = site(
      {
        'index.html': {
          file: 'assets/index-a.js',
          isEntry: true,
          css: ['assets/index-a.css'],
          dynamicImports: ['src/lazy.ts'],
        },
        'src/lazy.ts': { file: 'assets/lazy-c.js', isDynamicEntry: true, css: ['assets/lazy-c.css'] },
      },
      {
        'assets/index-a.js': 'export const a = 1;\n',
        'assets/lazy-c.js': 'export const c = 3;\n',
        'assets/index-a.css': 'body{color:red}\n',
        'assets/lazy-c.css': randomBytes(200 * KiB),
      },
    );
    const m = measure(root);
    expect(m.failed).toBe(false);
    expect(m.cssTotal).toBe(gz(root, 'assets/index-a.css'));
    expect(m.entryJs).toBe(gz(root, 'assets/index-a.js'));
  });

  it('throws when the site has no manifest', () => {
    const root = mkdtempSync(join(tmpdir(), 'osc-budget-'));
    dirs.push(root);
    expect(() => measure(root)).toThrow('no build manifest');
  });
});
