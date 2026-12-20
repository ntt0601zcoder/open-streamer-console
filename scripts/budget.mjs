// budget: the entry chunk, with the chunks it imports statically, is at
// most 200 KiB gzip, and no other chunk is over 450 KiB gzip (R-CN14). The
// CSS those initial chunks list (the entry's stylesheet, Tabler's included)
// is at most 110 KiB gzip in all; a lazy chunk's CSS does not count.
// Reads the build's manifest. Usage: node scripts/budget.mjs [site].
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const KiB = 1024;
const ENTRY_MAX = 200 * KiB;
const CHUNK_MAX = 450 * KiB;
export const CSS_MAX = 110 * KiB;

const kib = (n) => `${(n / KiB).toFixed(1)} KiB`.padStart(10);

/**
 * Measures a built site. Returns the entry JS and initial CSS totals (gzip -9
 * bytes), the report's lines and whether anything is over budget. Throws when
 * the site has no usable manifest.
 */
export function measure(site) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(site, '.vite', 'manifest.json'), 'utf8'));
  } catch {
    throw new Error('budget: no build manifest: run `npm run build` first');
  }

  const gz = (file) => gzipSync(readFileSync(join(site, file)), { level: 9 }).length;

  // The entry and every chunk it imports statically load before the first paint,
  // with the CSS each of them lists.
  const initial = new Set();
  const initialCss = new Set();
  const visit = (key) => {
    const chunk = manifest[key];
    if (chunk === undefined || initial.has(chunk.file)) return;
    initial.add(chunk.file);
    for (const css of chunk.css ?? []) initialCss.add(css);
    for (const k of chunk.imports ?? []) visit(k);
  };
  const entries = Object.keys(manifest).filter((k) => manifest[k].isEntry);
  if (entries.length === 0) throw new Error('budget: the manifest has no entry chunk');
  for (const k of entries) visit(k);

  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : [relative(site, join(dir, e.name)).split(sep).join('/')],
    );
  const scripts = walk(site).filter((f) => f.endsWith('.js'));

  let failed = false;
  let entryJs = 0;
  const lines = [];
  for (const file of scripts.sort()) {
    const size = gz(file);
    if (initial.has(file)) {
      entryJs += size;
      lines.push(`${kib(size)}  ${file} (entry)`);
      continue;
    }
    const over = size > CHUNK_MAX;
    failed ||= over;
    lines.push(`${kib(size)}  ${file}${over ? `  OVER ${kib(CHUNK_MAX).trim()}` : ''}`);
  }
  const entryOver = entryJs > ENTRY_MAX;
  failed ||= entryOver;
  lines.push(
    `entry total ${kib(entryJs).trim()} of ${kib(ENTRY_MAX).trim()}${entryOver ? '  OVER' : ''}; other chunks at most ${kib(CHUNK_MAX).trim()} each`,
  );

  let cssTotal = 0;
  for (const file of initialCss) cssTotal += gz(file);
  const cssOver = cssTotal > CSS_MAX;
  failed ||= cssOver;
  lines.push(`css total ${kib(cssTotal).trim()} of ${kib(CSS_MAX).trim()}${cssOver ? '  OVER' : ''}`);

  return { entryJs, cssTotal, lines, failed };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  let m;
  try {
    m = measure(process.argv[2] ?? 'site');
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exit(1);
  }
  process.stdout.write('budget (gzip -9):\n');
  for (const l of m.lines) process.stdout.write(`${l}\n`);
  if (m.failed) {
    process.stderr.write('budget: over budget\n');
    process.exit(1);
  }
}
