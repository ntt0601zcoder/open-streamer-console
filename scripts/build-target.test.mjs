// @vitest-environment node
import { describe, expect, it } from 'vitest';
import config, { BUILD_TARGET } from '../vite.config.ts';

// Tabler's CSS needs color-mix(), relative colours and :has() (2026-12-14).
describe('the build target', () => {
  it('the browser floor is Chrome/Edge 119, Firefox 128 and Safari 16.4', () => {
    expect(BUILD_TARGET).toEqual(['es2022', 'chrome119', 'edge119', 'firefox128', 'safari16.4']);
    expect(config.build.target).toBe(BUILD_TARGET);
    // cssTarget is unset, so it follows build.target and lightningcss lowers what the floor lacks.
    expect(config.build.cssTarget).toBeUndefined();
  });
});
