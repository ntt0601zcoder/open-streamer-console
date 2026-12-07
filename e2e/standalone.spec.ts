import { creds, expect, fillSignIn, need, serverAddress, signIn, test } from './fixtures';

/**
 * osconsole on its own (R-CN4, R-CN6). Standalone mode only: the server's
 * embedded smoke run skips it (M-15).
 */
// Decided at run time, so it sees the env globalSetup loaded.
test.beforeEach(() => {
  test.skip(process.env.OSC_E2E_MODE !== 'standalone', 'standalone mode only (M-15)');
});
test.use({ who: 'none' });

test('a typed address signs in', async ({ page }) => {
  await signIn(page, 'editor');
  await expect(page.locator('.slate-name')).toHaveText(serverAddress());
  await expect(page.locator('.slate-server')).toHaveAttribute('data-stripe', 'standby');
});

test('the picker lists the named server', async ({ page }) => {
  const listed = need('OSC_E2E_LISTED_NAME');
  await page.goto(need('OSC_E2E_UNLISTED_CONSOLE_URL'));
  const picker = page.getByLabel('Server', { exact: true });
  await expect(picker).not.toHaveValue('');
  await expect(picker.locator('option', { hasText: listed })).toHaveCount(1);
  await expect(picker.locator('option:checked')).toHaveText(listed);
});

test('signing in from an origin the server does not list shows the cors.origins help', async ({ page }) => {
  const listed = need('OSC_E2E_LISTED_NAME');
  const url = need('OSC_E2E_UNLISTED_CONSOLE_URL');
  const origin = new URL(url).origin;
  await page.goto(url);
  await expect(page.getByLabel('Server', { exact: true })).not.toHaveValue('');
  await page.getByLabel('Server', { exact: true }).selectOption({ label: listed });
  // The listed server is picked, not typed.
  await fillSignIn(page, creds('editor'), { address: null });
  await expect(page.getByRole('alert')).toHaveText(
    `Can't reach ${listed}. If this console isn't served by that server, add ${origin} to server.api.cors.origins on it (and keep Content-Type and the methods the console uses in server.api.cors), then restart it.`,
  );
  await expect(page.locator('.slate')).toHaveCount(0);
});
