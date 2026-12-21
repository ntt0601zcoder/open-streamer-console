import type { Locator, Page } from '@playwright/test';
import { expect, go, type OtherEditor, soleCard, streams, test } from './fixtures';

/**
 * The Streams grid (2026-12-20; v1 inventory item 4): a List / Grid switch
 * kept in the URL, a card per stream, and an open stream that plays live,
 * muted, in its card while pointed at or while focus rests in it (a Tab
 * pass opens no media). A protected stream never
 * plays there and no token is asked for. With reduced motion, or on a
 * touch screen, only the card's Preview button plays it.
 *
 * Previews open media sessions on the open stream only, as play.spec does;
 * sessions.spec filters on the kick stream, which no card here plays.
 */

const card = (page: Page, name: string): Locator => page.locator(`.stream-card[data-name="${name}"]`);

/**
 * The card of name, in the grid filtered to it alone (soleCard: no other
 * spec's stream can move it from under the pointer or off screen), once
 * its first status read shows it running.
 */
async function runningCard(page: Page, name: string): Promise<Locator> {
  await go(page, '/streams?view=grid');
  const c = await soleCard(page, name);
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
  await expect(open.locator('.stream-card-viewers')).toHaveText(/^\d+ viewers?$/);
  const counts = page.getByRole('list', { name: 'Stream counts' });
  await expect(counts.getByRole('listitem')).toHaveCount(3);
  await expect(counts).toContainText('running');
  await expect(counts).toContainText('total');

  // Back to the list: the URL says so.
  await page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'List' }).click();
  await expect(page).toHaveURL(/#\/streams\?view=list$/);
  await expect(page.getByRole('table', { name: 'Streams' })).toBeVisible();
});

/** The ids of the open HTTP-TS viewer sessions of name, as the server lists them. */
async function httptsSessions(other: OtherEditor, name: string): Promise<string[]> {
  const doc = (await other.get(`/api/v1/sessions?stream=${name}&output=httpts`)).data as {
    sessions: { id: string }[];
  };
  return doc.sessions.map((s) => s.id);
}

test('pointing at the open stream plays it live and muted in its card; leaving stops it', async ({
  page,
  otherEditor,
}) => {
  const name = streams.open();
  const c = await runningCard(page, name);
  // Other specs play the same stream meanwhile: the card's sessions are the ones that are new after it plays.
  const before = new Set(await httptsSessions(otherEditor, name));
  await c.locator('.stream-card-media').hover();
  await previewPlays(c, name);
  await expect(c).toHaveAttribute('data-previewing', '');
  const mine = (await httptsSessions(otherEditor, name)).filter((id) => !before.has(id));
  expect(mine.length, 'the preview is a viewer session').toBeGreaterThan(0);
  // Away from every card: the page's header.
  await page.getByRole('heading', { level: 1, name: 'Streams' }).hover();
  await expect(c.locator('video')).toHaveCount(0);
  await expect(c).not.toHaveAttribute('data-previewing', '');
  // Stopping the preview ends its session on the server.
  await expect
    .poll(async () => (await httptsSessions(otherEditor, name)).filter((id) => mine.includes(id)), {
      timeout: 10_000,
    })
    .toEqual([]);
});

test('keyboard focus in the open card plays it; focus leaving the card stops it', async ({ page }) => {
  const name = streams.open();
  const c = await runningCard(page, name);
  await c.getByRole('link', { name, exact: true }).focus();
  await previewPlays(c, name);
  await page.getByRole('searchbox', { name: 'Filter streams' }).focus();
  await expect(c.locator('video')).toHaveCount(0);
});

test('a Tab pass across the cards opens no media: focus has to rest in a card first', async ({ page }) => {
  // The whole grid, unfiltered: the pass crosses every card. Nothing here points at a card.
  await go(page, '/streams?view=grid');
  const c = card(page, streams.open());
  await expect(c.locator('.lamp')).toContainText('running', { timeout: 30_000 });
  // A session exists only once media is asked for: no /live/ request, no session.
  let media = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/live/')) media++;
  });
  await page.getByRole('searchbox', { name: 'Filter streams' }).focus();
  // State, Kind and the View switch, then every link of every card, a key every 150 ms.
  const stops = 3 + (await page.locator('.stream-card a').count());
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);
  }
  await page.getByRole('searchbox', { name: 'Filter streams' }).focus();
  await page.waitForTimeout(1_500);
  await expect(page.locator('.stream-card video')).toHaveCount(0);
  await expect(c).not.toHaveAttribute('data-previewing', '');
  expect(media).toBe(0);
});

test('switching the view keeps the focus on the View switch, by arrow keys and by click', async ({ page }) => {
  await go(page, '/streams?view=list');
  const view = page.getByRole('radiogroup', { name: 'View' });
  await expect(page.getByRole('table', { name: 'Streams' })).toBeVisible();
  await view.getByRole('radio', { name: 'List' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('list', { name: 'Streams' })).toBeVisible();
  await expect(view.getByRole('radio', { name: 'Grid' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('table', { name: 'Streams' })).toBeVisible();
  await expect(view.getByRole('radio', { name: 'List' })).toBeFocused();
  await view.getByRole('radio', { name: 'Grid' }).click();
  await expect(page.getByRole('list', { name: 'Streams' })).toBeVisible();
  await expect(view.getByRole('radio', { name: 'Grid' })).toBeFocused();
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
  // Filtered to it: in the whole grid a stream made or deleted meanwhile could put the open card under the pointer.
  const c = await soleCard(page, name);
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
