import { creds, expect, fillSignIn, maybe, test } from './fixtures';

/**
 * Carry 3 (T11): an https: console signing in to an http: loopback server.
 * The console lets the request through (cleartext() is false for loopback,
 * since Chromium treats loopback as potentially trustworthy).
 *
 * The harness's osconsole C serves the console over HTTPS with a
 * self-signed certificate, and its origin is in the server's
 * server.api.cors.origins, so CORS is not the reason for any refusal.
 *
 * Observed with Playwright 1.65.1's browsers (e2e/README.md):
 * - Chromium signs in.
 * - WebKit blocks the request as mixed content ("[blocked] The page at
 *   https://… requested insecure content from http://127.0.0.1:…/api/v1/me").
 *   The console then says so (MIXED_CONTENT_BLOCKED), not "Can't reach" with
 *   cors.origins advice, which would mislead: the origin is listed.
 */
test.use({ who: 'none', ignoreHTTPSErrors: true });

test('an https console and an http loopback server', async ({ page, browserName }) => {
  // Decided at run time, not when the file loads: in CI, globalSetup loads the env after that.
  const tls = maybe('OSC_E2E_TLS_CONSOLE_URL');
  test.skip(
    tls === undefined,
    'needs the harness HTTPS console (OSC_E2E_TLS_CONSOLE_URL), which only standalone runs have',
  );
  const c = creds('editor');
  await page.goto(tls ?? '');
  expect(await page.evaluate(() => location.protocol)).toBe('https:');
  await fillSignIn(page, c);
  const slate = page.locator('.slate-username');
  const error = page.locator('.login-form .banner[data-tone="error"]');
  await expect(slate.or(error)).toBeVisible({ timeout: 30_000 });
  const outcome = (await slate.isVisible()) ? 'signed in' : ((await error.textContent()) ?? '');
  test.info().annotations.push({ type: 'observed', description: `${browserName}: ${outcome}` });

  if (browserName === 'webkit') {
    expect(outcome).toBe(
      "This page is served over HTTPS, so the browser blocks calls to an http:// server. Open the console over http, or serve the server's API over https.",
    );
  } else {
    expect(outcome).toBe('signed in');
    await expect(slate).toHaveText(c.user);
  }
});
