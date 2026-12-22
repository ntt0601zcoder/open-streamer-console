import type { Locator, Page } from '@playwright/test';
import { expect, go, LADDER, soleCard, streams, test } from './fixtures';

/**
 * In-page playback (R-CN9, R-CN20, issue open-streamer#61): the player at
 * the top of a stream's page, MSE engines behind a blob: URL, a live bar
 * with no seeking, and a preview token for a protected stream minted only
 * on an editor's click.
 *
 * The player is always on, so this spec, a11y.spec and streams.spec open
 * media sessions on the open stream (on load) and the protected one (after
 * Play preview). sessions.spec filters on the kick stream, which no page
 * plays, so no session count of it changes.
 */

const PREVIEW = 'Play preview (mints a 15-min token)';
/** mpegts.js' Log tags: a console message holding one means its logging is on. */
const MPEGTS_LOG = /mpegts|TSDemuxer|MSEController|Transmux|IOController|MediaInfo/;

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

/** It plays from a MediaSource, with the live bar: no browser controls and nothing to seek with. */
async function playsLive(play: Locator, video: Locator): Promise<void> {
  await playsPastOne(video);
  expect(await src(video)).toMatch(/^blob:/);
  await expect(video).not.toHaveAttribute('controls');
  await expect(play.getByRole('slider')).toHaveCount(0);
  await expect(play.getByText('Live', { exact: true })).toBeVisible();
  // Playing, it says nothing about connecting, and nothing went wrong.
  await expect(play.getByText(/^(Connecting|Reconnecting)…$/)).toHaveCount(0);
  await expect(play.getByText("Couldn't play")).toHaveCount(0);
}

test('the open stream plays at once over HLS (fMP4), then over DASH and HTTP-TS, from blob: URLs', async ({
  page,
  otherEditor,
}) => {
  const name = streams.open();
  const play = await openPlay(page, name);
  const video = play.locator(`video[aria-label="Preview of ${name}"]`);

  // No Play click: an open stream starts on its own, muted.
  await expect(play.getByRole('radio', { name: 'HLS (fMP4)' })).toBeChecked();
  await playsLive(play, video);
  expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  await expect(play.getByRole('button', { name: 'Unmute' })).toBeVisible();

  await play.getByRole('radio', { name: 'DASH' }).click();
  await playsLive(play, video);

  const resolved = await otherEditor.get(`/api/v1/streams/${name}/resolved`);
  if (resolved.data.outputs?.httpts !== true) {
    test.info().annotations.push({ type: 'skip', description: "HTTP-TS: the runner's open stream does not serve it" });
    return;
  }
  const messages: string[] = [];
  page.on('console', (m) => messages.push(m.text()));
  await play.getByRole('radio', { name: 'HTTP-TS' }).click();
  await playsLive(play, video);
  await expect(play.locator('.play-now code')).toContainText('/stream.ts');
  // mpegts.js stays quiet. The texts are compared, never printed.
  expect(messages.filter((t) => MPEGTS_LOG.test(t)).length).toBe(0);
});

test('DASH goes on past the segments of its first manifest, and reads it again', async ({ page }) => {
  test.setTimeout(90_000);
  const name = streams.open();
  let reads = 0;
  page.on('response', (r) => {
    if (new URL(r.url()).pathname === `/live/${name}/cmaf/index.mpd` && r.ok()) reads++;
  });
  const play = await openPlay(page, name);
  await play.getByRole('radio', { name: 'DASH' }).click();
  const video = play.locator(`video[aria-label="Preview of ${name}"]`);
  await playsLive(play, video);
  const at = () => video.evaluate((v: HTMLVideoElement) => v.currentTime);
  const from = await at();
  // The first manifest lists 12 s, of which about 6 are ahead of the player.
  await expect.poll(at, { timeout: 40_000 }).toBeGreaterThan(from + 15);
  expect(reads).toBeGreaterThan(2);
  await expect(play.getByRole('button', { name: 'Go live' })).toHaveCount(0);
});

