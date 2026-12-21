import type { Page } from '@playwright/test';
import { expect, go, maybe, need, streams, test } from './fixtures';

/**
 * Live statistics of a v2.0.1 server (contract A), end to end: the stream
 * page's ingest rate and media summary, the list and the grid, a ladder's
 * renditions, the dashboard's ingest card and the Metrics page's Inputs
 * group. Everything here only reads; input-switch.spec may switch the same
 * stream meanwhile, and both its inputs deliver the same kinds of media.
 */
test.skip(!maybe('OSC_E2E_V201'), 'needs server v2.0.1');

/** A rate as the console writes it, and never "0 kbit/s". */
const RATE = /^(?!0 )\d+(\.\d+)? (k|M)bit\/s$/;

const switchStream = () => need('OSC_E2E_SWITCH_STREAM');

/** Opens the stream's page and returns its Now card. */
async function nowCard(page: Page, name: string) {
  await go(page, `/streams/${name}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  return page.getByRole('region', { name: 'Now', exact: true });
}

test('the stream page shows the ingest rate after it measures', async ({ page }) => {
  const now = await nowCard(page, switchStream());
  const ingest = now.locator('.now-ingest .datagrid-item').filter({ hasText: /^Ingest/ });
  const figure = ingest.locator('.datagrid-content');
  // A new generation reads Measuring… for its first 10 s; an amber dash or "0 kbit/s" is never its first word.
  await expect(figure).toHaveText(/^(Measuring…|(?!0 )\d+(\.\d+)? (k|M)bit\/s)$/);
  await expect(figure).toHaveText(RATE, { timeout: 20_000 });
});

test("the media summary lists the source's tracks with codec and size", async ({ page }) => {
  const now = await nowCard(page, switchStream());
  const input = now
    .locator('.media-summary section')
    .filter({ has: page.getByRole('heading', { name: 'Input media' }) });
  const lines = input.getByRole('listitem');
  await expect(lines.filter({ hasText: /^H\.264 · \d+×\d+ · / })).toHaveCount(1, { timeout: 20_000 });
  await expect(lines.filter({ hasText: /^AAC · / })).toHaveCount(1);
  // No ladder: what goes out is the source.
  await expect(now.getByText('The source, as it comes.')).toBeVisible();
});

test("the list's Input cell and the grid card show the rate and FHD/HD/SD", async ({ page }) => {
  const name = switchStream();
  const quality = /^(4K|FHD|HD|SD) \(\d+×\d+\)$/;
  await go(page, '/streams?view=list');
  const row = page.locator(`tr[data-name="${name}"]`);
  await expect(row.locator('td.st-input .input-rate')).toHaveText(/^Ingest (?!0 )\d+(\.\d+)? (k|M)bit\/s$/, {
    timeout: 30_000,
  });
  await expect(row.locator('td.st-protocols .os-chip').filter({ hasText: quality })).toHaveCount(1);

  await page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'Grid' }).click();
  const card = page.locator(`.stream-card[data-name="${name}"]`);
  await expect(card.locator('.input-rate')).toHaveText(/^Ingest (?!0 )\d+(\.\d+)? (k|M)bit\/s$/, { timeout: 30_000 });
  await expect(card.locator('.os-chip').filter({ hasText: quality })).toHaveCount(1);
});

test('a ladder stream lists its renditions with measured and target rates', async ({ page }) => {
  const name = streams.ladder();
  test.skip(name === undefined, 'needs a transcoder (OSV2_TRANSCODER)');
  if (name === undefined) return;
  const now = await nowCard(page, name);
  await expect(now.getByText('running', { exact: true })).toBeVisible({ timeout: 60_000 });

  // The Transcoder card: the Now column of the 720p rung.
  const table = page.getByRole('table', { name: 'Transcoder' });
  const column = async () => (await table.getByRole('columnheader').allTextContents()).indexOf('Now');
  await expect.poll(column, { timeout: 30_000 }).toBeGreaterThan(0);
  const cell = table
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: '720p', exact: true }) })
    .getByRole('cell')
    .nth(await column());
  await expect(cell).toHaveText(/^960×720 · [\d.]+ fps · [\d.]+ (kbit\/s )?of 2\.5 Mbit\/s( · |$)/, {
    timeout: 60_000,
  });

  // The Now card's Output media: a line per rung, with what goes in and out.
  const output = now
    .locator('.media-summary section')
    .filter({ has: page.getByRole('heading', { name: 'Output media' }) });
  await expect(output.getByRole('listitem').filter({ hasText: /^720p · H\.264 · 960×720 · / })).toHaveCount(1);
  await expect(output.getByRole('listitem').filter({ hasText: /^360p · H\.264 · 480×360 · / })).toHaveCount(1);
  await expect(now.locator('.media-flow')).toHaveText(/^\d.* (k|M)bit\/s in → \d.* (k|M)bit\/s out$/);
});

test("the dashboard's ingest card sums the running streams", async ({ page }) => {
  await go(page, '/');
  const card = page.getByRole('region', { name: 'Ingest bitrate', exact: true });
  await expect(card.locator('.stat-value')).toHaveText(RATE, { timeout: 30_000 });
  await expect(card.locator('.stat-sub')).toHaveText(/^From \d+ running streams?$/);
});

test("the Metrics page's Inputs group lists the input families", async ({ page }) => {
  await go(page, '/metrics');
  const inputs = page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Inputs', exact: true });
  await inputs.click();
  await expect(inputs).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: 'Name starts with' })).toHaveValue('openstreamer_stream_input_');
  const names = page.locator('.mx-family .mx-name');
  await expect(names.filter({ hasText: 'openstreamer_stream_input_' }).first()).toBeVisible();
  const all = await names.allTextContents();
  expect(all.filter((n) => !n.startsWith('openstreamer_stream_input_'))).toEqual([]);
});
