import { creds, expect, go, hasLogin, streams, test } from './fixtures';

/**
 * The older-server rule: this console on a v2.0.0 server, which the server
 * picker allows, shows what console v2.0.0 did and says what the server
 * lacks. Skipped against a newer server, which is told as the console tells
 * it: it has the policies route. CI's e2e job runs on the server's main, so
 * a job of its own (e2e-older-server) runs the whole main project, this file
 * in it, on the server at v2.0.0, with OSC_E2E_OLDER_SERVER set: there a
 * skip would hide that this file checks nothing, so a newer server fails.
 * e2e:local runs it with OSV2_SERVER_DIR at a v2.0.0 checkout.
 */

test.beforeEach(async ({ otherEditor }) => {
  const res = await otherEditor.request.get('/api/v1/policies');
  if (process.env.OSC_E2E_OLDER_SERVER !== undefined) expect(res.status(), 'GET /policies on v2.0.0').toBe(404);
  test.skip(res.status() !== 404, 'the server is newer than v2.0.0');
});

test('a reload signs out, and no password or token is stored', async ({ page }) => {
  expect(await hasLogin()).toBe(false);
  await go(page, '/sessions?stream=cam1');
  expect(await page.evaluate(() => Object.keys(window.localStorage))).toEqual(['osc.prefs']);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Continue as/ })).toHaveCount(0);
  await expect(page.getByLabel('User name', { exact: true })).toHaveValue(creds('editor').user);
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  // Signing in goes back to the address.
  await page.getByLabel('Password', { exact: true }).fill(creds('editor').password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/#\/sessions\?stream=cam1$/, { timeout: 30_000 });
});

test('the stream editor offers no v2.0.1 rung field', async ({ page }) => {
  await go(page, `/streams/${streams.edit()}/edit`);
  const card = page.getByRole('region', { name: 'Transcoder' });
  await card.getByRole('button', { name: 'Add rendition' }).click();
  // The rung is open: what it does offer is there.
  await expect(card.getByRole('textbox', { name: 'Height (px)' })).toBeVisible();
  // The text is written out: a copy of the page's constant would follow a mistake in it.
  await expect(
    card.getByText(
      'This server is older than v2.0.1: codec, size, frame rate and video settings arrive with Open Streamer v2.0.1.',
    ),
  ).toHaveCount(1);
  for (const name of ['Codec', 'Frame rate', 'Deinterlace', 'Key frame every'])
    await expect(card.getByLabel(name, { exact: true }), name).toHaveCount(0);
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(card.getByRole('textbox', { name: 'Height (px)' })).toHaveCount(0);
});

test('the stream editor says the server has no playback policies, and offers no select', async ({ page }) => {
  await go(page, `/streams/${streams.edit()}/edit`);
  const card = page.getByRole('region', { name: 'Playback policy' });
  await expect(
    card.getByText('This server has no playback policies: they arrive with Open Streamer v2.0.1.'),
  ).toBeVisible();
  await expect(card.getByRole('combobox')).toHaveCount(0);
});

test('the stream editor and the stream page have none of the settings of v2.0.1', async ({ page }) => {
  await go(page, `/streams/${streams.edit()}/edit`);
  // The policies' read has answered once the section says the server has none.
  await expect(
    page.getByRole('region', { name: 'Playback policy' }).getByText(/^This server has no playback policies/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Add push destination' }).click();
  await page.getByRole('textbox', { name: 'Keep for (hours)' }).fill('24');
  await page.getByRole('button', { name: 'Add rendition' }).click();
  for (const name of ['Title', 'Description', 'Tags', 'Push 1 name', 'Gain (dB)', 'Segment length (s)'])
    await expect(page.getByLabel(name, { exact: true }), name).toHaveCount(0);
  await expect(page.getByRole('radiogroup', { name: 'Renditions recorded' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Live segments' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Discard changes' }).click();

  await go(page, `/streams/${streams.edit()}`);
  await expect(page.getByRole('region', { name: 'Recording (DVR)' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Live segments' })).toHaveCount(0);
  await expect(page.locator('[data-path="title"], [data-path="tags"]')).toHaveCount(0);
});

test('the Policies page says the server has none', async ({ page }) => {
  await go(page, '/policies');
  await expect(page.getByRole('heading', { level: 1, name: 'Playback policies' })).toBeVisible();
  // The text is written out: a copy of the page's constant would follow a mistake in it.
  await expect(
    page.getByText('This server has no playback policies: they arrive with Open Streamer v2.0.1.'),
  ).toBeVisible();
  await expect(page.getByRole('table', { name: 'Playback policies' })).toHaveCount(0);
});

test('a stream page has no Switch input and no Ingest', async ({ page }) => {
  await go(page, `/streams/${streams.open()}`);
  const now = page.getByRole('region', { name: 'Now' });
  // The status has been read once the card names the input in use.
  await expect(now).toContainText('Input 1');
  await expect(now.getByText('Ingest', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Switch input' })).toHaveCount(0);
  // Nor what it cannot do or has no word for: Restart, the push destinations' switches.
  await expect(page.getByRole('button', { name: 'Disable', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restart' })).toHaveCount(0);
  await expect(now.getByText('Push destinations')).toHaveCount(0);
});
