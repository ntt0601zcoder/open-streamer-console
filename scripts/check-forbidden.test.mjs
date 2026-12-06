// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { scan } from './check-forbidden.mjs';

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
  ])('fails %s with its path and line', (_name, path, line) => {
    const found = scan(tree({ [path]: `${clean}\n${line}\n` }));
    expect(found).toHaveLength(1);
    expect(found[0].path).toBe(path);
    expect(found[0].line).toBe(3);
    expect(found[0].text).toMatch(new RegExp(`^${path.replace(/\./g, '\\.')}:3: `));
  });

  it('allows localStorage in src/lib/prefs.ts only', () => {
    expect(scan(tree({ 'src/lib/prefs.ts': "localStorage.setItem('osc.prefs', s);\n" }))).toEqual([]);
    expect(scan(tree({ 'src/lib/prefs.tsx': "localStorage.setItem('osc.prefs', s);\n" }))).toHaveLength(1);
  });

  it('does not count the word console in prose or names', () => {
    const body = "const consoleVersion = '2';\nconst t = 'Use the console. It is fine';\n";
    expect(scan(tree({ 'src/a.ts': body }))).toEqual([]);
  });

  it('skips whole-line comments and test files', () => {
    const body = '// never use sessionStorage here\n/* innerHTML */\n * console.log is banned\n';
    expect(scan(tree({ 'src/a.ts': body, 'src/a.test.ts': 'sessionStorage.clear();\n' }))).toEqual([]);
  });

  it('checks only e2e specs for the e2e rules', () => {
    expect(scan(tree({ 'src/a.ts': 'browser.newPage();\n' }))).toEqual([]);
    expect(scan(tree({ 'e2e/deep/a.spec.ts': 'browser.newPage();\n' }))).toHaveLength(1);
  });

  it('passes the real tree', () => {
    expect(scan(new URL('../', import.meta.url).pathname)).toEqual([]);
  });
});
