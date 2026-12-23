// The licence notices of the npm packages in the built site. Their licences
// (MIT, ISC, BSD, Apache-2.0) ask that the notice travel with the code, and
// a bundle keeps none. vite.config.ts's npmNotices plugin writes them into
// the site from the modules the build really bundled.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** What to take in place of a package's dependencies: only Tabler's CSS is bundled, which holds Bootstrap's and no JS. */
const HOLDS = { '@tabler/core': ['bootstrap'] };

/** The package and its directory of a path into node_modules (the innermost one), or null. */
function packageOf(path) {
  const m = /^(.*(?:^|\/)node_modules\/)((?:@[^/]+\/)?[^/]+)\//.exec(path.replaceAll('\\', '/'));
  return m === null ? null : { name: m[2], dir: m[1] + m[2] };
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** The directory of package name as from sees it, up to root; undefined for one not installed. */
function find(name, from, root) {
  for (let at = from; ; at = dirname(at)) {
    const dir = join(at, 'node_modules', name);
    if (existsSync(join(dir, 'package.json'))) return dir;
    if (at === root || at === dirname(at)) return undefined;
  }
}

/**
 * The npm packages in the modules ids (absolute paths) of the project at
 * root: each module's own, their dependencies and installed peers, and what
 * a package's own bundle holds, which the source map beside it names:
 * hls.js, dash.js and mpegts.js ship as one file each, with their
 * dependencies inside, some of them never installed here. Not the @types
 * packages, which put no code in a bundle. By name, with the installed
 * directory, or undefined without one.
 */
export function bundledPackages(ids, root) {
  const found = new Map();
  const add = (name, dir) => {
    // Types only, no code: an installed @types/react is a peer of some.
    if (name.startsWith('@types/')) return;
    if (found.get(name) !== undefined || (found.has(name) && dir === undefined)) return;
    found.set(name, dir);
    const manifest = dir === undefined ? undefined : join(dir, 'package.json');
    if (manifest === undefined || !existsSync(manifest)) return;
    const { dependencies = {}, peerDependencies = {} } = readJson(manifest);
    for (const dep of HOLDS[name] ?? Object.keys(dependencies)) add(dep, find(dep, dir, root));
    // A peer may be optional: only one installed can be in the bundle.
    for (const dep of HOLDS[name] === undefined ? Object.keys(peerDependencies) : []) {
      const at = find(dep, dir, root);
      if (at !== undefined) add(dep, at);
    }
  };
  for (const id of ids) {
    const file = id.replace(/[?#].*$/, '');
    const own = packageOf(file);
    if (own === null) continue;
    add(own.name, own.dir);
    if (!existsSync(`${file}.map`)) continue;
    for (const source of readJson(`${file}.map`).sources) {
      const held = packageOf(source);
      if (held !== null) add(held.name, find(held.name, own.dir, root));
    }
  }
  return found;
}

const LICENCE = /^(licen[cs]e|unlicen[cs]e|copying)(\.(md|txt))?$/i;
const NOTICE = /^notice(\.(md|txt))?$/i;

const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n').trim();

/** The licence text of a package and its NOTICE file: from its directory, else from texts/<name>.txt. */
function textOf(name, dir, texts) {
  const files = dir === undefined || !existsSync(dir) ? [] : readdirSync(dir).sort();
  const licence = files.filter((f) => LICENCE.test(f));
  const own = join(texts, `${name}.txt`);
  if (licence.length === 0 && !existsSync(own))
    throw new Error(`npm-notices: ${name} is bundled and has no licence text: add ${name}.txt to src/assets/notices`);
  const first = licence.length > 0 ? licence.map((f) => read(join(dir, f))) : [read(own)];
  return [...first, ...files.filter((f) => NOTICE.test(f)).map((f) => read(join(dir, f)))].join('\n\n');
}

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The notices of packages (bundledPackages) as one text: each licence once, under the names that share it. */
export function noticesText(packages, texts) {
  const names = new Map();
  for (const name of [...packages.keys()].sort(byName)) {
    const text = textOf(name, packages.get(name), texts);
    names.set(text, [...(names.get(text) ?? []), name]);
  }
  const rule = '='.repeat(76);
  const parts = [...names].map(([text, of]) => `${rule}\n\n${of.join(', ')}\n\n${text}\n`);
  return ['The npm packages in this site, and those inside them, with their licences.\n', ...parts].join('\n');
}
