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
