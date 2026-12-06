// budget: the entry chunk, with the chunks it imports statically, is at
// most 200 KiB gzip, and no other chunk is over 450 KiB gzip (R-CN14).
// Reads the build's manifest. Usage: node scripts/budget.mjs [site].
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const KiB = 1024;
const ENTRY_MAX = 200 * KiB;
const CHUNK_MAX = 450 * KiB;

const site = process.argv[2] ?? 'site';
let manifest;
try {
  manifest = JSON.parse(readFileSync(join(site, '.vite', 'manifest.json'), 'utf8'));
} catch {
  process.stderr.write('budget: no build manifest: run `npm run build` first\n');
  process.exit(1);
}

const gz = (file) => gzipSync(readFileSync(join(site, file)), { level: 9 }).length;
const kib = (n) => `${(n / KiB).toFixed(1)} KiB`.padStart(10);

// The entry and every chunk it imports statically load before the first paint.
const initial = new Set();
const visit = (key) => {
  const chunk = manifest[key];
  if (chunk === undefined || initial.has(chunk.file)) return;
  initial.add(chunk.file);
  for (const k of chunk.imports ?? []) visit(k);
};
const entries = Object.keys(manifest).filter((k) => manifest[k].isEntry);
if (entries.length === 0) {
  process.stderr.write('budget: the manifest has no entry chunk\n');
  process.exit(1);
}
for (const k of entries) visit(k);

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [relative(site, join(dir, e.name)).split(sep).join('/')],
  );
const scripts = walk(site).filter((f) => f.endsWith('.js'));

let failed = false;
let entryTotal = 0;
const lines = [];
for (const file of scripts.sort()) {
  const size = gz(file);
  if (initial.has(file)) {
    entryTotal += size;
    lines.push(`${kib(size)}  ${file} (entry)`);
    continue;
  }
  const over = size > CHUNK_MAX;
  failed ||= over;
  lines.push(`${kib(size)}  ${file}${over ? `  OVER ${kib(CHUNK_MAX).trim()}` : ''}`);
}
const entryOver = entryTotal > ENTRY_MAX;
failed ||= entryOver;

process.stdout.write('budget (gzip -9):\n');
for (const l of lines) process.stdout.write(`${l}\n`);
process.stdout.write(
  `entry total ${kib(entryTotal).trim()} of ${kib(ENTRY_MAX).trim()}${entryOver ? '  OVER' : ''}; other chunks at most ${kib(CHUNK_MAX).trim()} each\n`,
);
if (failed) {
  process.stderr.write('budget: over budget\n');
  process.exit(1);
}
