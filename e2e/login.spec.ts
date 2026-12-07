import {
  consoleUrl,
  creds,
  expect,
  fillSignIn,
  go,
  menu,
  mode,
  SIGN_IN,
  serverAddress,
  signIn,
  test,
} from './fixtures';

/** R-CN7's sign-in, the slate, reload and sign-out, and the idle timer on Playwright's clock (R3-3). */
test.use({ who: 'none' });

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('a wrong password gives R-CN7 text and empties the password', async ({ page }) => {
  await page.goto(consoleUrl());
  await fillSignIn(page, { user: creds('viewer').user, password: 'not-the-password-e2e' });
  await expect(page.getByRole('alert').filter({ hasText: SIGN_IN.credentials })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  await expect(page.locator('.slate')).toHaveCount(0);
});

test('the slate, then a reload and sign-out', async ({ page }) => {
  const editor = creds('editor');
  await signIn(page, 'editor');
  // The slate shows the server, the role and the user.
  const server = mode() === 'standalone' ? serverAddress() : new URL(consoleUrl()).host;
  await expect(page.locator('.slate-name')).toHaveText(server);
  await expect(page.locator('.role-chip')).toHaveText('editor');
  await expect(page.locator('.slate-username')).toHaveText(editor.user);

  // A reload signs out (credentials live in memory only), with the server and user filled in.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Server', { exact: true })).toHaveValue(new RegExp(`${escapeRe(serverAddress())}$`));
  await expect(page.getByLabel('User name', { exact: true })).toHaveValue(editor.user);
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  await expect(page.locator('.slate')).toHaveCount(0);

  // Sign out drops the session: the shell goes, and a route leads back to sign-in.
  await page.getByLabel('Password', { exact: true }).fill(editor.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.slate-username')).toHaveText(editor.user);
  await menu(page, 'Sign out');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('.slate')).toHaveCount(0);
  await expect(page.getByLabel('User name', { exact: true })).toHaveValue(editor.user);
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  await go(page, '/streams');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('.slate')).toHaveCount(0);
});

test('idle sign-out is off by default; at 15 minutes it signs out', async ({ page }) => {
  // The idle timer is a page setTimeout created after the console starts, so after install (R3-3).
  await page.clock.install();
  await signIn(page, 'editor');
  const user = creds('editor').user;

  // Off: two hours without input change nothing.
  await page.clock.fastForward('02:01:00');
  await expect(page.locator('.slate-username')).toHaveText(user);

  await menu(page, 'Settings');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByLabel('Sign out after inactivity').selectOption('15');
  await settings.getByRole('button', { name: 'Close' }).click();
  await expect(settings).toHaveCount(0);

  await page.clock.fastForward('16:00');
  await expect(page.getByText('You were signed out after 15 minutes without activity.')).toBeVisible();
  await expect(page.locator('.slate')).toHaveCount(0);
});

/**
 * Carry 2's probe: whether Playwright's clock.install reaches
 * AbortSignal.timeout. R4-4 counted on it not doing so (the console's
 * request timeouts and the feed's stall watchdog are AbortSignal.timeout).
 * Observed with Playwright 1.65.1, in Chromium: it does. A fast-forward
 * past a timeout aborts the signal, so a test on a fake clock also jumps
 * every request timeout and the stall watchdog. The watchdog's test
 * (events.spec, "an idle feed") therefore runs on the real clock, and the
 * idle test above asserts only what the slate shows.
 */
test('probe: clock.install fires AbortSignal.timeout, so watchdog tests use the real clock', async ({ page }) => {
  await page.clock.install();
  await page.goto(consoleUrl());
  await page.evaluate(() => {
    (window as unknown as { __probe: AbortSignal }).__probe = AbortSignal.timeout(60_000);
  });
  const before = await page.evaluate(() => (window as unknown as { __probe: AbortSignal }).__probe.aborted);
  await page.clock.fastForward('10:00');
  const after = await page.evaluate(() => (window as unknown as { __probe: AbortSignal }).__probe.aborted);
  test.info().annotations.push({
    type: 'probe',
    description: `AbortSignal.timeout(60 s): aborted ${before} before and ${after} after clock.fastForward(10 min)`,
  });
  expect(before).toBe(false);
  expect(after).toBe(true);
});
