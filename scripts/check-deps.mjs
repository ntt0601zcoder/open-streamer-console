// check-deps: every direct npm dependency is one of deps.allow's names, in
// its section, at an exact version (R-CN14). @types/node follows .nvmrc's
// Node major. Usage: node scripts/check-deps.mjs (from the repo root).
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SECTIONS = ['dependencies', 'devDependencies'];
// overrides and resolutions could swap any transitive package, even for an
// npm: alias, outside deps.allow.
const BANNED = [
  'peerDependencies',
  'optionalDependencies',
  'bundleDependencies',
  'bundledDependencies',
  'overrides',
  'resolutions',
];
const EXACT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** Parses deps.allow: `[section]` headers, one name per line, `#` comments. */
export function parseAllow(text) {
  const allow = { dependencies: new Set(), devDependencies: new Set() };
  let section = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (line === '') continue;
    const head = /^\[(.+)\]$/.exec(line);
    if (head) {
      if (!SECTIONS.includes(head[1])) throw new Error(`check-deps: deps.allow: unknown section [${head[1]}]`);
      section = head[1];
      continue;
    }
    if (section === null) throw new Error(`check-deps: deps.allow: ${line} is outside a section`);
    allow[section].add(line);
  }
  return allow;
}

/** Returns one message per violation; an empty list means the package passes. */
export function checkDeps({ pkg, allow, nvmrc }) {
  const errs = [];
  for (const field of BANNED) {
    if (pkg[field] !== undefined) errs.push(`check-deps: ${field} is not allowed in package.json`);
  }
  for (const section of SECTIONS) {
    const other = SECTIONS.find((s) => s !== section);
    for (const [name, version] of Object.entries(pkg[section] ?? {})) {
      if (!allow[section].has(name)) {
        errs.push(
          allow[other].has(name)
            ? `check-deps: ${name} belongs in ${other}, as deps.allow lists it`
            : `check-deps: ${name} is not in deps.allow`,
        );
        continue;
      }
      if (!EXACT.test(version)) {
        errs.push(`check-deps: ${name}: "${version}" is not an exact version`);
      }
    }
  }
  const types = pkg.devDependencies?.['@types/node'];
  if (types !== undefined && EXACT.test(types)) {
    const want = /^v?(\d+)\./.exec(nvmrc.trim())?.[1];
    const got = types.split('.')[0];
    if (want === undefined) errs.push('check-deps: .nvmrc does not hold an exact Node version');
    else if (got !== want) errs.push(`check-deps: @types/node ${types} is not Node ${want}'s major (.nvmrc)`);
  }
  return errs;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const errs = checkDeps({
    pkg: JSON.parse(readFileSync('package.json', 'utf8')),
    allow: parseAllow(readFileSync('deps.allow', 'utf8')),
    nvmrc: readFileSync('.nvmrc', 'utf8'),
  });
  for (const e of errs) process.stderr.write(`${e}\n`);
  process.exit(errs.length === 0 ? 0 : 1);
}
