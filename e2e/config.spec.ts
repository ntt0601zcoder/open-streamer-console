import type { Page } from '@playwright/test';
import { creds, expect, go, need, streams, templateOf, test } from './fixtures';

/**
 * The config editor (R-CN13), in project config: alone, after main, since
 * any stream PUT changes the whole-config ETag. Serial. Edits are typed
 * into CodeMirror with real keystrokes (carry 6): type, select and delete.
 */
test.describe.configure({ mode: 'serial' });

/** The template config.spec edits (OSC_E2E_CONFIG_TEMPLATE). */
const cfg = () => need('OSC_E2E_CONFIG_TEMPLATE');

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

/** The line CodeMirror marks active: the cursor's. */
const activeLine = (page: Page) => page.getByRole('textbox', { name: 'Config YAML' }).locator('.cm-activeLine');

/**
 * From the cursor (an outline jump), moves down by ArrowDown until the
 * active line matches want, and returns it. It gives up at the next entry
 * (`- name:`) or top-level key, so a line is found by its text inside the
 * entry, never by its position. CodeMirror renders only the lines near the
 * view, which is why the cursor walks rather than the DOM being searched.
 */
async function seek(page: Page, want: RegExp, what: string) {
  const line = activeLine(page);
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('ArrowDown');
    const text = (await line.textContent()) ?? '';
    if (want.test(text)) return line;
    if (/^\S/.test(text) || /^\s*- name:/.test(text)) break;
  }
  throw new Error(`e2e: no ${what} line in that entry`);
}

/** Replaces the last length characters of the cursor's line by word: End, Shift+ArrowLeft, Backspace, typing. */
async function retypeEnd(page: Page, length: number, word: string) {
  await page.keyboard.press('End');
  for (let i = 0; i < length; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(word);
}

test('the outline shows the templates and the users', async ({ page, otherEditor }) => {
  await openConfig(page);
  const prot = await templateOf(otherEditor, streams.protected());
  await expect(
    page.getByRole('navigation', { name: 'Outline' }).getByRole('button', { name: prot, exact: true }),
  ).toBeVisible();
  const outline = page.getByRole('navigation', { name: 'Outline' });
  for (const label of ['templates', cfg(), 'users', 'streams']) {
    await expect(outline.getByRole('button', { name: label, exact: true })).toBeVisible();
  }
  // A user's item carries its role.
  await expect(outline.getByRole('button', { name: `${creds('editor').user} editor`, exact: true })).toBeVisible();
  await expect(outline.getByRole('button', { name: `${creds('viewer').user} viewer`, exact: true })).toBeVisible();
});

test("an edit of template cfg's outputs, reviewed and applied, lists the stream's outcome", async ({ page }) => {
  await openConfig(page);
  await jump(page, cfg());
  const line = await seek(page, /^\s*dash: (true|false)$/, 'dash');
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
  await jump(page, cfg());
  // "hls: true" becomes "hls: maybe", which is no boolean.
  const line = await seek(page, /^\s*hls: true$/, 'hls: true');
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

test('secrets show xxxxx', async ({ page, otherEditor }) => {
  await openConfig(page);
  // Each secret's line is found by its key, and must show the mask.
  await jump(page, 'sessions');
  await expect(await seek(page, /^\s*token_secret:/, 'token_secret')).toHaveText(/^\s*token_secret: "?xxxxx"?$/);
  await jump(page, await templateOf(otherEditor, streams.protected()));
  await expect(await seek(page, /^\s*srt_passphrase:/, 'srt_passphrase')).toHaveText(/^\s*srt_passphrase: "?xxxxx"?$/);
  await page.getByRole('tab', { name: 'Secrets' }).click();
  await expect(page.getByText('stands for a stored secret', { exact: false })).toBeVisible();
});
