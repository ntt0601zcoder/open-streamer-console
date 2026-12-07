import { consoleUrl, expect, signIn, streams, test } from './fixtures';

/**
 * Carry 7 (T16): a new tab opened at a deep link keeps its query through
 * sign-in, on Chromium and WebKit. Each test's page is that new tab: it
 * opens at the link, lands on sign-in, and returns to the link.
 */
test.use({ who: 'none' });

test('#/sessions?stream= keeps the filter after sign-in', async ({ page }) => {
  const name = streams.open();
  await signIn(page, 'editor', `${consoleUrl()}#/sessions?stream=${name}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Sessions' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Stream' })).toHaveValue(name);
  await expect(page).toHaveURL(new RegExp(`#/sessions\\?stream=${name}$`));
});

test('#/new-stream?input=media://… keeps the input after sign-in', async ({ page }) => {
  const input = 'media://h264_aac.mp4';
  await signIn(page, 'editor', `${consoleUrl()}#/new-stream?input=${encodeURIComponent(input)}`);
  await expect(page.getByRole('heading', { level: 1, name: 'New stream' })).toBeVisible();
  await expect(page.getByLabel('Input 1 URL')).toHaveValue(input);
});
