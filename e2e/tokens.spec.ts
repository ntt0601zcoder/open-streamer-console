import { expect, go, streams, test } from './fixtures';

/** Minting (R-CN9, R-CN13): shown once, gone after close; publish tokens for editors only. */

test.describe('as the token user', () => {
  test.use({ who: 'token' });

  test('lands on Tokens and mints once for an allowed stream', async ({ page, noleak }) => {
    const name = streams.open();
    await expect(page).toHaveURL(/#\/tokens$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Tokens' })).toBeVisible();
    // No publish option for a token user.
    await expect(page.getByRole('radio', { name: 'Publish' })).toHaveCount(0);

    await page.getByLabel('Stream', { exact: true }).selectOption(name);
    await page.getByRole('button', { name: 'Mint', exact: true }).click();
    const shown = page.locator('.mint-token-text');
    await expect(shown).toBeVisible();
    const token = (await shown.textContent()) ?? '';
    // The mint dialog's open state is the one place a token may show (noleak's exemption).
    const end = noleak.allowToken(token);
    expect(token.length).toBeGreaterThan(16);
    await expect(
      page.getByText(`Copy it now: it won't be shown again. Anyone with it can play ${name} until`),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(shown).toHaveCount(0);
    end();
    expect(await page.content()).not.toContain(token);
  });
});

test('an editor is offered publish tokens', async ({ page }) => {
  await go(page, '/tokens');
  await expect(page.getByRole('heading', { level: 1, name: 'Tokens' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Play', exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Publish', exact: true })).toBeVisible();
});