test('the protected stream plays for an editor after one click, from a blob: URL', async ({ page }) => {
  const name = streams.protected();
  let mints = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/token')) mints++;
  });
  const play = await openPlay(page, name);
  const button = play.getByRole('button', { name: PREVIEW });
  await expect(button).toBeVisible();
  await expect(play.locator('video')).toHaveCount(0);
  expect(mints).toBe(0);

  await button.click();
  const video = play.locator(`video[aria-label="Preview of ${name}"]`);
  await playsLive(play, video);
  // The page shows where the token goes, never the token (noleak checks the rest).
  await expect(play.locator('.play-now code')).toContainText('token=xxxxx');
  expect(mints).toBe(1);

  // Another protocol in the same visit reuses the token.
  await play.getByRole('radio', { name: 'HLS (TS)' }).click();
  await playsPastOne(video);
  expect(await src(video)).toMatch(/^blob:/);
  expect(mints).toBe(1);
});

test.describe('as a viewer', () => {
  test.use({ who: 'viewer' });

  test('the protected stream needs a token', async ({ page }) => {
    const play = await openPlay(page, streams.protected());
    await expect(
      play.getByText('This stream needs a play token. An editor or a token user can mint one.'),
    ).toBeVisible();
    await expect(play.getByRole('button', { name: PREVIEW })).toHaveCount(0);
    await expect(play.locator('video')).toHaveCount(0);
  });
});

/**
 * Codec-aware playback (Task 15) of the stream whose first rung is H.265
 * and second H.264. What is right depends on the browser, so each test asks
 * it first; Playwright's Chromium in the pinned image has no H.265.
 */
test.describe('an H.265 rung over an H.264 one', { tag: LADDER }, () => {
  const decodesHevc = (page: Page) =>
    page.evaluate(() => MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L93.B0"'));

  test('osc-hevc offers what its rungs allow', async ({ page }) => {
    test.setTimeout(150_000);
    const name = streams.hevc();
    const plays = await decodesHevc(page);
    const play = await openPlay(page, name);
    const protocols = play.getByRole('radiogroup', { name: 'Protocol' });
    const tab = (label: string) => protocols.getByRole('radio', { name: label, exact: true });
    await expect(tab('HLS (fMP4)')).toBeChecked();
    await expect(tab('DASH')).toBeVisible();
    // The rungs' codecs come once the transcoder has measured them; HLS (TS) goes then.
    await expect(tab('HLS (TS)')).toHaveCount(0, { timeout: 60_000 });
    await expect(tab('HTTP-TS')).toHaveCount(plays ? 1 : 0);

    const video = play.locator(`video[aria-label="Preview of ${name}"]`);
    await playsLive(play, video);
    // Without H.265 the engine picks the other rung of the master.
    if (!plays) expect(await video.evaluate((v: HTMLVideoElement) => v.videoHeight)).toBe(360);
  });

  test("osc-hevc's grid card previews a playable kind", async ({ page }) => {
    test.setTimeout(150_000);
    const name = streams.hevc();
    const plays = await decodesHevc(page);
    const asked: string[] = [];
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith(`/live/${name}`)) asked.push(path);
    });
    await go(page, '/streams?view=grid');
    const card = await soleCard(page, name);
    await expect(card.locator('.lamp')).toContainText('running', { timeout: 60_000 });
    // The ladder's chip comes with the rungs, whose codecs decide what plays.
    await expect(card.locator('.stream-card-chips')).toContainText('540p', { timeout: 60_000 });
    await card.locator('.stream-card-media').hover();
    const video = card.locator(`video[aria-label="Live preview of ${name}"]`);
    await playsPastOne(video);
    expect(await src(video)).toMatch(/^blob:/);
    const ts = asked.filter((p) => p === `/live/${name}/stream.ts`).length;
    if (plays) expect(ts).toBeGreaterThan(0);
    else {
      expect(ts).toBe(0);
      expect(asked).toContain(`/live/${name}/cmaf/master.m3u8`);
    }
  });
});
