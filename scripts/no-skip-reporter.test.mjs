// @vitest-environment node
// The reporter that fails an e2e run in which a test skipped (CI's e2e-ladder job).
import { describe, expect, it, vi } from 'vitest';
import NoSkipReporter from '../e2e/no-skip-reporter.ts';

const suite = (...outcomes) => ({
  allTests: () =>
    outcomes.map((o, i) => ({ outcome: () => o, titlePath: () => ['', 'main', 'a.spec.ts', `test ${i}`] })),
});

async function run(...outcomes) {
  const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const reporter = new NoSkipReporter();
  reporter.onBegin({}, suite(...outcomes));
  return { result: await reporter.onEnd(), out: write.mock.calls.join('') };
}

describe('no-skip-reporter', () => {
  it('leaves a run without a skip as it is', async () => {
    expect(await run('expected', 'unexpected', 'flaky')).toEqual({ result: undefined, out: '' });
  });
  it('fails a run with a skip and names each skipped test', async () => {
    const { result, out } = await run('expected', 'skipped', 'skipped');
    expect(result).toEqual({ status: 'failed' });
    expect(out).toContain('2 tests skipped, and OSC_E2E_NO_SKIP allows none');
    expect(out).toContain('main › a.spec.ts › test 1\n');
    expect(out).toContain('main › a.spec.ts › test 2\n');
    expect(out).not.toContain('test 0');
  });
});
