import type { FullConfig, Reporter, Suite } from '@playwright/test/reporter';

/**
 * Fails a run in which a test skipped or did not run, and names each one.
 * playwright.config.ts adds it with OSC_E2E_NO_SKIP=1: CI's e2e-ladder job
 * exists to run the ladder specs, so a skip there checks nothing.
 */
export default class NoSkipReporter implements Reporter {
  private suite: Suite | undefined;

  onBegin(_config: FullConfig, suite: Suite) {
    this.suite = suite;
  }

  async onEnd(): Promise<{ status: 'failed' } | undefined> {
    const skipped = (this.suite?.allTests() ?? []).filter((t) => t.outcome() === 'skipped');
    if (skipped.length === 0) return undefined;
    const names = skipped.map((t) => `  ${t.titlePath().filter(Boolean).join(' › ')}\n`).join('');
    const count = `${skipped.length} ${skipped.length === 1 ? 'test' : 'tests'} skipped`;
    process.stderr.write(`\n${count}, and OSC_E2E_NO_SKIP allows none:\n${names}`);
    return { status: 'failed' };
  }

  printsToStdio() {
    return false;
  }
}
