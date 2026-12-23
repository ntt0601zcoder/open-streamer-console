// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { E2E_RULES, SRC_RULES, scan } from './check-forbidden.mjs';

let dirs = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'osc-forbidden-'));
  dirs.push(root);
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
}

const clean = 'export const a = 1;\n';

describe('check-forbidden', () => {
  it('passes clean code', () => {
    expect(scan(tree({ 'src/a.ts': clean, 'e2e/a.spec.ts': clean }))).toEqual([]);
  });

  it.each([
    ['localStorage.setItem outside prefs.ts', 'src/app/x.ts', "localStorage.setItem('k', 'v');"],
    ['sessionStorage', 'src/api/session.ts', 'sessionStorage.getItem("k");'],
    ['innerHTML', 'src/ui/x.tsx', 'el.innerHTML = s;'],
    ['console.log', 'src/lib/x.ts', 'console.log(token);'],
    ['console.error', 'src/lib/x.ts', 'console.error(e);'],
    ['indexedDB', 'src/lib/x.ts', 'indexedDB.open("x");'],
    ['document.cookie', 'src/lib/x.ts', 'const c = document.cookie;'],
    ['eval(', 'src/lib/x.ts', 'eval(s);'],
    ['new Function(', 'src/lib/x.ts', 'const f = new Function(s);'],
    ['browser.newContext(', 'e2e/x.spec.ts', 'const c = await browser.newContext();'],
    ['browser.newPage(', 'e2e/x.spec.ts', 'const p = await browser.newPage();'],
    ['expectLeak( outside noleak.spec', 'e2e/play.spec.ts', "noleak.expectLeak('the document');"],
  ])('fails %s with its path and line', (_name, path, line) => {
    const found = scan(tree({ [path]: `${clean}\n${line}\n` }));
    expect(found).toHaveLength(1);
    expect(found[0].path).toBe(path);
    expect(found[0].line).toBe(3);
    expect(found[0].text).toMatch(new RegExp(`^${path.replace(/\./g, '\\.')}:3: `));
  });

  it('Tabler JS, Bootstrap JS and Popper are never imported', () => {
    const rule = (key) => SRC_RULES.find((r) => r.key === key).msg;
    const cases = [
      ["import '@tabler/core';", 'tabler'],
      ["import '@tabler/core/dist/js/tabler.esm.js';", 'tabler'],
      ["import '@tabler/icons';", 'tabler'],
      ["import { createPopper } from '@popperjs/core';", 'popperjs'],
      ["import 'bootstrap';", 'bootstrap'],
    ];
    for (const [line, key] of cases) {
      const found = scan(tree({ 'src/a.ts': `${line}\n` }));
      expect(found, line).toHaveLength(1);
      expect(found[0].text, line).toBe(`src/a.ts:1: ${rule(key)}`);
    }
    expect(scan(tree({ 'src/main.ts': "import '@tabler/core/dist/css/tabler.min.css';\n" }))).toEqual([]);
  });

  it('allows the prefs in src/lib/prefs.ts and the login sessions in src/lib/sessionStore.ts, and no other write', () => {
    const prefs = 'localStorage.setItem(PREFS_KEY, s);\nlocalStorage.getItem(PREFS_KEY);\n';
    const session = 'localStorage.setItem(sessionKey(url), s);\nlocalStorage.removeItem(key);\n';
    expect(scan(tree({ 'src/lib/prefs.ts': prefs, 'src/lib/sessionStore.ts': session }))).toEqual([]);
    expect(scan(tree({ 'src/lib/prefs.tsx': 'localStorage.setItem(PREFS_KEY, s);\n' }))).toHaveLength(1);
    for (const line of [
      "localStorage.setItem('osc.password', s);",
      'localStorage[PREFS_KEY] = s;',
      'localStorage.password = s;',
    ]) {
      expect(scan(tree({ 'src/lib/prefs.ts': `${line}\n` })), line).toHaveLength(1);
      expect(scan(tree({ 'src/lib/sessionStore.ts': `${line}\n` })), line).toHaveLength(1);
    }
    // Neither writes the other's.
    expect(scan(tree({ 'src/lib/prefs.ts': session }))).toHaveLength(1);
    expect(scan(tree({ 'src/lib/sessionStore.ts': prefs }))).toHaveLength(1);
  });

  it('does not count the word console in prose or names', () => {
    const body = "const consoleVersion = '2';\nconst t = 'Use the console. It is fine';\n";
    expect(scan(tree({ 'src/a.ts': body }))).toEqual([]);
  });

  it('skips comments and test files', () => {
    const body = [
      '// never use sessionStorage here',
      '/* innerHTML */',
      '/**',
      ' * console.log is banned',
      ' */',
      'const a = 1; // eval( in a trailing comment',
      "const u = 'http://h:1/x'; // a URL is a string, not a comment",
    ].join('\n');
    expect(scan(tree({ 'src/a.ts': body, 'src/a.test.ts': 'sessionStorage.clear();\n' }))).toEqual([]);
  });

  // Each body's forbidden code sits on the lines listed, and must be found
  // there. The JSX and regular-expression rows are the round-2 review's
  // probes: a '/*', '//' or quote in JSX text or in a regular expression is
  // not a comment and must not hide the code after it.
  it.each([
    ['code after a block comment', '/* ok */ el.innerHTML = s;', [1]],
    ['code after a block comment that spans lines', '/* one\n two */ el.innerHTML = s;', [2]],
    ['a line that starts with *', 'const n = 2\n  * el.innerHTML.length;', [2]],
    ["'/*' inside a string", "const g = 'src/*'; el.innerHTML = s;", [1]],
    ["'//' inside a string", "const u = 'http://h'; el.innerHTML = s;", [1]],
    ['a template literal', 'const t = `/* a */`; el.innerHTML = s;', [1]],
    ['an escaped slash in a regular expression', 'const r = /\\//; el.innerHTML = s;', [1]],
    [
      "'/*' in JSX text",
      'export const H = () => <p>Matches src/*.ts files</p>;\nel.innerHTML = s;\nsessionStorage.clear();',
      [2, 3],
    ],
    ["'/*' in a regular expression", 'const r = /[/*]/;\nel.innerHTML = s;', [2]],
    ["'//' in JSX text", 'export const H = () => <a>http://example</a>; el.innerHTML = s;', [1]],
    ["'//' in a regular expression", 'const r = /[//]/; el.innerHTML = s;', [1]],
    ['a backtick in a regular expression', 'const tick = /`/;\nconst u = `http://h`; el.innerHTML = s;', [2]],
    ['a quote in a regular expression', 'const q = /"/; const s2 = "a /* b"; el.innerHTML = x;', [1]],
    ["JSX text that starts with '//'", 'export const H = () => <p>// note</p>; el.innerHTML = s;', [1]],
    ["JSX text that starts with '/*'", 'export const H = () => <p>/* note</p>;\nel.innerHTML = s;', [2]],
  ])('still fails on %s', (_name, body, lines) => {
    const found = scan(tree({ 'src/a.tsx': `${body}\n` }));
    expect(found.map((f) => f.line)).toEqual(lines);
  });

  // Plain JavaScript may hold JSX, so .js, .mjs, .cjs and .jsx parse as
  // JSX; .ts keeps TS, where <T> is a type assertion, not an element.
  it.each([['src/a.js'], ['src/a.mjs'], ['src/a.cjs'], ['src/a.jsx']])(
    "parses %s as JSX, so a '/*' in JSX text hides nothing",
    (path) => {
      const body = 'export const H = () => <p>Matches src/*.ts files</p>;\nel.innerHTML = s;\n';
      expect(scan(tree({ [path]: body })).map((f) => f.line)).toEqual([2]);
    },
  );

  it('parses .ts as TS, where <T> is a type assertion', () => {
    const body = 'const n = <number>x; // innerHTML\nconst m = <string>y; /* eval( */ el.innerHTML = s;\n';
    expect(scan(tree({ 'src/a.ts': body })).map((f) => f.line)).toEqual([2]);
  });

  it('blanks a comment alone in JSX braces too (it trails the brace token)', () => {
    expect(scan(tree({ 'src/a.tsx': 'export const H = () => <p>{/* innerHTML */}ok</p>;\n' }))).toEqual([]);
  });

  it("template text after '}' that looks like a comment stays visible", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the file's text holds a template literal.
    const found = scan(tree({ 'src/a.ts': 'const s = `a ${x}// innerHTML ${y}`;\n' }));
    expect(found.map((f) => f.line)).toEqual([1]);
  });

  it('JSX text that looks like a comment after a tag stays visible', () => {
    const found = scan(tree({ 'src/a.tsx': 'export const H = () => <p>// innerHTML</p>;\n' }));
    expect(found.map((f) => f.line)).toEqual([1]);
  });

  it('blanks comments in a .tsx file too', () => {
    const body = '// sessionStorage\n/** console.log */\nexport const H = () => <p>ok</p>; // eval( here\n';
    expect(scan(tree({ 'src/a.tsx': body }))).toEqual([]);
  });

  it('allows expectLeak( in e2e/noleak.spec.ts only', () => {
    const body = "noleak.expectLeak('localStorage holds a sentinel');\n";
    expect(scan(tree({ 'e2e/noleak.spec.ts': body }))).toEqual([]);
    expect(scan(tree({ 'e2e/deep/noleak.spec.ts': body }))).toHaveLength(1);
    expect(scan(tree({ 'e2e/x.spec.ts': 'noleak . expectLeak /* x */ (w);\n' }))).toHaveLength(1);
  });

  it('checks only e2e specs for the e2e rules', () => {
    expect(scan(tree({ 'src/a.ts': 'browser.newPage();\n' }))).toEqual([]);
    expect(scan(tree({ 'e2e/deep/a.spec.ts': 'browser.newPage();\n' }))).toHaveLength(1);
  });

  // Its own timeout: the whole tree, read under the parallel suite's load.
  it('passes the real tree', () => {
    expect(scan(new URL('../', import.meta.url).pathname)).toEqual([]);
  }, 20_000);

  it('a file whose only match is in a comment is parsed and passes; one in code fails', () => {
    expect(scan(tree({ 'src/a.ts': '// sessionStorage here\nconst x = 1;\n' }))).toEqual([]);
    expect(scan(tree({ 'src/a.ts': 'const x = 1;\nsessionStorage.clear();\n' }))).toHaveLength(1);
    expect(scan(tree({ 'src/a.ts': 'const x = 1;\n' }))).toEqual([]);
  });

  it('a comment between the tokens of a rule still fails, as before blanking was skipped', () => {
    for (const line of [
      "document /* x */ .cookie = 'a=1';",
      "eval /* x */ ('1');",
      "console /* x */ ['log']('hi');",
      "const f = new /* x */ Function('return 1');",
    ])
      expect(scan(tree({ 'src/a.ts': `${line}\n` })), line).toHaveLength(1);
    expect(scan(tree({ 'e2e/a.spec.ts': 'await browser /* x */ .newPage();\n' }))).toHaveLength(1);
  });

  it("a '//' inside a one-line JSDoc never hides the code after its '*/'", () => {
    const cases = [
      ['src/a.ts', "/** @param a // y */ document.body.innerHTML = '';"],
      ['src/a.ts', '/** see {@link a} // y */ sessionStorage.clear();'],
      ['src/a.ts', '/** @type {string} // y */ const s = sessionStorage.x;'],
      ['src/a.js', '/** @param {x} a // y */ function f(a) {} sessionStorage.x;'],
      ['src/a.tsx', '/** @returns {x} // y */ export const z = () => <p>{innerHTML}</p>;'],
    ];
    for (const [path, line] of cases) expect(scan(tree({ [path]: `${line}\n` })), line).toHaveLength(1);
  });

  it('every rule has a key: an identifier its pattern spells out whole', () => {
    for (const r of [...SRC_RULES, ...E2E_RULES]) {
      expect(r.key).toMatch(/^[A-Za-z]+$/);
      expect(r.re.source).toContain(r.key);
    }
  });
});
