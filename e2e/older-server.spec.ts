import { expect, go, maybe, streams, test } from './fixtures';

/**
 * The older-server rule: this console on a v2.0.0 server, which the server
 * picker allows, shows what console v2.0.0 did and says what the server
 * lacks. Skipped against a v2.0.1 server, which the harness names with
 * OSC_E2E_V201.
 */

test.beforeEach(() => {
  test.skip(maybe('OSC_E2E_V201') !== undefined, 'the server is v2.0.1');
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
