import type { Locator, Page } from '@playwright/test';
import { expect, go, maybe, need, type OtherEditor, test } from './fixtures';

/**
 * The manual input switch (contract B) against a v2.0.1 server: from the
 * stream page and from the list, back to automatic, an input that never
 * delivers, and who gets the menu. This file alone switches the stream, one
 * test at a time, and each test leaves it automatic with its own two
 * inputs. The menu's items are found by a name anchored at its start: a
 * name holds both of the item's lines, and Back to automatic's second one
 * starts with "Input 1".
 */
test.skip(!maybe('OSC_E2E_V201'), 'needs server v2.0.1');

const name = () => need('OSC_E2E_SWITCH_STREAM');
const docPath = () => `/api/v1/streams/${name()}`;

/** What the server says of the stream now. */
async function status(other: OtherEditor): Promise<{ active_input: number; pinned_input: number; inputs: string[] }> {
  return (await other.get(`${docPath()}/status`)).data as unknown as Awaited<ReturnType<typeof status>>;
}

/**
 * Makes the stream automatic and on input 0. Activating input 0 does both.
 * Not pinned is not enough: at its start the stream takes whichever input
 * delivers first, often the second, and the server never fails back to a
 * short looped file, since each pass of it restarts the 10 s it must read.
 */
async function automatic(other: OtherEditor): Promise<void> {
  const at = async () => {
    const st = await status(other);
    return { active: st.active_input, pinned: st.pinned_input };
  };
  const want = { active: 0, pinned: -1 };
  await expect.poll(async () => (await at()).active, { timeout: 30_000 }).toBeGreaterThanOrEqual(0);
  const now = await at();
  if (now.active === want.active && now.pinned === want.pinned) return;
  const res = await other.request.post(`${docPath()}/inputs/0/activate`);
  expect([200, 202], 'activate input 0').toContain(res.status());
  await expect.poll(at, { timeout: 30_000 }).toEqual(want);
}

const toast = (page: Page, text: string | RegExp): Locator => page.locator('.toast-text').filter({ hasText: text });

/** The items of the open menu. */
const item = (page: Page, start: RegExp): Locator =>
  page.locator('.input-switch-menu').getByRole('button', { name: start });

/** Whether the element lies inside the viewport and is what is at its centre. */
const reachable = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      hit: at !== null && el.contains(at),
    };
  });

/** Opens the stream's page and returns its Now card, its status read. */
async function nowCard(page: Page): Promise<Locator> {
  await go(page, `/streams/${name()}`);
  const now = page.getByRole('region', { name: 'Now', exact: true });
  await expect(now.locator('.input-words')).toHaveText(/^Input \d of \d/, { timeout: 30_000 });
  return now;
}

/** The list, filtered to the stream alone; returns its row. */
async function soleRow(page: Page): Promise<Locator> {
  await go(page, '/streams?view=list');
  await page.getByRole('searchbox', { name: 'Filter streams' }).fill(name());
  const rows = page.locator('tr[data-name]');
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveAttribute('data-name', name());
  return rows;
}

test.beforeEach(({ otherEditor }) => automatic(otherEditor));

test('an editor switches osc-switch to input 2 and back to automatic', async ({ page, otherEditor }) => {
  const now = await nowCard(page);
  const inputs = now.locator('.now-inputs');
  await now.getByRole('button', { name: 'Switch input', exact: true }).click();
  await item(page, /^Input 2\b/).click();
  await expect(toast(page, /Switching to input 2|Input 2 is in use, pinned\./).first()).toBeVisible();
  await expect(inputs).toContainText('Input 2 of 2 · pinned', { timeout: 20_000 });
  await expect(page.getByRole('group', { name: `Recent events of ${name()}` })).toContainText(
    'Switched from input 0 to input 1 by hand',
  );
  expect((await status(otherEditor)).pinned_input).toBe(1);

  const toggle = now.getByRole('button', { name: 'Switch input', exact: true });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await item(page, /^Back to automatic\b/).click();
  await expect(inputs).toContainText(/Input 1 of 2 · [\d,]+ switch(es)?/, { timeout: 20_000 });
  await expect(inputs).not.toContainText('pinned');
  await expect.poll(async () => (await status(otherEditor)).pinned_input).toBe(-1);
});

test('a switch to a dead input ends with its error', async ({ page, otherEditor }) => {
  const before = (await otherEditor.get(docPath())).data.inputs as { url: string }[];
  const inputs = (list: unknown[]) => otherEditor.update(docPath(), (d) => ({ ...d, inputs: list }));
  const added = await inputs([...before, { url: 'http://127.0.0.1:9/never.ts', timeout_sec: 2 }]);
  expect(added.status()).toBe(200);
  try {
    const now = await nowCard(page);
    await expect(now.locator('.input-words')).toHaveText(/^Input 1 of 3/, { timeout: 30_000 });
    await now.getByRole('button', { name: 'Switch input', exact: true }).click();
    await item(page, /^Input 3\b/).click();
    // The input's own error, not only that the time ran out.
    await expect(toast(page, /^Input 3 didn't take over: .+\. The stream stayed on input 1\.$/)).toBeVisible({
      timeout: 15_000,
    });
    await expect(now.locator('.input-words')).toHaveText(/^Input 1 of 3 · [\d,]+ switch(es)?$/);
    await expect(now.getByRole('button', { name: 'Switch input', exact: true })).toBeVisible();
    // The server does not try it again: it is idle, and shown as failed, with the reason.
    const dot = now.locator('.input-dot').nth(2);
    await expect(dot).toHaveAttribute('data-state', 'idle');
    await expect(dot).toHaveAttribute('data-failed', '');
    await expect(dot).toHaveAttribute('title', /^Input 3\nFailed\n[\s\S]*Recent errors:\n.+: .+/);
    const third = page.getByRole('region', { name: 'Inputs', exact: true }).locator('tbody tr').nth(2);
    await expect(third).toContainText('Failed');
  } finally {
    expect((await inputs(before)).status()).toBe(200);
    await automatic(otherEditor);
  }
});

