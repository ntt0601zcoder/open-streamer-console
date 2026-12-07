import { creds, expect, fillSignIn, maybe, serverUrl, test } from './fixtures';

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
 *   The console's "Can't reach" then names Safari's block first
 *   (MIXED_CONTENT_HINT) and keeps R-CN7's CORS help after "Otherwise", since
 *   in Chromium the same failure is a server that is down, slow, or missing
 *   the origin.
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
    const origin = new URL(tls ?? '').origin;
    expect(outcome).toBe(
      `Can't reach ${serverUrl()}. This page is served over HTTPS and the server over http://: Safari blocks that, so open the console over http or serve the server's API over https. Otherwise, if this console isn't served by that server, add ${origin} to server.api.cors.origins on it (and keep Content-Type and the methods the console uses in server.api.cors), then restart it.`,
    );
  } else {
    expect(outcome).toBe('signed in');
    await expect(slate).toHaveText(c.user);
  }
});
