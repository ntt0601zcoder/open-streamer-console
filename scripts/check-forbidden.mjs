// check-forbidden: greps src/ and e2e/ for what the console must never do
// (R-CN7, R-CN9, R-CN14, R5-1, P-6). Comments are blanked before matching,
// and *.test.* files are skipped: the rules guard the code that ships.
// Prints path:line: rule.
// Usage: node scripts/check-forbidden.mjs (from the repo root).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const TEST = /\.test\.[a-z]+$/;
const PREFS = 'src/lib/prefs.ts';

const SRC_RULES = [
  { re: /\blocalStorage\b/, msg: 'localStorage is used only by src/lib/prefs.ts', skip: (p) => p === PREFS },
  { re: /\bsessionStorage\b/, msg: 'sessionStorage is never used' },
  { re: /\bindexedDB\b/, msg: 'IndexedDB is never used' },
  { re: /\bdocument\s*\.\s*cookie\b/, msg: 'cookies are never used' },
  { re: /\binnerHTML\b/, msg: 'innerHTML is never used' },
  { re: /\beval\s*\(/, msg: 'eval( is never used' },
  { re: /\bnew\s+Function\s*\(/, msg: 'new Function( is never used' },
  { re: /\bconsole(\??\.[A-Za-z_$]|\s*\[)/, msg: 'our code never logs (console)' },
];

const E2E_RULES = [
  {
    re: /\bbrowser\s*\.\s*new(Context|Page)\s*\(/,
    msg: 'one context per test: use the page fixture, not browser.newContext( or browser.newPage(',
  },
];

function walk(dir, out) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile()) out.push(p);
  }
  return out;
}

/**
 * Blanks every comment, keeping newlines so line numbers hold. Strings and
 * template literals are kept as written: a '/*' or '//' inside one opens
 * no comment. A backslash outside a string skips the next character, so a
 * regular expression such as /\// opens no comment either.
 */
export function stripComments(text) {
  let out = '';
  let state = 'code';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (state === 'line') {
      if (c === '\n') {
        state = 'code';
        out += c;
      } else out += ' ';
    } else if (state === 'block') {
      if (c === '*' && n === '/') {
        state = 'code';
        out += '  ';
        i++;
      } else out += c === '\n' ? c : ' ';
    } else if (state === 'code') {
      if (c === '/' && n === '/') {
        state = 'line';
        out += '  ';
        i++;
      } else if (c === '/' && n === '*') {
        state = 'block';
        out += '  ';
        i++;
      } else {
        if (c === "'" || c === '"' || c === '`') state = c;
        out += c;
        if (c === '\\' && n !== undefined) {
          out += n;
          i++;
        }
      }
    } else {
      // Inside a string: state is its quote.
      out += c;
      if (c === '\\' && n !== undefined) {
        out += n;
        i++;
      } else if (c === state || (c === '\n' && state !== '`')) state = 'code';
    }
  }
  return out;
}

function check(root, files, rules, found) {
  for (const file of files) {
    const path = relative(root, file).split(sep).join('/');
    const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
    lines.forEach((line, i) => {
      for (const r of rules) {
        if (r.skip?.(path) || !r.re.test(line)) continue;
        found.push({ path, line: i + 1, text: `${path}:${i + 1}: ${r.msg}` });
      }
    });
  }
}

/** Scans root's src/ and e2e/ and returns every finding. */
export function scan(root) {
  const found = [];
  const src = walk(join(root, 'src'), []).filter((f) => CODE.test(f) && !TEST.test(f));
  check(root, src, SRC_RULES, found);
  const specs = walk(join(root, 'e2e'), []).filter((f) => f.endsWith('.spec.ts'));
  check(root, specs, E2E_RULES, found);
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const found = scan(process.cwd());
  for (const f of found) process.stderr.write(`check-forbidden: ${f.text}\n`);
  process.exit(found.length === 0 ? 0 : 1);
}
