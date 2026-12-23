import { pbkdf2Sync, randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import {
  consoleUrl,
  creds,
  expect,
  fillSignIn,
  go,
  hasLogin,
  keptSession,
  need,
  type OtherEditor,
  streams,
  templateOf,
  test,
} from './fixtures';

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
  await expect(page.getByText(`Unsaved changes in template ${cfg()}`)).toBeVisible();

  // Save's first press only opens the review; the second, Apply, sends one PUT.
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT' && isConfig(r.url())) sent.push(r.url());
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Review the save' });
  await expect(review).toBeVisible();
  await expect(review).toContainText('Nothing is sent until you press Apply.');
  await expect(review.getByText(`template ${cfg()}`, { exact: true })).toBeVisible();
  await expect(review.locator('.cm-mergeView')).toBeVisible();
  // The diff opens at the change, however far down the text it is.
  await expect(review.locator('.cm-changedLine').filter({ hasText: `dash: ${next}` })).toBeInViewport();
  expect(sent).toHaveLength(0);
  const put = page.waitForResponse((r) => r.request().method() === 'PUT' && isConfig(r.url()));
  await review.getByRole('button', { name: 'Apply', exact: true }).click();
  expect((await put).status()).toBe(200);
  const result = page.getByRole('region', { name: 'Applied' });
  await expect(result).toBeVisible({ timeout: 20_000 });
  await expect(review).toBeHidden();
  const row = result.getByRole('row').filter({ hasText: streams.config() });
  await expect(row).toContainText('outputs');
  await expect(page.getByText('No unsaved changes')).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('Save with no edit says Nothing to save. and sends nothing', async ({ page }) => {
  await openConfig(page);
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT' && isConfig(r.url())) sent.push(r.url());
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Nothing to save.' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(sent).toHaveLength(0);
});

test("a stream's template link opens the Templates tab on that template, with its use count", async ({ page }) => {
  await go(page, `/streams/${streams.config()}`);
  await page.getByRole('link', { name: cfg(), exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Config' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#/config\\?tab=templates&t=${cfg()}$`));
  await expect(page.getByRole('tab', { name: 'Templates' })).toHaveAttribute('aria-selected', 'true');
  // The cursor is on the template's entry.
  await expect(activeLine(page)).toHaveText(new RegExp(`^\\s*- name: ${cfg()}$`), { timeout: 20_000 });
  const item = page
    .getByRole('list', { name: 'Templates in this config' })
    .getByRole('listitem')
    .filter({
      has: page.getByRole('button', { name: cfg(), exact: true }),
    });
  await expect(item).toContainText(/used by \d+ streams?/);
  await expect(item).not.toContainText('used by no stream');
});

test('an invalid edit is refused with the 422 errors', async ({ page }) => {
  await openConfig(page);
  await jump(page, cfg());
  // "hls: true" becomes "hls: maybe", which is no boolean.
  const line = await seek(page, /^\s*hls: true$/, 'hls: true');
  await retypeEnd(page, 'true'.length, 'maybe');
  await expect(line).toHaveText(/^\s*hls: maybe$/);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Review the save' });
  const put = page.waitForResponse((r) => r.request().method() === 'PUT' && isConfig(r.url()));
  await review.getByRole('button', { name: 'Apply', exact: true }).click();
  expect((await put).status()).toBe(422);
  // Back in the editor: the errors listed, and the lines they name marked in the text.
  await expect(review).toBeHidden();
  const refusal = page.getByRole('alert').filter({ hasText: 'Not applied:' });
  await expect(refusal).toBeVisible({ timeout: 20_000 });
  await expect(refusal.getByRole('listitem').first()).toBeVisible();
  await expect(page.locator('.cm-refusedLine').first()).toBeAttached();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByText('No unsaved changes')).toBeVisible();
  await expect(refusal).toBeHidden();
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

/** A password's hash in the server's format: pbkdf2-sha256$iterations$salt$key. */
function hashOf(password: string): string {
  const salt = randomBytes(16);
  const key = pbkdf2Sync(password, salt, 600_000, 32, 'sha256');
  const b64 = (b: Buffer) => b.toString('base64').replaceAll('=', '');
  return ['pbkdf2-sha256', '600000', b64(salt), b64(key)].join('$');
}

/** text's lines with the viewer name first among the users, with this password; null leaves the user out. */
function withUser(text: string, name: string, password: string | null): string {
  const lines = text.split('\n');
  const mine = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  // The entry is three lines, as written below.
  const rest = mine < 0 ? lines : [...lines.slice(0, mine), ...lines.slice(mine + 3)];
  if (password === null) return rest.join('\n');
  const at = rest.indexOf('users:') + 1;
  if (at === 0) throw new Error('e2e: the config has no users line');
  const indent = ' '.repeat((rest[at] ?? '').indexOf('-'));
  const entry = [`${indent}- name: ${name}`, `${indent}  role: viewer`, `${indent}  password: "${hashOf(password)}"`];
  return [...rest.slice(0, at), ...entry, ...rest.slice(at)].join('\n');
}

/** Writes the user through the API, as another editor. */
async function writeUser(other: OtherEditor, name: string, password: string | null) {
  const got = await other.request.get('/api/v1/config');
  expect(got.status()).toBe(200);
  const put = await other.request.put('/api/v1/config', {
    data: withUser(await got.text(), name, password),
    headers: { 'Content-Type': 'application/yaml', 'If-Match': got.headers().etag ?? '' },
  });
  expect(put.status()).toBe(200);
}

test.describe('a changed password', () => {
  test.use({ who: 'none' });

  test('signs the user out of every tab, and only the new one signs in again', async ({
    page,
    otherEditor,
    noleak,
  }) => {
    test.setTimeout(150_000);
    const name = `osc-pw-${Date.now().toString(36)}`;
    const first = randomBytes(18).toString('base64url');
    const second = randomBytes(18).toString('base64url');
    noleak.addSentinel(first);
    noleak.addSentinel(second);
    const signedIn = (p: Page) => expect(p.locator('.slate-username')).toHaveText(name, { timeout: 30_000 });
    const signedOut = (p: Page) => expect(p.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 45_000 });
    await writeUser(otherEditor, name, first);
    try {
      await page.goto(consoleUrl());
      await fillSignIn(page, { user: name, password: first });
      await signedIn(page);
      const tab = await page.context().newPage();
      await tab.goto(consoleUrl());
      if (await hasLogin()) await signedIn(tab);

      await writeUser(otherEditor, name, second);
      await signedOut(page);
      await expect(page.getByText(/^You were signed out/)).toBeVisible();
      await signedOut(tab);
      expect(await keptSession(page)).toBeNull();

      await fillSignIn(page, { user: name, password: first }, { address: null });
      await expect(
        page.getByRole('alert').filter({ hasText: "That user name and password don't match." }),
      ).toBeVisible();
      await fillSignIn(page, { user: name, password: second }, { address: null });
      await signedIn(page);
    } finally {
      await writeUser(otherEditor, name, null);
    }
  });
});
