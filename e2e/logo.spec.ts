import type { Locator, Page } from '@playwright/test';
import { consoleUrl, expect, signIn, test } from './fixtures';

/**
 * The logo (2026-12-25): the mark on the sign-in page and in the top bar is
 * an image that loads, in the theme on screen, and the tab's icons are files
 * of the site. The suite runs at / (osconsole) and at /console/ (the
 * server's smoke test), so a path that holds at one root only fails here.
 */
test.use({ who: 'none' });

/** The requests of the page's own origin that failed or were refused. */
function watch(page: Page): string[] {
  const origin = new URL(consoleUrl()).origin;
  const failed: string[] = [];
  const add = (url: string, why: string) => {
    const u = new URL(url);
    if (u.origin === origin && /\/assets\//.test(u.pathname)) failed.push(`${u.pathname}: ${why}`);
  };
  page.on('requestfailed', (r) => add(r.url(), 'failed'));
  page.on('response', (r) => {
    if (r.status() >= 400) add(r.url(), String(r.status()));
  });
  return failed;
}

async function expectMark(mark: Locator, file: RegExp): Promise<void> {
  await expect(mark).toBeVisible();
  await expect(mark).toHaveAttribute('src', file);
  // Loaded and decoded: a missing file, or one that is no image, has no width.
  await expect.poll(() => mark.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
}

test('the mark loads on the sign-in page and in the top bar', async ({ page }) => {
  const failed = watch(page);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await page.goto(consoleUrl());
  await expectMark(page.locator('.login-brand img.slate-mark'), /mark-animated-light-96-[^/]+\.webp$/);

  await signIn(page, 'viewer');
  const mark = page.locator('.slate-brand img.slate-mark');
  await expectMark(mark, /mark-animated-light-96-[^/]+\.webp$/);
  // The theme on screen, not the system's: the switch changes the file.
  await page.getByRole('button', { name: /dark/i }).click();
  await expectMark(mark, /mark-animated-dark-96-[^/]+\.webp$/);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expectMark(mark, /mark-small-dark-[^/]+\.svg$/);
  expect(failed).toEqual([]);
});

test("the tab's icons are files of the site", async ({ page }) => {
  await page.goto(consoleUrl());
  const icons = page.locator('link[rel="icon"], link[rel="apple-touch-icon"]');
  await expect(icons).toHaveCount(3);
  const got = await icons.evaluateAll((links) =>
    Promise.all(
      links.map(async (l) => {
        const res = await fetch((l as HTMLLinkElement).href);
        return {
          relative: /^\.\//.test(l.getAttribute('href') ?? ''),
          ok: res.ok,
          type: res.headers.get('Content-Type'),
        };
      }),
    ),
  );
  expect(got).toEqual([
    { relative: true, ok: true, type: 'image/x-icon' },
    { relative: true, ok: true, type: 'image/svg+xml' },
    { relative: true, ok: true, type: 'image/png' },
  ]);
});
