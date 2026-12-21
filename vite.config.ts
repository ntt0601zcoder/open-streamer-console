import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { checkRole } from './scripts/node-role.mjs';

/**
 * vite build empties site/, which also deletes the tracked site/.gitkeep.
 * This plugin writes it back, empty, once the bundle is written (P-5), so a
 * build leaves the work tree clean.
 */
export function keepGitkeep() {
  let outDir = '';
  return {
    name: 'osc-keep-gitkeep',
    apply: 'build',
    configResolved(config: { root: string; build: { outDir: string } }) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, '.gitkeep'), '');
    },
  } satisfies Plugin;
}

/**
 * The site is built only by .nvmrc's Node major (R-CN14). The npm build
 * script runs scripts/node-role.mjs first; this plugin refuses a bare
 * `vite build` too. Dev and tests are not builds, so it leaves them alone.
 */
export function nodeRole() {
  return {
    name: 'osc-node-role',
    apply: 'build',
    configResolved(config: { root: string }) {
      let nvmrc = '';
      try {
        nvmrc = readFileSync(join(config.root, '.nvmrc'), 'utf8');
      } catch {
        // checkRole reports the missing version.
      }
      const err = checkRole('build', process.versions.node, nvmrc);
      if (err !== null) throw new Error(err);
    },
  } satisfies Plugin;
}

/**
 * The fonts are under the SIL Open Font License, which asks that the licence
 * travel with them. Vite emits each woff2 under assets/ with a hashed name;
 * this plugin emits each family's OFL.txt beside the build as
 * fonts/<family>/OFL.txt, so the site, the release tarball and the server's
 * embed all carry it (Task 3's Minor 3).
 */
export function fontLicenses(fontsDir = 'src/assets/fonts') {
  let dir = '';
  return {
    name: 'osc-font-licenses',
    apply: 'build',
    configResolved(config: { root: string }) {
      dir = resolve(config.root, fontsDir);
    },
    generateBundle(this: { emitFile: (file: { type: 'asset'; fileName: string; source: string }) => string }) {
      const families = readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort();
      for (const family of families) {
        this.emitFile({
          type: 'asset',
          fileName: `fonts/${family}/OFL.txt`,
          source: readFileSync(join(dir, family, 'OFL.txt'), 'utf8'),
        });
      }
    },
  } satisfies Plugin;
}

/**
 * The vendored code's licences travel with the site (Apache-2.0 asks for
 * mpegts.js's LICENSE and its notices; MIT for Tabler's CSS and the Tabler
 * Icons paths). This plugin emits every file of every folder under dir as
 * licenses/<name>/<file>, folders and files in name order. A folder without
 * a LICENSE.txt fails the build, and so does a file whose name does not end
 * in .txt: both servers would send it as application/octet-stream with
 * nosniff, so it would download instead of showing as text.
 */
export function vendorLicenses(licensesDir = 'src/assets/licenses') {
  let dir = '';
  return {
    name: 'osc-vendor-licenses',
    apply: 'build',
    configResolved(config: { root: string }) {
      dir = resolve(config.root, licensesDir);
    },
    generateBundle(this: { emitFile: (file: { type: 'asset'; fileName: string; source: string }) => string }) {
      const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
      const vendors = readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort(byName);
      for (const vendor of vendors) {
        const files = readdirSync(join(dir, vendor), { withFileTypes: true })
          .filter((e) => e.isFile())
          .map((e) => e.name)
          .sort(byName);
        for (const file of files) {
          if (!file.endsWith('.txt')) {
            throw new Error(`vendor-licenses: ${vendor}/${file} does not end in .txt`);
          }
        }
        if (!files.includes('LICENSE.txt')) throw new Error(`vendor-licenses: ${vendor} has no LICENSE.txt`);
        for (const file of files) {
          this.emitFile({
            type: 'asset',
            fileName: `licenses/${vendor}/${file}`,
            source: readFileSync(join(dir, vendor, file), 'utf8'),
          });
        }
      }
    },
  } satisfies Plugin;
}

/**
 * The browser floor is Chrome/Edge 119, Firefox 128 and Safari/iOS 16.4:
 * Tabler's CSS needs color-mix(), relative colours and :has().
 */
export const BUILD_TARGET = ['es2022', 'chrome119', 'edge119', 'firefox128', 'safari16.4'];

export default defineConfig({
  // The same files work at /console/ (embedded) and at / (osconsole).
  base: './',
  plugins: [nodeRole(), react(), fontLicenses(), vendorLicenses(), keepGitkeep()],
  build: {
    outDir: 'site',
    emptyOutDir: true,
    manifest: true,
    // The browser floor is Chrome/Edge 119, Firefox 128 and Safari/iOS 16.4: Tabler's CSS needs
    // color-mix(), relative colours and :has(). cssTarget follows build.target, so lightningcss
    // still lowers light-dark().
    target: BUILD_TARGET,
    // font-src is 'self' (R-CN19): never inline an asset as a data: URL.
    assetsInlineLimit: 0,
    sourcemap: false,
    // Everything the page loads first stays in one chunk. Without this rolldown moves what the
    // entry shares with a new lazy page into a chunk of its own: one more request, and about
    // 2 KiB more gzip for the same code.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'entry', tags: ['$initial'] }] } } },
    // Vite's 500 kB warning measures raw size; the real limit is the gzip
    // budget scripts/budget.mjs enforces (450 KiB a lazy chunk, R-CN14).
    // The lazy hls.js and dash.js chunks are about 820 and 580 kB raw,
    // far under that once gzipped, so the warning sits above them.
    chunkSizeWarningLimit: 1600,
  },
});
