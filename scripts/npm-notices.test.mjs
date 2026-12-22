// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import config, { npmNotices } from '../vite.config.ts';
import { bundledPackages, noticesText } from './npm-notices.mjs';

const REPO = join(import.meta.dirname, '..');

let dirs = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

/** A temporary project holding tree. */
function project(tree) {
  const root = mkdtempSync(join(tmpdir(), 'osc-notices-'));
  dirs.push(root);
  for (const [path, body] of Object.entries(tree)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), typeof body === 'string' ? body : JSON.stringify(body));
  }
  return root;
}

const names = (root, ids) => [...bundledPackages(ids, root).keys()].sort();

describe('bundledPackages', () => {
  it('names the package of each module, scoped and nested ones too, and none for the own source', () => {
    const root = project({
      'node_modules/a/package.json': { name: 'a' },
      'node_modules/@s/b/package.json': { name: '@s/b' },
      'node_modules/a/node_modules/c/package.json': { name: 'c' },
    });
    const ids = [
      'src/main.tsx',
      'node_modules/a/i.js',
      'node_modules/@s/b/x/i.css?inline',
      'node_modules/a/node_modules/c/i.js',
    ];
    expect(names(root, [...ids.map((i) => join(root, i)), '\0vite/preload-helper.js'])).toEqual(['@s/b', 'a', 'c']);
  });

  it('adds the dependencies of each, and the peers installed, wherever npm put them', () => {
    const root = project({
      'node_modules/a/package.json': { name: 'a', dependencies: { b: '1', c: '1' } },
      'node_modules/a/node_modules/b/package.json': { name: 'b', dependencies: { a: '1', d: '1' } },
      'node_modules/c/package.json': { name: 'c', peerDependencies: { p: '1', absent: '1' } },
      'node_modules/d/package.json': { name: 'd', devDependencies: { e: '1' } },
      'node_modules/p/package.json': { name: 'p' },
    });
    const found = bundledPackages([join(root, 'node_modules/a/i.js')], root);
    expect([...found.keys()].sort()).toEqual(['a', 'b', 'c', 'd', 'p']);
    expect(found.get('b')).toBe(join(root, 'node_modules/a/node_modules/b'));
  });

  it('leaves out type packages, which hold no code: @types/react is an installed peer', () => {
    const root = project({
      'node_modules/a/package.json': {
        name: 'a',
        dependencies: { '@types/b': '1' },
        peerDependencies: { '@types/p': '1' },
      },
      'node_modules/@types/b/package.json': { name: '@types/b' },
      'node_modules/@types/p/package.json': { name: '@types/p' },
    });
    expect(names(root, [join(root, 'node_modules/a/i.js')])).toEqual(['a']);
  });

  it("adds what a package's own bundle holds, from the source map beside it", () => {
    const root = project({
      'node_modules/a/package.json': { name: 'a' },
      'node_modules/a/dist/a.mjs.map': {
        sources: ['src/x.ts', 'webpack://a/./node_modules/@s/in/i.js', 'node_modules/x/node_modules/deep/i.js'],
      },
    });
    expect(names(root, [join(root, 'node_modules/a/dist/a.mjs')])).toEqual(['@s/in', 'a', 'deep']);
  });
});

describe('noticesText', () => {
  it('writes each text once, under the packages that share it, the NOTICE file with the licence', () => {
    const root = project({
      'node_modules/b/LICENSE': 'MIT, by us\r\n',
      'node_modules/a/license.md': '\nMIT, by us\n',
      'node_modules/c/LICENSE.txt': 'Apache',
      'node_modules/c/NOTICE': 'c holds d',
      'node_modules/c/LICENSE-header.js': 'not a licence text',
      'texts/@s/e.txt': 'ISC, by e',
    });
    const at = (n) => [n, join(root, 'node_modules', n)];
    const text = noticesText(new Map([at('b'), at('c'), at('a'), ['@s/e', undefined]]), join(root, 'texts'));
    const [, ...parts] = text.split(/^=+$/m).map((s) => s.trim());
    expect(parts).toEqual(['@s/e\n\nISC, by e', 'a, b\n\nMIT, by us', 'c\n\nApache\n\nc holds d']);
  });

  it('fails for a package with no licence text, naming where to put one', () => {
    const root = project({ 'node_modules/a/package.json': { name: 'a' } });
    expect(() => noticesText(new Map([['a', join(root, 'node_modules/a')]]), join(root, 'texts'))).toThrow(
      'npm-notices: a is bundled and has no licence text: add a.txt to src/assets/notices',
    );
  });
});

