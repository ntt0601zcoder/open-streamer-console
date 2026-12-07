import { readFileSync } from 'node:fs';

/**
 * Loads the harness's env contract (e2e-env.json, a flat JSON object of
 * strings) into process.env. A variable already set wins, so a caller can
 * override one. Nothing is printed: the file holds every test password.
 */
export function loadEnvFile(path: string | undefined): void {
  if (path === undefined || path === '') return;
  const doc: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error('e2e: the env file is not a JSON object');
  }
  for (const [k, v] of Object.entries(doc as Record<string, unknown>)) {
    if (typeof v !== 'string') throw new Error(`e2e: the env file's ${k} is not a string`);
    if (process.env[k] === undefined) process.env[k] = v;
  }
}