test.describe('a viewer', () => {
  test.use({ who: 'viewer' });

  test('a viewer has no Switch input', async ({ page }) => {
    await nowCard(page);
    await expect(page.getByRole('button', { name: /^Switch input/ })).toHaveCount(0);
    const row = await soleRow(page);
    await expect(row.locator('.input-words')).toHaveText(/^Input 1 of 2/);
    await expect(page.getByRole('button', { name: /^Switch input/ })).toHaveCount(0);
  });
});

test("the list's compact menu switches too", async ({ page, otherEditor }) => {
  const row = await soleRow(page);
  const cell = row.locator('td.st-input');
  await row.getByRole('button', { name: `Switch input of ${name()}` }).click();
  await item(page, /^Input 2\b/).click();
  await expect(toast(page, /Switching to input 2|Input 2 is in use, pinned\./).first()).toBeVisible();
  await expect(cell.locator('.input-words')).toHaveText(/^Input 2 of 2 · pinned/, { timeout: 20_000 });
  expect((await status(otherEditor)).pinned_input).toBe(1);

  await row.getByRole('button', { name: `Switch input of ${name()}` }).click();
  await item(page, /^Back to automatic\b/).click();
  await expect(cell.locator('.input-words')).toHaveText(/^Input 1 of 2 · [\d,]+ switch(es)?$/, { timeout: 20_000 });
  await expect.poll(async () => (await status(otherEditor)).pinned_input).toBe(-1);
});

/**
 * Review Focus 8. 1200 px is the narrowest width with the Input column
 * (streams.css), and the table fits its card there, so this checks the
 * upward flip and that the items can be hit; a clipped panel is a table
 * wider than its card (the Policies list on a phone).
 */
test("at 1200 px the last row's Switch input items flip up, in the viewport and hit-testable", async ({
  page,
  otherEditor,
}) => {
  const pinned = (await status(otherEditor)).pinned_input;
  await page.setViewportSize({ width: 1200, height: 800 });
  const row = await soleRow(page);
  const toggle = row.getByRole('button', { name: `Switch input of ${name()}` });
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  // The one-row page cannot be scrolled to put the row at the window's foot: the window is made to end there.
  const box = await row.boundingBox();
  if (box === null) throw new Error('the row has no box');
  await page.setViewportSize({ width: 1200, height: Math.ceil(box.y + box.height + 24) });

  await toggle.click();
  const panel = page.locator('.input-switch-menu > .dropdown-menu');
  await expect(panel).toHaveAttribute('data-placement', 'top');
  expect(await panel.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
  for (const start of [/^Input 1\b/, /^Input 2\b/]) {
    expect(await reachable(item(page, start)), String(start)).toEqual({ inside: true, hit: true });
  }

  // A scroll of the table closes it, and the focus inside it goes back to the toggle (WCAG 2.4.3).
  const second = item(page, /^Input 2\b/);
  for (let i = 0; i < 3 && !(await second.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(second).toBeFocused();
  await page.locator('.table-wrap', { has: row }).evaluate((el) => el.dispatchEvent(new Event('scroll')));
  await expect(panel).toHaveCount(0);
  await expect(toggle).toBeFocused();

  await toggle.click();
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(toggle).toBeFocused();
  expect((await status(otherEditor)).pinned_input).toBe(pinned);
});

test("at 375 px the list has no switch menu, and the stream page's items are in the viewport", async ({
  page,
  otherEditor,
}) => {
  const pinned = (await status(otherEditor)).pinned_input;
  await page.setViewportSize({ width: 375, height: 812 });
  const row = await soleRow(page);
  await expect(row).toBeVisible();
  // The toggle is there, in the Input column that CSS hides below 1200 px: no role query finds it.
  const inColumn = row.locator(`td.st-input button[aria-label="Switch input of ${name()}"]`);
  await expect(inColumn).toBeAttached({ timeout: 30_000 });
  await expect(inColumn).toBeHidden();
  await expect(page.getByRole('button', { name: `Switch input of ${name()}` })).toHaveCount(0);

  const now = await nowCard(page);
  const toggle = now.getByRole('button', { name: 'Switch input', exact: true });
  await toggle.click();
  for (const start of [/^Input 1\b/, /^Input 2\b/]) {
    const i = item(page, start);
    await i.scrollIntoViewIfNeeded();
    expect(await reachable(i), String(start)).toEqual({ inside: true, hit: true });
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('.input-switch-menu > .dropdown-menu')).toHaveCount(0);
  await expect(toggle).toBeFocused();
  expect((await status(otherEditor)).pinned_input).toBe(pinned);
});
