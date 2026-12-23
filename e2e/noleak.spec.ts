import { randomBytes } from 'node:crypto';
import { consoleUrl, creds, expect, test } from './fixtures';

/**
 * noleak's own checks must catch a page that does leak: each test here
 * plants one leak and tells noleak where (expectLeak), and passes only when
 * noleak's end-of-test check reports a finding there. (test.fail() cannot
 * check which failure it got: noleak's check runs in fixture teardown, after
 * every hook, so nothing in the test can read its message.)
 */
test.use({ who: 'none' });

test('a sentinel in localStorage is caught', async ({ page, noleak }) => {
  noleak.expectLeak('localStorage holds a sentinel');
  await page.goto(consoleUrl());
  await page.evaluate((s) => window.localStorage.setItem('planted', s), creds('viewer').password);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a storage key of its own is caught', async ({ page, noleak }) => {
  noleak.expectLeak('the browser storage holds the key planted_key');
  await page.goto(consoleUrl());
  await page.evaluate(() => window.localStorage.setItem('planted_key', '{}'));
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test("a login session's token outside its entry, and an entry with more in it, are caught", async ({
  page,
  noleak,
}) => {
  noleak.expectLeak('localStorage holds a login session');
  await page.goto(consoleUrl());
  await page.evaluate(() => {
    const token = `ossi_${'p'.repeat(43)}`;
    const entry = { token, user: 'u', expires: 1, active: 1, note: 'one field too many' };
    window.localStorage.setItem('osc.session:http://127.0.0.1:9', JSON.stringify(entry));
  });
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test("a login session's token in the page URL is caught", async ({ page, noleak }) => {
  noleak.expectLeak("the page URL holds a login session's token");
  await page.goto(`${consoleUrl()}#/login?t=ossi_${'p'.repeat(43)}`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a token in the page URL is caught', async ({ page, noleak }) => {
  noleak.expectLeak('the page URL holds token=');
  await page.goto(`${consoleUrl()}#/login?token=planted`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a sentinel in a console message is caught', async ({ page, noleak }) => {
  noleak.expectLeak('a console info message holds a sentinel');
  await page.goto(consoleUrl());
  // The page's own console call, made from the test: the console's code never logs.
  // biome-ignore lint/suspicious/noConsole: the planted leak is a console message of the page.
  await page.evaluate((s) => console.info(`planted ${s}`), creds('viewer').password);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a sentinel added at run time is caught', async ({ page, noleak }) => {
  const secret = `osc-runtime-sentinel-${randomBytes(12).toString('hex')}`;
  noleak.expectLeak('a console info message holds a sentinel');
  await page.goto(consoleUrl());
  noleak.addSentinel(secret);
  // biome-ignore lint/suspicious/noConsole: the planted leak is a console message of the page.
  await page.evaluate((s) => console.info(`planted ${s}`), secret);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a token in a <video> src is caught', async ({ page, noleak }) => {
  noleak.expectLeak('a <video> src holds token=');
  await page.goto(consoleUrl());
  await page.evaluate(() => {
    const v = document.createElement('video');
    v.src = 'http://127.0.0.1:9/x.m3u8?token=planted';
    document.body.append(v);
    v.remove();
  });
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});
