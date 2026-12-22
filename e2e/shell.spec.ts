import AxeBuilder from '@axe-core/playwright';
import { consoleUrl, expect, signIn, test } from './fixtures';

/**
 * The shell (R-CN15 as amended 2026-12-14): Tabler's two-row top bar. At a
 * phone's width it keeps the server and the user in view and folds the main
 * navigation behind the Navigation toggler; a dark system sees no light
 * page before the script runs; the skip link appears only when focused.
 */

test.describe('signed in by the test', () => {
  test.use({ who: 'none' });

  test('at 375 px the top bar shows the server and the user and does not overflow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, 'editor');
    await expect(page.locator('.slate-name')).toBeVisible();
    await expect(page.locator('.slate-username')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

    const toggler = page.getByRole('button', { name: 'Navigation' });
    const main = page.getByRole('navigation', { name: 'Main' });
    await expect(toggler).toBeVisible();
    await expect(main).toBeHidden();
    await toggler.click();
    await expect(main).toBeVisible();
    await expect(toggler).toHaveAttribute('aria-expanded', 'true');
    await main.getByRole('link', { name: 'Streams' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Streams' })).toBeVisible();
    await expect(main).toBeHidden();
    await expect(toggler).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });

  test('before the script runs, a dark system gets a dark page', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.route('**/assets/index-*.js', (r) => r.abort());
    await page.goto(consoleUrl());
    const looks = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      return {
        bg: s.backgroundColor,
        scheme: s.colorScheme,
        attr: document.documentElement.hasAttribute('data-bs-theme'),
      };
    });
    // The script never ran: no theme attribute, only the pre-JS rule.
    expect(looks.attr).toBe(false);
    expect(looks.bg).not.toBe('rgb(255, 255, 255)');
    // Painted, not left transparent over the canvas.
    expect(looks.bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(looks.scheme).toBe('dark');
  });
});

test('the skip link is hidden until focused, then shown at the top', async ({ page }) => {
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeAttached();
  const before = await skip.boundingBox();
  expect(before === null || (before.width <= 1 && before.height <= 1)).toBe(true);

  // Focus to the start of the page, then one Tab.
  await page.evaluate(() => {
    // <html> takes focus (out of the tab order), so the next Tab starts at the top of the document.
    document.documentElement.tabIndex = -1;
    document.documentElement.focus();
  });
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  const after = await skip.boundingBox();
  const vp = page.viewportSize();
  expect(after).not.toBeNull();
  expect(vp).not.toBeNull();
  if (after === null || vp === null) return;
  expect(after.width).toBeGreaterThan(1);
  expect(after.height).toBeGreaterThan(1);
  expect(after.x).toBeGreaterThanOrEqual(0);
  expect(after.y).toBeGreaterThanOrEqual(0);
  expect(after.x + after.width).toBeLessThanOrEqual(vp.width);
  expect(after.y + after.height).toBeLessThanOrEqual(vp.height);
});

for (const colorScheme of ['light', 'dark'] as const)
  test(`the skip link, focused and under the pointer, reads at AA (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await skip.focus();
    await skip.hover();
    await skip.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const { violations, passes } = await new AxeBuilder({ page })
      .include('.skip-link')
      .withRules(['color-contrast'])
      .analyze();
    expect(violations.flatMap((v) => v.nodes.map((n) => n.failureSummary))).toEqual([]);
    expect(passes.length, 'axe measured the text').toBeGreaterThan(0);
  });

test("the user menu's listener line is a sentence, not upper-cased, with mono ports", async ({ page }) => {
  await page.getByRole('button', { name: /^User menu/ }).click();
  const line = page.locator('.menu-listeners');
  await expect(line).toBeVisible();
  const looks = await line.evaluate((el) => ({
    transform: getComputedStyle(el).textTransform,
    spacing: getComputedStyle(el).letterSpacing,
    mono: [...el.querySelectorAll('.mono')].map((m) => getComputedStyle(m).fontFamily),
  }));
  // Tabler's .dropdown-header upper-cases its text and spaces its letters.
  expect(looks.transform).toBe('none');
  expect(looks.spacing).toBe('normal');
  expect(looks.mono.length).toBeGreaterThan(0);
  for (const f of looks.mono) expect(f).toContain('JetBrains Mono');
});

test("the user menu's version lines keep the versions as written, not upper-cased", async ({ page }) => {
  await page.getByRole('button', { name: /^User menu/ }).click();
  const lines = page.locator('.menu-version');
  await expect(lines).toHaveCount(2);
  for (const el of await lines.all()) {
    await expect(el).toBeVisible();
    const looks = await el.evaluate((e) => ({
      transform: getComputedStyle(e).textTransform,
      spacing: getComputedStyle(e).letterSpacing,
    }));
    expect(looks.transform).toBe('none');
    expect(looks.spacing).toBe('normal');
  }
});
