// check-deps: every direct npm dependency is one of deps.allow's names, in
// its section, at an exact version (R-CN14). @types/node follows .nvmrc's
// Node major. The lock holds one copy each of CodeMirror's shared packages
// (the preflight's dedupe check). Usage: node scripts/check-deps.mjs (from the repo root).
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SECTIONS = ['dependencies', 'devDependencies'];
// overrides and resolutions could swap any transitive package, even for an
// npm: alias, outside deps.allow.
const BANNED = ['peerDependencies', 'optionalDependencies', 'bundleDependencies', 'bundledDependencies', 'resolutions'];

/**
 * overrides may pin only these transitive packages, each to the exact version
 * of the direct dependency named beside it: playwright-core to
 * @playwright/test's, so @axe-core/playwright shares Playwright's one copy
 * (Task 20, fix round 1). No alias, no nesting, no other name.
 */
export const OVERRIDES = { 'playwright-core': '@playwright/test' };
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
  for (const [name, version] of Object.entries(pkg.overrides ?? {})) {
    const owner = Object.hasOwn(OVERRIDES, name) ? OVERRIDES[name] : undefined;
    if (owner === undefined) {
      errs.push(`check-deps: overrides: ${name} may not be overridden`);
      continue;
    }
    const want = pkg.devDependencies?.[owner] ?? pkg.dependencies?.[owner];
    if (typeof version !== 'string' || !EXACT.test(version) || version !== want) {
      errs.push(`check-deps: overrides: ${name} must be ${owner}'s exact version (${want ?? 'absent'})`);
    }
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

/**
 * CodeMirror breaks when two copies of a shared package load (an editor
 * state from one copy is not an EditorState to the other), so the lock
 * must hold each of these once.
 */
export const SINGLE = ['@codemirror/state', '@codemirror/view', '@codemirror/language'];

/** One message per package of SINGLE that package-lock.json installs more than once. */
export function checkSingle(lock, names = SINGLE) {
  const errs = [];
  const paths = Object.keys(lock.packages ?? {});
  for (const name of names) {
    const copies = paths.filter((p) => p === `node_modules/${name}` || p.endsWith(`/node_modules/${name}`));
    if (copies.length > 1) {
      errs.push(
        `check-deps: ${name} is installed ${copies.length} times; pin the @codemirror/* packages so npm dedupes it`,
      );
    }
  }
  return errs;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const errs = checkDeps({
    pkg: JSON.parse(readFileSync('package.json', 'utf8')),
    allow: parseAllow(readFileSync('deps.allow', 'utf8')),
    nvmrc: readFileSync('.nvmrc', 'utf8'),
  }).concat(checkSingle(JSON.parse(readFileSync('package-lock.json', 'utf8'))));
  for (const e of errs) process.stderr.write(`${e}\n`);
  process.exit(errs.length === 0 ? 0 : 1);
}
