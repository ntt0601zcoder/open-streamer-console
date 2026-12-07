// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkRole } from './node-role.mjs';

const script = fileURLToPath(new URL('./node-role.mjs', import.meta.url));
const major = process.versions.node.split('.')[0];
let dirs = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

function run(nvmrc, role) {
  const cwd = mkdtempSync(join(tmpdir(), 'osc-node-role-'));
  dirs.push(cwd);
  writeFileSync(join(cwd, '.nvmrc'), nvmrc);
  return spawnSync(process.execPath, [script, role], { cwd, encoding: 'utf8' });
}

describe('node-role', () => {
  it("refuses the build role under another Node major than .nvmrc's", () => {
    expect(checkRole('build', '26.1.0', '24.22.3\n')).toContain('build with Node 24 (.nvmrc)');
    expect(checkRole('build', '22.12.0', 'v24.22.3')).toContain('build with Node 24 (.nvmrc)');
  });

  it("accepts the build role under .nvmrc's major", () => {
    expect(checkRole('build', '24.1.0', '24.22.3\n')).toBeNull();
  });

  it('accepts the e2e role under any Node', () => {
    expect(checkRole('e2e', '26.1.0', '24.22.3\n')).toBeNull();
  });

  it('refuses an unknown role and an unreadable .nvmrc', () => {
    expect(checkRole('deploy', '24.1.0', '24.22.3')).toContain('unknown role');
    expect(checkRole('build', '24.1.0', 'lts/*')).toContain('.nvmrc');
  });

  it('exits 1 from the command line under another major', () => {
    const other = String(Number(major) + 1);
    const r = run(`${other}.0.0\n`, 'build');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`build with Node ${other} (.nvmrc)`);
  });

  it('exits 0 from the command line under the same major', () => {
    const r = run(`${major}.0.0\n`, 'build');
    expect(r.status).toBe(0);
    expect(r.stderr).toBe('');
  });

  it('exits 2 on a bad role', () => {
    expect(run(`${major}.0.0\n`, 'nope').status).toBe(2);
  });
});
