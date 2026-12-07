import { expect, go, signIn, streams, test } from './fixtures';

/**
 * The live feed (R-CN12, Task 19), as its own editor, OSC_E2E_EVENTS_EDITOR,
 * so the other workers' editor contexts can never take its feeds. One test
 * writes (the events stream, through otherEditor, which holds no feed).
 */
test.use({ who: 'events' });

const OPEN = 'Live: new events appear at the top.';
const isFeed = (url: string) => new URL(url).pathname === '/api/v1/events';

test.describe('the shared feed', () => {
  // This test signs in itself, so its request listener sees the first page's feed open.
  test.use({ who: 'none' });

  test('an edit shows stream.updated within 5 s, and a second page opens no second feed', async ({
    page,
    otherEditor,
  }) => {
    // The positive control: the same kind of listener sees the first page's /events fetch.
    let firstFeeds = 0;
    page.on('request', (r) => {
      if (isFeed(r.url())) firstFeeds++;
    });
    await signIn(page, 'events');
    await expect.poll(() => firstFeeds, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
    await go(page, '/events');
    await expect(page.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible();
    // The precondition: this page's feed is open, not paused-full.
    await expect(page.getByText(OPEN)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Live updates paused: too many open feeds')).toHaveCount(0);

    const name = streams.events();
    const res = await otherEditor.update(`/api/v1/streams/${name}`, (d) => ({
      ...d,
      audio_language: d.audio_language === 'en' ? 'vi' : 'en',
    }));
    expect(res.status()).toBe(200);
    const table = page.getByRole('table', { name: 'Events, newest first' });
    const updated = table.locator('tr', { hasText: 'stream.updated' }).filter({ hasText: name });
    await expect(updated.first()).toBeVisible({ timeout: 5_000 });

    // A second page in the same context (one context per test still holds) shares the feed.
    const second = await page.context().newPage();
    let feeds = 0;
    second.on('request', (r) => {
      if (isFeed(r.url())) feeds++;
    });
    await signIn(second, 'events');
    await go(second, '/events');
    await expect(second.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible();
    await expect(second.getByText(OPEN)).toBeVisible({ timeout: 15_000 });
    expect(feeds, 'the second page opened its own /events request').toBe(0);
  });
});

/**
 * Carry 2: an idle page holds its feed past the 45 s stall watchdog (three
 * of the server's 15 s heartbeats) with no reconnect. The login probe found
 * that Playwright's clock.install fires AbortSignal.timeout, so this runs on
 * the real clock: the observation window is the test's point, polled with a
 * deadline rather than slept.
 */
test('an idle feed outlives the 45 s stall watchdog with no reconnect', async ({ page }) => {
  test.setTimeout(150_000);
  await go(page, '/events');
  await expect(page.getByText(OPEN)).toBeVisible({ timeout: 15_000 });
  let reconnects = 0;
  page.on('request', (r) => {
    if (isFeed(r.url())) reconnects++;
  });
  const start = Date.now();
  await expect
    .poll(() => (reconnects > 0 ? 'reconnected' : Date.now() - start >= 55_000 ? 'held' : 'waiting'), {
      timeout: 75_000,
      intervals: [1_000],
    })
    .toBe('held');
  expect(reconnects).toBe(0);
  await expect(page.getByText(OPEN)).toBeVisible();
});
