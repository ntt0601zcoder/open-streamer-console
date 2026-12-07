import { consoleUrl, creds, expect, test } from './fixtures';

/**
 * noleak's own checks must fail when a page does leak: each test here
 * plants one leak in the page and is marked test.fail(), so it passes only
 * when noleak's end-of-test check catches the leak.
 */
test.use({ who: 'none' });

test('a sentinel in localStorage is caught', async ({ page }) => {
  test.fail();
  await page.goto(consoleUrl());
  await page.evaluate((s) => window.localStorage.setItem('planted', s), creds('viewer').password);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a token in the page URL is caught', async ({ page }) => {
  test.fail();
  await page.goto(`${consoleUrl()}#/login?token=planted`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a sentinel in a console message is caught', async ({ page }) => {
  test.fail();
  await page.goto(consoleUrl());
  // The page's own console call, made from the test: the console's code never logs.
  // biome-ignore lint/suspicious/noConsole: the planted leak is a console message of the page.
  await page.evaluate((s) => console.info(`planted ${s}`), creds('viewer').password);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a token in a <video> src is caught', async ({ page }) => {
  test.fail();
  await page.goto(consoleUrl());
  await page.evaluate(() => {
    const v = document.createElement('video');
    v.src = 'http://127.0.0.1:9/x.m3u8?token=planted';
    document.body.append(v);
    v.remove();
  });
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});
