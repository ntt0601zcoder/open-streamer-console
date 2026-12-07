import { expect, go, streams, test } from './fixtures';

/** The DVR timeline (R-CN13): the protected stream records for 1 h; its ranges show and play. */
test('a range shows within 30 s, and Play from start plays', async ({ page }) => {
  const name = streams.protected();
  await go(page, `/dvr/${name}`);
  await expect(page.getByRole('heading', { level: 1, name: `${name} DVR` })).toBeVisible();
  const ranges = page.getByRole('table', { name: 'Recorded ranges, newest first' });
  const play = ranges.getByRole('button', { name: /^Play from start of the range at / }).first();
  await expect(play).toBeVisible({ timeout: 30_000 });
  await play.click();
  const video = page.locator(`video[aria-label^="Recording of ${name} from "]`);
  await expect(video).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 20_000 })
    .toBeGreaterThan(1);
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentSrc)).toMatch(/^blob:/);
});

/** The stream page links to its DVR page when the stream records, for any role that may see it. */
test.describe('as a viewer', () => {
  test.use({ who: 'viewer' });

  test("the stream page's DVR link opens the DVR page", async ({ page }) => {
    const name = streams.protected();
    await go(page, `/streams/${name}`);
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await page.getByRole('link', { name: 'DVR', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#/dvr/${name}$`));
    await expect(page.getByRole('heading', { level: 1, name: `${name} DVR` })).toBeVisible();
  });
});
