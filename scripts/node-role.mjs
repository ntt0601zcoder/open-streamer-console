// node-role: the site is built only by the Node major in .nvmrc (R-CN14,
// I-10). The Playwright image's own Node runs `playwright test` and never
// builds, which is the documented `e2e` exception.
// Usage: node scripts/node-role.mjs build|e2e (from the repo root).
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ROLES = ['build', 'e2e'];

/** Returns why this Node may not take the role, or null when it may. */
export function checkRole(role, nodeVersion, nvmrc) {
  if (!ROLES.includes(role)) return `node-role: unknown role ${JSON.stringify(role)} (build or e2e)`;
  if (role === 'e2e') return null;
  const want = /^v?(\d+)\.\d+\.\d+$/.exec(nvmrc.trim())?.[1];
  if (want === undefined) return 'node-role: .nvmrc does not hold an exact Node version';
  const got = nodeVersion.replace(/^v/, '').split('.')[0];
  if (got === want) return null;
  return `node-role: build with Node ${want} (.nvmrc); this is Node ${got}. Use nvm, or node:<.nvmrc>-bookworm.`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const role = process.argv[2] ?? '';
  if (!ROLES.includes(role)) {
    process.stderr.write(`${checkRole(role, process.versions.node, '')}\n`);
    process.exit(2);
  }
  let nvmrc = '';
  try {
    nvmrc = readFileSync('.nvmrc', 'utf8');
  } catch {
    // An unreadable .nvmrc is reported by checkRole below.
  }
  const err = checkRole(role, process.versions.node, nvmrc);
  if (err !== null) {
    process.stderr.write(`${err}\n`);
    process.exit(1);
  }
}
