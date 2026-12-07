import type { Page } from '@playwright/test';
import { expect, go, test } from './fixtures';

/**
 * Assets and the VOD library (R-CN13). One test writes: the asset it
 * uploads has a name unique to the run, and it deletes it again.
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('a PNG asset is uploaded, then deleted', async ({ page }) => {
  const name = `e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.png`;
  await go(page, '/assets');
  await expect(page.getByRole('heading', { level: 1, name: 'Assets' })).toBeVisible();
  await page.getByRole('button', { name: 'Upload an asset' }).click();
  const dialog = page.getByRole('dialog', { name: 'Upload an asset' });
  await dialog.getByLabel('File', { exact: true }).setInputFiles({ name, mimeType: 'image/png', buffer: PNG });
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const table = page.getByRole('table', { name: 'Assets' });
  await expect(table.getByText(name, { exact: true })).toBeVisible();

  await table.getByRole('button', { name: `Delete ${name}` }).click();
  const ask = page.getByRole('dialog', { name: `Delete ${name}?` });
  await ask.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(`Deleted ${name}`)).toBeVisible();
  await expect(table.getByText(name, { exact: true })).toHaveCount(0);
});

/** Opens the first VOD mount and returns its name. */
async function openMount(page: Page): Promise<string> {
  await go(page, '/vod');
  const mounts = page.getByRole('table', { name: 'VOD mounts' });
  const link = mounts.getByRole('link').first();
  await expect(link).toBeVisible();
  const mount = ((await link.textContent()) ?? '').trim();
  await link.click();
  await expect(page.getByRole('navigation', { name: 'Folder' })).toBeVisible();
  return mount;
}

test('the mount is browsed', async ({ page }) => {
  const mount = await openMount(page);
  const folder = page.getByRole('table', { name: `Folder ${mount}://` });
  await expect(folder.getByText('h264_aac.mp4', { exact: true })).toBeVisible();
  await expect(folder.getByText(`${mount}://h264_aac.mp4`, { exact: true })).toBeVisible();
});

test('Use as input prefills a new stream', async ({ page }) => {
  const mount = await openMount(page);
  await page.getByRole('link', { name: 'Use as input: h264_aac.mp4' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'New stream' })).toBeVisible();
  await expect(page.getByLabel('Input 1 URL')).toHaveValue(`${mount}://h264_aac.mp4`);
});
