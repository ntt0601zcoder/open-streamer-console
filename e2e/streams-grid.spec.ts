import type { Locator, Page } from '@playwright/test';
import { expect, go, streams, test } from './fixtures';

/**
 * The Streams grid (2026-12-20; v1 inventory item 4): a List / Grid switch
 * kept in the URL, a card per stream, and an open stream that plays live,
 * muted, in its card while pointed at or focused. A protected stream never
 * plays there and no token is asked for. With reduced motion, or on a
 * touch screen, only the card's Preview button plays it.
 *
 * Previews open media sessions on the open stream only, as play.spec does;
 * sessions.spec filters on the kick stream, which no card here plays.
 */

const card = (page: Page, name: string): Locator => page.locator(`.stream-card[data-name="${name}"]`);

/** The card of name once its first status read shows it running. */
async function runningCard(page: Page, name: string): Promise<Locator> {
  await go(page, '/streams?view=grid');
  const c = card(page, name);
  await expect(c.locator('.lamp')).toContainText('running', { timeout: 30_000 });
  return c;
}

/** Waits until the card's preview has played past half a second, muted, from a MediaSource. */
async function previewPlays(c: Locator, name: string): Promise<void> {
  const video = c.locator(`video[aria-label="Live preview of ${name}"]`);
  await expect(video).toBeAttached();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 20_000 })
    .toBeGreaterThan(0.5);
  expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentSrc)).toMatch(/^blob:/);
  await expect(video).toBeVisible();
}

test('List / Grid: the grid is kept in the URL, a card per stream, the counts in the header', async ({ page }) => {
  await go(page, '/streams');
  await expect(page.getByRole('table', { name: 'Streams' })).toBeVisible();
  await page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'Grid' }).click();
  await expect(page).toHaveURL(/#\/streams\?view=grid$/);
  await expect(page.getByRole('list', { name: 'Streams' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Streams' })).toHaveCount(0);
  const open = card(page, streams.open());
  await expect(open.getByRole('link', { name: streams.open(), exact: true })).toBeVisible();
  await expect(open.getByRole('link', { name: `Edit ${streams.open()}` })).toBeVisible();
  const counts = page.getByRole('list', { name: 'Stream counts' });
  await expect(counts.getByRole('listitem')).toHaveCount(3);
  await expect(counts).toContainText('running');
  await expect(counts).toContainText('total');

  // Back to the list: the URL says so.
  await page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'List' }).click();
  await expect(page).toHaveURL(/#\/streams\?view=list$/);
  await expect(page.getByRole('table', { name: 'Streams' })).toBeVisible();
});

test('pointing at the open stream plays it live and muted in its card; leaving stops it', async ({ page }) => {
  const name = streams.open();
  const c = await runningCard(page, name);
  await c.locator('.stream-card-media').hover();
  await previewPlays(c, name);
  await expect(c).toHaveAttribute('data-previewing', '');
  // Away from every card: the page's header.
  await page.getByRole('heading', { level: 1, name: 'Streams' }).hover();
  await expect(c.locator('video')).toHaveCount(0);
  await expect(c).not.toHaveAttribute('data-previewing', '');
});

test('keyboard focus in the open card plays it; focus leaving the card stops it', async ({ page }) => {
  const name = streams.open();
  const c = await runningCard(page, name);
  await c.getByRole('link', { name, exact: true }).focus();
  await previewPlays(c, name);
  await page.getByRole('searchbox', { name: 'Filter streams' }).focus();
  await expect(c.locator('video')).toHaveCount(0);
});

test('the protected stream never plays in the grid, and no token is asked for', async ({ page }) => {
  const name = streams.protected();
  let mints = 0;
  let media = 0;
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (r.method() === 'POST' && u.pathname.endsWith('/token')) mints++;
    if (u.pathname.startsWith('/live/') || u.searchParams.has('token')) media++;
  });
  await go(page, '/streams?view=grid');
  const c = card(page, name);
  await expect(c.getByText('Needs a token')).toBeVisible({ timeout: 30_000 });
  await c.locator('.stream-card-media').hover();
  await page.waitForTimeout(1_000);
  await c.getByRole('link', { name, exact: true }).focus();
  await page.waitForTimeout(1_000);
  await expect(c.locator('video')).toHaveCount(0);
  await expect(c.getByRole('button', { name: `Preview ${name}` })).toHaveCount(0);
  expect(mints).toBe(0);
  expect(media).toBe(0);
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('pointing plays nothing; Preview plays the open stream, and pressed again stops it', async ({ page }) => {
    const name = streams.open();
    const c = await runningCard(page, name);
    await c.locator('.stream-card-media').hover();
    await page.waitForTimeout(1_000);
    await expect(c.locator('video')).toHaveCount(0);
    const preview = c.getByRole('button', { name: `Preview ${name}` });
    await expect(preview).toHaveAttribute('aria-pressed', 'false');
    await preview.click();
    await expect(preview).toHaveAttribute('aria-pressed', 'true');
    await previewPlays(c, name);
    await preview.click();
    await expect(c.locator('video')).toHaveCount(0);
  });
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });

  test('a tap on Preview plays the open stream; a tap on its name still opens it', async ({ page }) => {
    const name = streams.open();
    const c = await runningCard(page, name);
    const preview = c.getByRole('button', { name: `Preview ${name}` });
    await preview.tap();
    await previewPlays(c, name);
    await preview.tap();
    await expect(c.locator('video')).toHaveCount(0);
    await c.getByRole('link', { name, exact: true }).tap();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  });
});
