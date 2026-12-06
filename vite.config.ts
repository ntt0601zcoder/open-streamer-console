import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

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

export default defineConfig({
  // The same files work at /console/ (embedded) and at / (osconsole).
  base: './',
  plugins: [react(), keepGitkeep()],
  build: {
    outDir: 'site',
    emptyOutDir: true,
    manifest: true,
    // The browser floor is Safari/iOS 16.
    target: ['es2022', 'chrome111', 'edge111', 'firefox114', 'safari16'],
    // font-src is 'self' (R-CN19): never inline an asset as a data: URL.
    assetsInlineLimit: 0,
    sourcemap: false,
  },
});
