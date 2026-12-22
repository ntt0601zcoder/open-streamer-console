import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFile } from './envfile';

/**
 * With OSC_E2E_MODE=standalone and no OSC_E2E_SERVER_URL (CI's e2e jobs),
 * starts e2e/harness and loads the env contract it writes; the returned
 * teardown stops it and fails the run if the harness's own checks fail (a
 * sentinel in a process's output, a secret dropped from the config). In
 * every other case the variables are already set, and nothing is started.
 *
 * The harness gets its inputs from:
 * - OSC_E2E_HARNESS: a built harness binary (default: go build ./e2e/harness);
 * - OSC_E2E_SERVER_BIN, OSC_E2E_OSCONSOLE_BIN: the binaries it starts;
 * - OSC_E2E_FIXTURES: the server's testdata/fixtures directory, in its
 *   checkout: the API document there says whether the harness writes the
 *   v2.0.1 fixtures (hasPolicies);
 * - OSC_E2E_TRANSCODER_BIN (optional): that server's ostranscoder, in its
 *   bundle, for the ladder streams (CI's e2e-ladder job).
 */
export default async function globalSetup(): Promise<(() => Promise<void>) | undefined> {
  if (process.env.OSC_E2E_MODE !== 'standalone' || (process.env.OSC_E2E_SERVER_URL ?? '') !== '') return undefined;

  const need = (k: string) => {
    const v = process.env[k];
    if (v === undefined || v === '') throw new Error(`e2e: globalSetup starts the harness and needs ${k}`);
    return v;
  };
  const serverBin = need('OSC_E2E_SERVER_BIN');
  const consoleBin = need('OSC_E2E_OSCONSOLE_BIN');
  const fixtures = need('OSC_E2E_FIXTURES');
  const transcoder = process.env.OSC_E2E_TRANSCODER_BIN ?? '';
  const v201 = hasPolicies(fixtures);
  if (transcoder !== '' && !v201) throw new Error('e2e: OSC_E2E_TRANSCODER_BIN needs a v2.0.1 server');

  const dir = resolve('.e2e-bin');
  mkdirSync(dir, { recursive: true });
  let harness = process.env.OSC_E2E_HARNESS ?? '';
  if (harness === '') {
    harness = resolve(dir, 'harness');
    execFileSync('go', ['build', '-o', harness, './e2e/harness'], { stdio: 'inherit' });
  }
  const out = resolve(dir, 'e2e-env.json');
  rmSync(out, { force: true });

  const child = spawn(
    harness,
    [
      ...['-server-bin', serverBin, '-osconsole-bin', consoleBin, '-fixtures', fixtures, '-out', out],
      ...(v201 ? ['-v201'] : []),
      ...(transcoder === '' ? [] : ['-transcoder-bin', transcoder]),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  // The harness prints only its own lines (never a child's output, a path or a secret).
  let log = '';
  child.stdout?.on('data', (b: Buffer) => {
    log += b.toString();
  });
  child.stderr?.on('data', (b: Buffer) => {
    log += b.toString();
  });
  const exited = new Promise<number>((done) => child.on('exit', (code, sig) => done(code ?? (sig === null ? 1 : 128))));

  await waitReady(child, out, () => log);
  try {
    loadEnvFile(out);
  } catch (err) {
    // No run follows, so no teardown would stop the harness.
    child.kill('SIGTERM');
    await exited;
    rmSync(out, { force: true });
    throw err;
  }
  // Workers evaluate the config again; they load the same file.
  process.env.OSC_E2E_ENV_FILE = out;

  return async () => {
    child.kill('SIGTERM');
    const code = await exited;
    // The file holds every test password; its server is gone.
    rmSync(out, { force: true });
    if (code !== 0) throw new Error(`e2e: the harness failed its checks at stop (exit ${code}):\n${log}`);
  };
}

/** Whether the server checkout that holds fixtures has the playback policies, as scripts/e2e-local.sh tells a v2.0.1 server. */
function hasPolicies(fixtures: string): boolean {
  const doc = resolve(fixtures, '../../internal/api/openapi.json');
  if (!existsSync(doc))
    throw new Error('e2e: the server checkout of OSC_E2E_FIXTURES has no internal/api/openapi.json');
  return readFileSync(doc, 'utf8').includes('"/api/v1/policies"');
}

/** Resolves once out exists; rejects if the harness exits first or takes over 90 s. */
async function waitReady(child: ChildProcess, out: string, log: () => string): Promise<void> {
  const deadline = Date.now() + 90_000;
  while (!existsSync(out)) {
    if (child.exitCode !== null) throw new Error(`e2e: the harness stopped before it was ready:\n${log()}`);
    if (Date.now() > deadline) {
      child.kill('SIGTERM');
      throw new Error('e2e: the harness was not ready within 90 s');
    }
    await new Promise((r) => setTimeout(r, 200));
  }
}
