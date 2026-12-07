// check-forbidden: greps src/ and e2e/ for what the console must never do
// (R-CN7, R-CN9, R-CN14, R5-1, P-6). Comments are blanked before matching,
// and *.test.* files are skipped: the rules guard the code that ships.
// Prints path:line: rule.
// Usage: node scripts/check-forbidden.mjs (from the repo root).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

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
 * The parser's mode for a file: TSX for .tsx, TS for .ts (where <T> is a
 * type assertion, not an element), and JSX for plain JavaScript (.js,
 * .jsx, .mjs, .cjs), which may hold JSX text that TS mode would misread.
 */
export function scriptKind(path) {
  if (path.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (path.endsWith('.ts')) return ts.ScriptKind.TS;
  return ts.ScriptKind.JSX;
}

/**
 * Blanks every comment, keeping line breaks so line numbers hold. The
 * TypeScript parser finds the comments, so a '/*', '//' or quote inside a
 * string, a template, a regular expression or JSX text is never read as
 * one. Comments are the leading and trailing trivia of each node; a range
 * that starts inside JSX text is that text, not a comment, and stays. A
 * comment alone in JSX braces, {/* … *\/}, is no node's trivia and stays
 * visible too: the check errs toward a false positive, never a miss.
 */
export function stripComments(text, path) {
  const kind = scriptKind(path);
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
  const jsxText = [];
  const ranges = [];
  const add = (found) => {
    for (const r of found ?? []) ranges.push(r);
  };
  const visit = (node) => {
    if (node.kind === ts.SyntaxKind.JsxText) {
      jsxText.push([node.pos, node.end]);
    } else {
      add(ts.getLeadingCommentRanges(text, node.pos));
      add(ts.getTrailingCommentRanges(text, node.end));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  add(ts.getLeadingCommentRanges(text, file.endOfFileToken.pos));

  const inJsxText = (pos) => jsxText.some(([a, b]) => pos >= a && pos < b);
  const out = text.split('');
  for (const r of ranges) {
    if (inJsxText(r.pos)) continue;
    for (let i = r.pos; i < r.end; i++) {
      if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' ';
    }
  }
  return out.join('');
}

function check(root, files, rules, found) {
  for (const file of files) {
    const path = relative(root, file).split(sep).join('/');
    const text = readFileSync(file, 'utf8');
    const live = rules.filter((r) => !r.skip?.(path));
    // Blanking comments only removes text, and a match within a line is also a match in the
    // whole text, so a file the rules do not match whole cannot match after blanking: it is
    // not parsed. Only the files that may break a rule pay for the parser.
    if (!live.some((r) => r.re.test(text))) continue;
    const lines = stripComments(text, path).split('\n');
    lines.forEach((line, i) => {
      for (const r of live) {
        if (!r.re.test(line)) continue;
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
