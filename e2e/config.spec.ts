import type { Page } from '@playwright/test';
import { expect, go, streams, test } from './fixtures';

/**
 * The config editor (R-CN13), in project config: alone, after main, since
 * any stream PUT changes the whole-config ETag. Serial. Edits are typed
 * into CodeMirror with real keystrokes (carry 6): type, select and delete.
 */
test.describe.configure({ mode: 'serial' });

const isConfig = (url: string) => new URL(url).pathname === '/api/v1/config';

async function openConfig(page: Page) {
  await go(page, '/config');
  await expect(page.getByRole('heading', { level: 1, name: 'Config' })).toBeVisible();
  const editor = page.getByRole('textbox', { name: 'Config YAML' });
  await expect(editor).toBeVisible({ timeout: 20_000 });
  return editor;
}

/** Jumps to an outline entry: the cursor lands at its first key, focused. */
async function jump(page: Page, label: string) {
  await page.getByRole('navigation', { name: 'Outline' }).getByRole('button', { name: label, exact: true }).click();
}

/** Moves the cursor down by downs lines and returns that line, which CodeMirror marks active. */
async function down(page: Page, downs: number) {
  for (let i = 0; i < downs; i++) await page.keyboard.press('ArrowDown');
  return page.getByRole('textbox', { name: 'Config YAML' }).locator('.cm-activeLine');
}

/** Replaces the last length characters of the cursor's line by word: End, Shift+ArrowLeft, Backspace, typing. */
async function retypeEnd(page: Page, length: number, word: string) {
  await page.keyboard.press('End');
  for (let i = 0; i < length; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(word);
}

test('the outline shows the templates and the users', async ({ page }) => {
  await openConfig(page);
  const outline = page.getByRole('navigation', { name: 'Outline' });
  for (const label of ['templates', 'prot', 'cfg', 'users', 'streams']) {
    await expect(outline.getByRole('button', { name: label, exact: true })).toBeVisible();
  }
  // A user's item carries its role.
  await expect(outline.getByRole('button', { name: 'e2e-editor editor', exact: true })).toBeVisible();
  await expect(outline.getByRole('button', { name: 'e2e-viewer viewer', exact: true })).toBeVisible();
});

test("an edit of template cfg's outputs, reviewed and applied, lists the stream's outcome", async ({ page }) => {
  await openConfig(page);
  await jump(page, 'cfg');
  // "- name: cfg", then "outputs:", "hls: true", "dash: <bool>".
  const line = await down(page, 3);
  await expect(line).toHaveText(/^\s*dash: (true|false)$/);
  const was = ((await line.textContent()) ?? '').includes('false') ? 'false' : 'true';
  const next = was === 'false' ? 'true' : 'false';
  await retypeEnd(page, was.length, next);
  await expect(line).toHaveText(new RegExp(`^\\s*dash: ${next}$`));
  await expect(page.getByText('Edits not applied')).toBeVisible();

  await page.getByRole('button', { name: 'Review changes' }).click();
  const put = page.waitForResponse((r) => r.request().method() === 'PUT' && isConfig(r.url()));
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  expect((await put).status()).toBe(200);
  const result = page.getByRole('region', { name: 'Applied' });
  await expect(result).toBeVisible({ timeout: 20_000 });
  const row = result.getByRole('row').filter({ hasText: streams.config() });
  await expect(row).toContainText('outputs');
  await expect(page.getByText('No edits')).toBeVisible();
});

test('an invalid edit is refused with the 422 errors', async ({ page }) => {
  await openConfig(page);
  await jump(page, 'cfg');
  // "hls: true" becomes "hls: maybe", which is no boolean.
  const line = await down(page, 2);
  await expect(line).toHaveText(/^\s*hls: true$/);
  await retypeEnd(page, 'true'.length, 'maybe');
  await expect(line).toHaveText(/^\s*hls: maybe$/);
  await page.getByRole('button', { name: 'Review changes' }).click();
  const put = page.waitForResponse((r) => r.request().method() === 'PUT' && isConfig(r.url()));
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  expect((await put).status()).toBe(422);
  const refusal = page.getByRole('alert').filter({ hasText: 'Not applied:' });
  await expect(refusal).toBeVisible({ timeout: 20_000 });
  await expect(refusal.getByRole('listitem').first()).toBeVisible();
  await page.getByRole('button', { name: 'Back to editing' }).click();
  await page.getByRole('button', { name: 'Undo all edits' }).click();
  await expect(page.getByText('No edits')).toBeVisible();
});

test('secrets show xxxxx', async ({ page }) => {
  await openConfig(page);
  // CodeMirror renders only the lines near the view: the cursor is moved onto each secret's line.
  await jump(page, 'sessions');
  await expect(await down(page, 1)).toHaveText(/^\s*token_secret: "?xxxxx"?$/);
  await jump(page, 'prot');
  // "- name: prot", "outputs:", "hls", "srt", "play_auth", then the passphrase.
  await expect(await down(page, 5)).toHaveText(/^\s*srt_passphrase: "?xxxxx"?$/);
  await page.getByRole('tab', { name: 'Secrets' }).click();
  await expect(page.getByText('stands for a stored secret', { exact: false })).toBeVisible();
});
