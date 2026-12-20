import { describe, expect, it, vi } from 'vitest';
import { quietMpegts } from './engines';

/**
 * The real mpegts.js module, not Player.test's fake: jsdom loads its UMD
 * bundle. jsdom has no MediaSource, so createPlayer is not run here; the
 * browser's console is checked by e2e/play.spec.ts.
 */
describe('mpegts.js quiet', () => {
  it('importing the real module and quieting it writes nothing to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const { default: mpegts } = await import('mpegts.js');
    quietMpegts(mpegts);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it('quietMpegts turns every level off on the real module and keeps its tag', async () => {
    const { default: mpegts } = await import('mpegts.js');
    // The module is shared by the file's tests: put its levels back on first.
    mpegts.LoggingControl.enableAll = true;
    expect(mpegts.LoggingControl.getConfig().enableError).toBe(true);
    quietMpegts(mpegts);
    const config = mpegts.LoggingControl.getConfig() as unknown as Record<string, unknown>;
    const levels = Object.keys(config).filter((k) => k.startsWith('enable'));
    expect(levels).toEqual(expect.arrayContaining(['enableError', 'enableWarn', 'enableInfo', 'enableDebug']));
    for (const k of levels) expect(config[k], k).toBe(false);
    expect(config.globalTag).toBe('mpegts.js');
  });
});
