import { expect, go, streams, test } from './fixtures';

/**
 * The DVR timeline (R-CN13): the protected stream records for 1 h; its
 * ranges show and play. Nothing mints before the editor's Play preview.
 */
test('a range shows within 30 s, and Play from start plays', async ({ page }) => {
  const name = streams.protected();
  let mints = 0;
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (r.method() === 'POST' && u.pathname.endsWith(`/streams/${encodeURIComponent(name)}/token`)) mints += 1;
  });
  await go(page, `/dvr/${name}`);
  await expect(page.getByRole('heading', { level: 1, name: `${name} DVR` })).toBeVisible();
  const ranges = page.getByRole('table', { name: 'Recorded ranges, newest first' });
  const play = ranges.getByRole('button', { name: /^Play from start of the range at / }).first();
  await expect(play).toBeVisible({ timeout: 30_000 });
  await play.click();
  const preview = page.getByRole('button', { name: 'Play preview (mints a 15-min token)' });
  await expect(preview).toBeVisible();
  expect(mints).toBe(0);
  await preview.click();
  const video = page.locator(`video[aria-label^="Recording of ${name} from "]`);
  await expect(video).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 20_000 })
    .toBeGreaterThan(1);
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentSrc)).toMatch(/^blob:/);
  expect(mints).toBe(1);
});

/**
 * The stream page's DVR tab (issue open-streamer#61): the editor's preview
 * token plays the recording in the page's player, and the timeline bar
 * seeks it. A seek is proved by the playlist request the player then makes
 * (its from=, parsed and never printed) and by where it plays from.
 */
test('the DVR tab plays a recorded range and seeks', async ({ page }) => {
  // Up to a minute of it waits for the recording to grow (the click seek).
  test.setTimeout(150_000);
  const name = streams.protected();
  let mints = 0;
  const froms: number[] = [];
  const playlist = `/dvr/${encodeURIComponent(name)}/index.m3u8`;
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (r.method() === 'POST' && u.pathname.endsWith(`/streams/${encodeURIComponent(name)}/token`)) mints += 1;
    // A range that reaches past the newest recorded media is redirected to its final form, with the same from:
    // that is one request, so a repeat of the last from is not recorded again.
    const from = Number(u.searchParams.get('from'));
    if (u.pathname.endsWith(playlist) && froms[froms.length - 1] !== from) froms.push(from);
  });

  await go(page, `/streams/${name}`);
  const play = page.getByRole('region', { name: 'Play', exact: true });
  await play.getByRole('button', { name: 'Play preview (mints a 15-min token)' }).click();
  await play.getByRole('radio', { name: 'DVR' }).click();
  const slider = play.getByRole('slider', { name: 'Recording position' });
  await expect(slider).toBeVisible({ timeout: 30_000 });

  const video = play.locator(`video[aria-label^="Recording of ${name}"]`);
  const playsPastOne = async (timeout: number) =>
    expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout }).toBeGreaterThan(1);
  await playsPastOne(20_000);
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentSrc)).toMatch(/^blob:/);
  expect(froms).toHaveLength(1);
  const first = froms[0] as number;
  const num = async (attr: string) => Number(await slider.getAttribute(attr));

  // A click seek, a quarter of the way along. The harness's recording is
  // young: wait until the bar spans 52 s, so a quarter lies past the first
  // 12 s, where a seek on a recording that is still growing never lands (and
  // where the first play started).
  await expect
    .poll(async () => (await num('aria-valuemax')) - (await num('aria-valuemin')), { timeout: 75_000 })
    .toBeGreaterThanOrEqual(52);
  const min = await num('aria-valuemin');
  const max = await num('aria-valuemax');
  const t = min + 0.25 * (max - min);
  const box = await slider.boundingBox();
  if (box === null) throw new Error('the slider has no box');
  await slider.click({ position: { x: box.width * 0.25, y: box.height / 2 } });
  await expect.poll(() => froms.length, { timeout: 5_000 }).toBeGreaterThan(1);
  const clicked = froms[froms.length - 1] as number;
  expect(clicked).toBeGreaterThanOrEqual(t - 2);
  expect(clicked).toBeLessThanOrEqual(t + 30);
  expect(clicked).not.toBe(first);
  await playsPastOne(10_000);
  const now1 = await num('aria-valuenow');
  expect(now1).toBeGreaterThanOrEqual(clicked - 10);
  expect(now1).toBeLessThanOrEqual(clicked + 30);
  await expect.poll(() => num('aria-valuenow'), { timeout: 3_500 }).toBeGreaterThanOrEqual(now1 + 1);

  // A key seek: three ArrowLeft presses, 30 s back (or the recording's start;
  // 12 s past it while it records, as retention prunes that end).
  await slider.focus();
  const v = await num('aria-valuenow');
  const m = await num('aria-valuemin');
  const expected = Math.max(v - 30, m);
  const floored = Math.max(v - 30, m + 12);
  const gaps = await slider.locator('[data-kind="gap"]').count();
  const before = froms.length;
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await expect.poll(() => froms.length, { timeout: 5_000 }).toBeGreaterThan(before);
  const keyed = froms[froms.length - 1] as number;
  expect(keyed).toBeGreaterThanOrEqual(expected - 5);
  expect(keyed).toBeLessThanOrEqual(gaps > 0 ? Math.max(v, floored + 5) : floored + 5);

  // Hovering the track shows the time under the mouse, and seeks nothing.
  const seeks = froms.length;
  await slider.hover({ position: { x: box.width * 0.6, y: box.height / 2 } });
  await expect(slider.locator('.dvr-hover')).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(froms.length).toBe(seeks);

  expect(mints).toBe(1);

  // A live tab has no seek bar.
  await play.getByRole('radio', { name: 'HLS (fMP4)' }).click();
  await expect(play.getByText('Live', { exact: true })).toBeVisible();
  await expect(play.getByRole('slider')).toHaveCount(0);
});

/** Library › DVR lists the streams that record, each linking to its DVR page. */
test('the DVR list links to a recording stream', async ({ page }) => {
  const name = streams.protected();
  await go(page, '/dvr');
  await expect(page.getByRole('heading', { level: 1, name: 'DVR' })).toBeVisible();
  const list = page.getByRole('table', { name: 'Streams that record' });
  const link = list.getByRole('link', { name, exact: true });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: `${name} DVR` })).toBeVisible();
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
