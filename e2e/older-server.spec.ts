import { expect, go, streams, test } from './fixtures';

/**
 * The older-server rule: this console on a v2.0.0 server, which the server
 * picker allows, shows what console v2.0.0 did and says what the server
 * lacks. Skipped against a newer server, which is told as the console tells
 * it: it has the policies route. CI runs the server's main, so there this
 * runs only while OSV2_SERVER_REF names v2.0.0; e2e:local runs it with
 * OSV2_SERVER_DIR at a v2.0.0 checkout.
 */

test.beforeEach(async ({ otherEditor }) => {
  const res = await otherEditor.request.get('/api/v1/policies');
  test.skip(res.status() !== 404, 'the server is newer than v2.0.0');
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
});
