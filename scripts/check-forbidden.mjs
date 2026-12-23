// check-forbidden: greps src/ and e2e/ for what the console must never do
// (R-CN7, R-CN9, R-CN14, R5-1, P-6), and for noleak's expectLeak outside its
// own spec. Comments are blanked before matching, and *.test.* files are
// skipped: the rules guard the code that ships.
// Prints path:line: rule.
// Usage: node scripts/check-forbidden.mjs (from the repo root).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const TEST = /\.test\.[a-z]+$/;
// The two files that touch localStorage, and what the first argument of a setItem in
// each must be: the prefs' one key, and the key of a server's login session (R-CN7).
const PREFS = 'src/lib/prefs.ts';
const SESSIONS = 'src/lib/sessionStore.ts';

// Each rule's key is an identifier every match of it holds. A comment cannot split an
// identifier, so a file whose raw text holds no rule's key cannot match after its
// comments are blanked (check skips parsing it). The pattern itself is no such filter:
// blanking turns a comment into spaces, which \s* accepts (document /* x */ .cookie).
export const SRC_RULES = [
  {
    key: 'localStorage',
    re: /\blocalStorage\b/,
    msg: 'localStorage is used only by src/lib/prefs.ts and src/lib/sessionStore.ts',
    skip: (p) => p === PREFS || p === SESSIONS,
  },
  {
    key: 'localStorage',
    re: /\blocalStorage\s*(?:\.\s*setItem\s*\((?!PREFS_KEY,)|\[|\.\s*[A-Za-z_$]+\s*=[^=])/,
    msg: 'prefs.ts writes osc.prefs alone: localStorage.setItem(PREFS_KEY, …)',
    skip: (p) => p !== PREFS,
  },
  {
    key: 'localStorage',
    re: /\blocalStorage\s*(?:\.\s*setItem\s*\((?!sessionKey\(url\),)|\[|\.\s*[A-Za-z_$]+\s*=[^=])/,
    msg: "sessionStore.ts writes a server's session alone: localStorage.setItem(sessionKey(url), …)",
    skip: (p) => p !== SESSIONS,
  },
  { key: 'sessionStorage', re: /\bsessionStorage\b/, msg: 'sessionStorage is never used' },
  { key: 'indexedDB', re: /\bindexedDB\b/, msg: 'IndexedDB is never used' },
  { key: 'cookie', re: /\bdocument\s*\.\s*cookie\b/, msg: 'cookies are never used' },
  { key: 'innerHTML', re: /\binnerHTML\b/, msg: 'innerHTML is never used' },
  { key: 'eval', re: /\beval\s*\(/, msg: 'eval( is never used' },
  { key: 'Function', re: /\bnew\s+Function\s*\(/, msg: 'new Function( is never used' },
  { key: 'console', re: /\bconsole(\??\.[A-Za-z_$]|\s*\[)/, msg: 'our code never logs (console)' },
  // Tabler is CSS only (R-CN14 as amended 2026-12-14): its JS, Bootstrap's and Popper's stay out.
  {
    key: 'tabler',
    re: /['"]@tabler\/(?!core\/dist\/css\/tabler\.min\.css['"])/,
    msg: 'only @tabler/core/dist/css/tabler.min.css is imported: no Tabler JS, no icon package',
  },
  { key: 'popperjs', re: /['"]@popperjs\//, msg: '@popperjs/core is never imported' },
  { key: 'bootstrap', re: /['"]bootstrap(\/[^'"]*)?['"]/, msg: 'Bootstrap JS is never imported' },
];

export const E2E_RULES = [
  {
    key: 'browser',
    re: /\bbrowser\s*\.\s*new(Context|Page)\s*\(/,
    msg: 'one context per test: use the page fixture, not browser.newContext( or browser.newPage(',
  },
  {
    // expectLeak turns noleak's failure into a pass: it is for noleak's own self-tests only.
    key: 'expectLeak',
    re: /\bexpectLeak\s*\(/,
    msg: 'expectLeak( is for e2e/noleak.spec.ts only: it lets a planted leak pass',
    skip: (p) => p === 'e2e/noleak.spec.ts',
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
 * one. Comments are the leading and trailing trivia of each node and of
 * each token (keywords and punctuation included, so `new /* x *\/ Function`
 * and a comment alone in JSX braces, {/* … *\/}, are blanked); a range that
 * starts inside JSX text is that text, not a comment, and stays.
 */
export function stripComments(text, path) {
  const kind = scriptKind(path);
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
  const jsxText = [];
  const ranges = [];
  const add = (found) => {
    for (const r of found ?? []) ranges.push(r);
  };
  // getChildren, not forEachChild: it also yields the tokens no node stands for (keywords
  // and punctuation), so a comment that trails one (new /* x */ Function) is blanked too.
  // Never into a JSDoc node: the block is already blanked as its owner's leading comment,
  // and trivia read from a position inside it would take a '//' there for a line comment
  // running past the closing '*/' (`/** @param a // y */ code` would hide code).
  const visit = (node) => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    if (node.kind === ts.SyntaxKind.JsxText) {
      jsxText.push([node.pos, node.end]);
    } else {
      add(ts.getLeadingCommentRanges(text, node.pos));
      add(ts.getTrailingCommentRanges(text, node.end));
    }
    for (const child of node.getChildren(file)) visit(child);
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
    // Only a file that holds some rule's key pays for the parser (see SRC_RULES).
    if (!live.some((r) => text.includes(r.key))) continue;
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