describe('the npm-notices plugin', () => {
  /** A real build of a page that imports package dep, its CSS and, lazily, package late. */
  const site = (over) =>
    project({
      'index.html': '<script type="module" src="/main.js"></script>',
      'main.js': "import { v } from 'dep'; import 'styled/s.css'; document.title = v.of; import('late');",
      'node_modules/dep/package.json': { name: 'dep', main: 'i.js', type: 'module' },
      'node_modules/dep/i.js': 'export const v = { of: location.href };',
      'node_modules/dep/LICENSE': 'licence of dep',
      'node_modules/late/package.json': { name: 'late', main: 'i.js', type: 'module' },
      'node_modules/late/i.js': "document.title = 'late';",
      'node_modules/late/LICENSE': 'licence of late',
      'node_modules/styled/package.json': { name: 'styled' },
      'node_modules/styled/s.css': 'body { color: red }',
      'node_modules/styled/LICENSE': 'licence of styled',
      'node_modules/unused/LICENSE': 'licence of unused',
      ...over,
    });
  const run = (root) =>
    build({ root, configFile: false, logLevel: 'silent', plugins: [npmNotices()], build: { write: false } });

  it('emits the notices of what the build bundled', async () => {
    const { output } = await run(site());
    const file = output.find((f) => f.fileName === 'licenses/THIRD-PARTY-NOTICES.txt');
    for (const n of ['dep', 'late', 'styled']) expect(file?.source).toContain(`\n${n}\n\nlicence of ${n}\n`);
    expect(file?.source).not.toContain('unused');
  });

  it('covers a package only a file comes from: a ?url import, as of the hls.js worker, or a CSS url()', async () => {
    // Above assetsInlineLimit, so the build emits each as a file.
    const big = `/* ${'w'.repeat(5000)} */`;
    const root = site({
      'main.js': "import u from 'pkg/w.js?url'; import './main.css'; new Worker(u);",
      'main.css': "body { background: url('./node_modules/pic/p.svg') }",
      'node_modules/pkg/package.json': { name: 'pkg' },
      'node_modules/pkg/w.js': big,
      'node_modules/pkg/LICENSE': 'licence of pkg',
      'node_modules/pic/package.json': { name: 'pic' },
      'node_modules/pic/p.svg': big,
      'node_modules/pic/LICENSE': 'licence of pic',
    });
    const { output } = await run(root);
    const files = output.filter((f) => f.type === 'asset').flatMap((f) => f.originalFileNames);
    expect(files).toEqual(expect.arrayContaining(['node_modules/pic/p.svg', 'node_modules/pkg/w.js']));
    // No chunk names pic: only its asset does.
    const chunks = output.filter((f) => f.type === 'chunk').flatMap((f) => f.moduleIds);
    expect(chunks.some((id) => id.includes('node_modules/pic/'))).toBe(false);
    const file = output.find((f) => f.fileName === 'licenses/THIRD-PARTY-NOTICES.txt');
    for (const n of ['pkg', 'pic']) expect(file?.source).toContain(`\n${n}\n\nlicence of ${n}\n`);
  });

  it('fails the build when a bundled package has no notice', async () => {
    const root = site();
    rmSync(join(root, 'node_modules/late/LICENSE'));
    await expect(run(root)).rejects.toThrow('late is bundled and has no licence text');
  });

  it('applies to builds only, and is part of the config', () => {
    expect(npmNotices().apply).toBe('build');
    expect(config.plugins.flat().some((p) => p && p.name === 'osc-npm-notices')).toBe(true);
  });

  // The build itself is the full check; this one names the packages that only a player's own bundle shows.
  it("every dependency of this repo has a notice, and so has what the players' bundles hold", () => {
    const { dependencies } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
    const at = (p) => join(REPO, 'node_modules', p);
    const ids = [
      ...Object.keys(dependencies).map((n) => at(`${n}/package.json`)),
      at('hls.js/dist/hls.mjs'),
      at('dashjs/dist/modern/esm/dash.all.min.js'),
      at('mpegts.js/dist/mpegts.js'),
    ];
    const found = bundledPackages(ids, REPO);
    for (const n of [
      'react',
      'scheduler',
      '@lezer/lr',
      '@svta/cml-utils',
      'bootstrap',
      'eventemitter3',
      'url-toolkit',
      'imsc',
      'ieee754',
    ])
      expect(found.has(n), n).toBe(true);
    // Tabler's CSS only: none of its JS is in the site.
    expect(found.has('@popperjs/core')).toBe(false);
    expect([...found.keys()].filter((n) => n.startsWith('@types/'))).toEqual([]);
    const text = noticesText(found, join(REPO, 'src/assets/notices'));
    // wouter ships no licence file: the whole Unlicense, from its first words to its last.
    expect(text).toMatch(
      /\nwouter\n\nThis is free and unencumbered software[^=]*AS IS[^=]*<https:\/\/unlicense\.org\/>\n/,
    );
    for (const by of ['Meta Platforms', 'Dash Industry Forum', 'Dailymotion', 'Arnout Kazemier', 'tabler/LICENSE.txt'])
      expect(text, by).toContain(by);
  });
});
