import type { Page } from '@playwright/test';
import { expect, go, menu, signIn, streams, test } from './fixtures';

/**
 * Carry 5 (T18, T19): the app's leave guard holds an unsaved stream edit
 * against Back, Forward, Sign out and Switch server, on Chromium and WebKit.
 *
 * The edit is the open stream's editor with one switch flipped. These
 * tests never save, so the open stream (read only for every spec) stays as
 * it is: no fixture stream of its own is needed.
 *
 * iOS Safari fires no beforeunload, so a reload or a closed tab there is
 * not asked about; the in-app guard covered here is what holds on iOS.
 * WebKit's history events are recorded as the test runs (popstate and
 * hashchange around Back across pushState entries; see e2e/README.md).
 */

const DIALOG = 'Leave without saving?';

/** The editor's status while an edit is unsaved; "No unsaved changes" does not match. */
const unsaved = (page: Page) => page.getByRole('status').filter({ hasText: /^Unsaved changes/ });

/** From the stream page: the header's Edit, then one switch flipped. */
async function dirtyEdit(page: Page): Promise<void> {
  const name = streams.open();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await dirtyHere(page);
}

/** On the editor already open: one switch flipped. */
async function dirtyHere(page: Page): Promise<void> {
  const name = streams.open();
  await expect(page.getByRole('heading', { level: 1, name: `Edit ${name}` })).toBeVisible();
  const httpts = page.getByRole('checkbox', { name: 'HTTP-TS', exact: true });
  await httpts.setChecked(!(await httpts.isChecked()));
  await expect(unsaved(page)).toBeVisible();
}

/**
 * Records popstate and hashchange, with the hash each saw, from before the
 * console's own scripts run (an init script, in the capture phase), so the
 * guard's own listener, which stops the events it holds, hides none.
 */
async function recordHistoryEvents(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __events: string[] };
    w.__events = [];
    for (const type of ['popstate', 'hashchange']) {
      addEventListener(type, () => w.__events.push(`${type} ${location.hash}`), true);
    }
  });
}

const historyEvents = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __events: string[] };
    const out = w.__events.join(', ');
    w.__events = [];
    return out;
  });

test.describe('Back', () => {
  test.use({ who: 'none' });

  test('Back asks: Stay keeps the edit, Leave goes back', async ({ page, browserName }) => {
    const name = streams.open();
    await recordHistoryEvents(page);
    await signIn(page, 'editor');
    await go(page, '/streams');
    await page.getByRole('table', { name: 'Streams' }).getByRole('link', { name, exact: true }).click();
    await dirtyEdit(page);
    await historyEvents(page);

    // Back across the pushState entry the Edit link made.
    await page.evaluate(() => history.back());
    const ask = page.getByRole('dialog', { name: DIALOG });
    await expect(ask).toBeVisible();
    await expect(ask).toContainText(`Your edits to ${name} are not saved.`);
    // Observed in Chromium and WebKit alike: popstate (the hash already the entry Back reached),
    // then hashchange, which arrives after the guard has pushed the edited page's URL back.
    const events = await historyEvents(page);
    test.info().annotations.push({ type: 'history events', description: `${browserName}: ${events}` });
    expect(events).toBe(`popstate #/streams/${name}, hashchange #/streams/${name}/edit`);
    await expect(page).toHaveURL(new RegExp(`#/streams/${name}/edit$`));
    await ask.getByRole('button', { name: 'Stay' }).click();
    await expect(ask).toHaveCount(0);
    await expect(unsaved(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`#/streams/${name}/edit$`));

    await page.evaluate(() => history.back());
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Leave and lose my edits' }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`#/streams/${name}$`));
  });
});

test('Forward asks, and Leave goes forward', async ({ page }) => {
  const name = streams.open();
  await go(page, `/streams/${name}/edit`);
  await expect(page.getByRole('heading', { level: 1, name: `Edit ${name}` })).toBeVisible();
  await go(page, '/sessions');
  await expect(page.getByRole('heading', { level: 1, name: 'Sessions' })).toBeVisible();
  await page.evaluate(() => history.back());
  // Not dirtyEdit: clicking Edit here would push an entry and cut the forward history.
  await dirtyHere(page);

  await page.evaluate(() => history.forward());
  const ask = page.getByRole('dialog', { name: DIALOG });
  await expect(ask).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#/streams/${name}/edit$`));
  await ask.getByRole('button', { name: 'Leave and lose my edits' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sessions' })).toBeVisible();
});

for (const item of ['Sign out', 'Switch server'] as const) {
  test(`${item} asks first`, async ({ page }) => {
    const name = streams.open();
    await go(page, `/streams/${name}`);
    await dirtyEdit(page);

    await menu(page, item);
    const ask = page.getByRole('dialog', { name: DIALOG });
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Stay' }).click();
    await expect(ask).toHaveCount(0);
    await expect(page.locator('.slate-username')).toBeVisible();
    await expect(unsaved(page)).toBeVisible();

    await menu(page, item);
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Leave and lose my edits' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.locator('.slate')).toHaveCount(0);
    if (item === 'Switch server') {
      // Switch server starts at the picker.
      await expect
        .poll(() => page.getByLabel('Server', { exact: true }).evaluate((el) => el === document.activeElement))
        .toBe(true);
    }
  });
}
