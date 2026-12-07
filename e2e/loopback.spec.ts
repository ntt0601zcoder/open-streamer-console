import { creds, expect, fillSignIn, maybe, serverUrl, test } from './fixtures';

/**
 * Carry 3 (T11): an https: console signing in to an http: loopback server.
 * The console lets the request through (cleartext() is false for loopback,
 * since Chromium treats loopback as potentially trustworthy), so a browser
 * that refuses it shows R-CN7's "Can't reach", with the cors.origins advice.
 *
 * The harness's osconsole C serves the console over HTTPS with a
 * self-signed certificate, and its origin is in the server's
 * server.api.cors.origins, so CORS is not the reason for any refusal.
 *
 * Observed with Playwright 1.65.1's browsers (e2e/README.md):
 * - Chromium signs in.
 * - WebKit blocks the request as mixed content ("[blocked] The page at
 *   https://… requested insecure content from http://127.0.0.1:…/api/v1/me")
 *   and the console says "Can't reach …" with the cors.origins advice, which
 *   misleads: the origin is listed. This test asserts that message as it is
 *   shown today, so a fix in the console (a mixed-content message for WebKit)
 *   changes it on purpose.
 */
const tls = maybe('OSC_E2E_TLS_CONSOLE_URL');
test.skip(
  tls === undefined,
  'needs the harness HTTPS console (OSC_E2E_TLS_CONSOLE_URL), which only standalone runs have',
);
test.use({ who: 'none', ignoreHTTPSErrors: true });

test('an https console and an http loopback server', async ({ page, browserName }) => {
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
      `Can't reach ${serverUrl()}. If this console isn't served by that server, add ${origin} to server.api.cors.origins on it (and keep Content-Type and the methods the console uses in server.api.cors), then restart it.`,
    );
  } else {
    expect(outcome).toBe('signed in');
    await expect(slate).toHaveText(c.user);
  }
});
