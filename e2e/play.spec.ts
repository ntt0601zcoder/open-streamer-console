import type { Locator, Page } from '@playwright/test';
import { expect, go, streams, test } from './fixtures';

/** In-page playback (R-CN9, R-CN20): MSE engines behind a blob: URL, a preview token for a protected stream. */

async function openPlay(page: Page, name: string): Promise<Locator> {
  await go(page, `/streams/${name}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const play = page.getByRole('region', { name: 'Play', exact: true });
  await expect(play).toBeVisible();
  return play;
}

/** Waits until video has played past 1 s (the plan's bar), within 20 s. */
async function playsPastOne(video: Locator): Promise<void> {
  await expect(video).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 20_000 })
    .toBeGreaterThan(1);
}

const src = (video: Locator) => video.evaluate((v: HTMLVideoElement) => v.currentSrc || v.getAttribute('src') || '');

test('the open stream plays over HLS, then over DASH', async ({ page }) => {
  const name = streams.open();
  const play = await openPlay(page, name);
  const video = play.locator(`video[aria-label="Preview of ${name}"]`);

  await play.getByRole('radio', { name: 'HLS (fMP4)' }).check();
  await play.getByRole('button', { name: 'Play', exact: true }).click();
  await playsPastOne(video);
  expect(await src(video)).toMatch(/^blob:/);
  await play.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(video).toHaveCount(0);

  await play.getByRole('radio', { name: 'DASH' }).check();
  await play.getByRole('button', { name: 'Play', exact: true }).click();
  await playsPastOne(video);
  expect(await src(video)).toMatch(/^blob:/);
});

test('the protected stream plays for an editor, from a blob: URL', async ({ page }) => {
  const name = streams.protected();
  const play = await openPlay(page, name);
  await play.getByRole('button', { name: 'Play', exact: true }).click();
  const video = play.locator(`video[aria-label="Preview of ${name}"]`);
  await playsPastOne(video);
  expect(await src(video)).toMatch(/^blob:/);
  // The page shows where the token goes, never the token (noleak checks the rest).
  await expect(play.locator('.play-now code')).toContainText('token=xxxxx');
});

test.describe('as a viewer', () => {
  test.use({ who: 'viewer' });

  test('the protected stream needs a token', async ({ page }) => {
    const play = await openPlay(page, streams.protected());
    await expect(
      play.getByText('This stream needs a play token. An editor or a token user can mint one.'),
    ).toBeVisible();
    await expect(play.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
  });
});
