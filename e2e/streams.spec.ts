import type { Page } from '@playwright/test';
import { expect, firstMount, go, streams, templateOf, test, VOD_FILE } from './fixtures';

/**
 * Streams (R-CN13): the list, raw beside resolved, the editor's save flow
 * (outputs, the 412 merge view, secrets), C-2's inheritance confirm,
 * Disable/Enable on a stream of its own and the viewer's read-only view. The three OSC_E2E_EDIT_STREAM tests write the
 * same stream, so they run in one serial describe (R3-1); every other test
 * here only reads, or writes its own stream.
 */

async function openStream(page: Page, name: string): Promise<void> {
  await go(page, `/streams/${name}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** From the stream page: the header's Edit, to the editor (the form and its JSON on one page). */
async function openEditor(page: Page, name: string): Promise<void> {
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Edit ${name}` })).toBeVisible();
}

/** Save, then Confirm save in the review: the editor's two steps. */
async function saveAndConfirm(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const review = page.getByRole('region', { name: 'Review the save' });
  await expect(review).toBeVisible();
  await review.getByRole('button', { name: 'Confirm save' }).click();
}

/** The editor's status while an edit is unsaved; "No unsaved changes" does not match. */
const unsaved = (page: Page) => page.getByRole('status').filter({ hasText: /^Unsaved changes/ });

test('the list shows the open, protected and runtime streams', async ({ page }) => {
  await go(page, '/streams');
  const table = page.getByRole('table', { name: 'Streams' });
  for (const name of [streams.open(), streams.protected()]) {
    await expect(table.getByRole('link', { name, exact: true })).toBeVisible();
  }
  const runtime = streams.runtime();
  if (runtime !== undefined) {
    await expect(table.locator(`tr[data-name="${runtime}"]`).getByText('Runtime')).toBeVisible();
  }
});

test('the protected stream shows its raw record beside the resolved one', async ({ page, otherEditor }) => {
  const prot = await templateOf(otherEditor, streams.protected());
  await openStream(page, streams.protected());
  await page.getByText('Documents: as written and as it runs').click();
  const raw = page.getByRole('region', { name: 'As written' }).locator('pre');
  const resolved = page.getByRole('region', { name: 'As it runs' }).locator('pre');
  // As written: the template and its own units, no outputs; as it runs: the template's outputs filled in.
  await expect(raw).toContainText(`"template": "${prot}"`);
  await expect(raw).not.toContainText('"outputs"');
  await expect(resolved).toContainText('"play_auth": true');
  await expect(resolved).toContainText('"srt_passphrase": "xxxxx"');
  await expect(page.locator('tr[data-unit="outputs"]')).toContainText(`inherited from ${prot}`);
  await expect(page.locator('tr[data-unit="inputs"]')).toContainText('own');
});

test.describe('the edit stream', () => {
  test.describe.configure({ mode: 'serial' });

  test('an outputs edit is applied as outputs', async ({ page, otherEditor }) => {
    const name = streams.edit();
    const before = await otherEditor.get(`/api/v1/streams/${name}`);
    const dash = before.data.outputs?.dash === true;
    await openStream(page, name);
    await openEditor(page, name);
    await page.getByRole('checkbox', { name: 'DASH', exact: true }).setChecked(!dash);
    await expect(unsaved(page)).toBeVisible();
    await saveAndConfirm(page);
    await expect(page.getByText('Saved: applied as outputs')).toBeVisible();
    const after = await otherEditor.get(`/api/v1/streams/${name}`);
    expect(after.data.outputs?.dash === true).toBe(!dash);
  });

  test('another editor saves first: the save gets the 412 merge view', async ({ page, otherEditor }) => {
    const name = streams.edit();
    await openStream(page, name);
    await openEditor(page, name);
    const httpts = page.getByRole('checkbox', { name: 'HTTP-TS', exact: true });
    await httpts.setChecked(!(await httpts.isChecked()));
    await expect(unsaved(page)).toBeVisible();

    // The other editor: a GET for the ETag, then a PUT with If-Match. No browser context, no feed.
    const res = await otherEditor.update(`/api/v1/streams/${name}`, (d) => ({
      ...d,
      audio_language: d.audio_language === 'en' ? 'vi' : 'en',
    }));
    expect(res.status()).toBe(200);

    const put = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/v1/streams/${name}`),
    );
    await saveAndConfirm(page);
    expect((await put).status()).toBe(412);
    const merge = page.getByRole('dialog', { name: 'Changed since you opened it' });
    await expect(merge).toBeVisible();
    await expect(merge.getByText('Stored', { exact: true })).toBeVisible();
    await expect(merge.getByText('Yours', { exact: true })).toBeVisible();
    await merge.getByRole('button', { name: 'Discard mine' }).click();
    await expect(merge).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: /^No unsaved changes/ })).toBeVisible();
  });

  test('the header secret shows xxxxx, and a JSON save typed by keystrokes keeps it', async ({ page, otherEditor }) => {
    const name = streams.edit();
    // The input with the header secret, and its header names, as the API shows them (masked).
    type Input = { headers?: Record<string, string>; timeout_sec?: number };
    const before = (await otherEditor.get(`/api/v1/streams/${name}`)).data.inputs as Input[];
    const at = before.findIndex((i) => i.headers !== undefined && Object.keys(i.headers).length > 0);
    expect(at, 'the edit stream has an input with a header').toBeGreaterThanOrEqual(0);
    const masked = Object.fromEntries(Object.keys(before[at]?.headers ?? {}).map((k) => [k, 'xxxxx']));
    expect(before[at]?.headers).toEqual(masked);

    await openStream(page, name);
    await openEditor(page, name);
    await page.getByRole('button', { name: 'Edit as JSON' }).click();
    const editor = page.getByRole('textbox', { name: 'Stream document (JSON)' });
    for (const k of Object.keys(masked)) await expect(editor).toContainText(`"${k}": "xxxxx"`);

    // Carry 6: real keystrokes in CodeMirror. Select that input's timeout and type over it.
    const old = before[at]?.timeout_sec ?? 0;
    expect(old, "the header input sets timeout_sec (the contract's)").toBeGreaterThan(0);
    const next = old < 300 ? old + 1 : old - 1;
    const line = editor.locator('.cm-line', { hasText: new RegExp(`"timeout_sec": ${old},?$`) });
    await expect(line, 'one input of the edit stream has this timeout_sec').toHaveCount(1);
    await line.click();
    await page.keyboard.press('End');
    if (((await line.textContent()) ?? '').endsWith(',')) await page.keyboard.press('ArrowLeft');
    for (let i = 0; i < String(old).length; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(String(next));
    await expect(editor).toContainText(`"timeout_sec": ${next}`);
    await saveAndConfirm(page);
    await expect(page.getByText('Saved: applied as live')).toBeVisible();

    // The header is still there, masked: xxxxx sent back kept the stored value (the
    // harness also checks, at stop, that the value is still in the config file).
    const after = (await otherEditor.get(`/api/v1/streams/${name}`)).data.inputs as Input[];
    expect(after[at]?.headers).toEqual(masked);
    expect(after[at]?.timeout_sec).toBe(next);
  });
});

test('turning DASH on for a stream that inherits outputs says so in the review, and keeps play_auth', async ({
  page,
  otherEditor,
}) => {
  const name = streams.inherit();
  const raw = await otherEditor.get(`/api/v1/streams/${name}`);
  expect(raw.data.outputs, 'the fixture inherits outputs').toBeUndefined();
  await openStream(page, name);
  await openEditor(page, name);
  await page.getByRole('checkbox', { name: 'DASH', exact: true }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  // The confirm is the review's Inheritance part (Task 8b): it says so before anything is sent.
  const review = page.getByRole('region', { name: 'Review the save' });
  await expect(review).toBeVisible();
  await expect(review).toContainText(`This stream will stop inheriting outputs from template ${raw.data.template}.`);
  await expect(review.getByRole('button', { name: 'Keep inheriting outputs' })).toBeVisible();
  await review.getByRole('button', { name: 'Confirm save' }).click();
  await expect(page.getByText('Saved: applied as outputs')).toBeVisible();

  const resolved = await otherEditor.get(`/api/v1/streams/${name}/resolved`);
  expect(resolved.data.outputs?.dash).toBe(true);
  expect(resolved.data.outputs?.play_auth).toBe(true);
});

test.describe('as a viewer', () => {
  test.use({ who: 'viewer' });

  test('a viewer sees no Edit', async ({ page }) => {
    const name = streams.open();
    await openStream(page, name);
    await expect(page.getByRole('region', { name: 'Outputs' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Disable', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
    // The editor's route is for editors: a viewer lands on the Dashboard.
    await go(page, `/streams/${name}/edit`);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
});

test.describe('Disable and Enable', () => {
  let name = '';

  test.beforeEach(async ({ otherEditor }) => {
    name = `osc-st-${Date.now().toString(36)}`;
    const made = await otherEditor.request.put(`/api/v1/streams/${name}`, {
      data: JSON.stringify({
        inputs: [{ url: `${await firstMount(otherEditor)}://${VOD_FILE}` }],
        outputs: { hls: true },
      }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(made.status()).toBe(201);
  });

  test.afterEach(async ({ otherEditor }) => {
    await otherEditor.request.delete(`/api/v1/streams/${name}`);
  });

  test('Disable and Enable round-trip on its own stream', async ({ page, otherEditor }) => {
    await openStream(page, name);
    await page.getByRole('button', { name: 'Disable', exact: true }).click();
    const off = page.getByRole('dialog', { name: `Disable ${name}?` });
    await off.getByRole('button', { name: 'Disable', exact: true }).click();
    await expect(page.getByText('Disabled: the stream stopped')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enable', exact: true })).toBeVisible();
    expect((await otherEditor.get(`/api/v1/streams/${name}`)).data.disabled).toBe(true);
    const lamp = page.locator('.sd-meta .lamp');
    await expect(lamp).toContainText('disabled');

    await page.getByRole('button', { name: 'Enable', exact: true }).click();
    const on = page.getByRole('dialog', { name: `Enable ${name}?` });
    await on.getByRole('button', { name: 'Enable', exact: true }).click();
    await expect(page.getByText('Enabled: the stream started')).toBeVisible();
    expect((await otherEditor.get(`/api/v1/streams/${name}`)).data).not.toHaveProperty('disabled');
    await expect(lamp).not.toContainText('disabled');
  });
});

/**
 * Task 8a: a stream whose only input is refused (nothing listens on port 9)
 * is marked Exhausted, on the list and on its page, with its last error's
 * part and time. The stream is made for this test alone, with no output.
 */
test.describe('Stream health', () => {
  let name = '';

  test.beforeEach(async ({ otherEditor }) => {
    name = `osc-ex-${Date.now().toString(36)}`;
    const made = await otherEditor.request.put(`/api/v1/streams/${name}`, {
      data: JSON.stringify({ inputs: [{ url: 'http://127.0.0.1:9/osc.m3u8' }] }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(made.status()).toBe(201);
  });

  test.afterEach(async ({ otherEditor }) => {
    await otherEditor.request.delete(`/api/v1/streams/${name}`);
  });

  test('a stream whose only input fails shows Exhausted and its last error', async ({ page }) => {
    await go(page, '/streams');
    const row = page.getByRole('table', { name: 'Streams' }).locator(`tr[data-name="${name}"]`);
    await expect(row.locator('td.st-state')).toContainText('Exhausted', { timeout: 30_000 });
    const health = row.locator('td.st-health');
    await expect(health.getByText('Input 1', { exact: true })).toBeVisible();
    await expect(health.locator('time')).toHaveText(/(ago|just now)$/);

    await row.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page.locator('.sd-meta')).toContainText('Exhausted');
    await expect(page.getByRole('region', { name: 'Now' })).toContainText('No input in use · 1 of 1 failed');
  });
});

/**
 * Carry 4 (T12): the list's Delete sends no If-Match, and the real server
 * takes it. The stream is made for this test alone, through otherEditor.
 */
test('a stream deleted from the list goes, with no If-Match', async ({ page, otherEditor }) => {
  const name = `osc-del-${Date.now().toString(36)}`;
  const made = await otherEditor.request.put(`/api/v1/streams/${name}`, {
    data: JSON.stringify({
      inputs: [{ url: `${await firstMount(otherEditor)}://${VOD_FILE}` }],
      outputs: { hls: true },
    }),
    headers: { 'Content-Type': 'application/json' },
  });
  expect(made.status()).toBe(201);

  const deletes: (string | undefined)[] = [];
  page.on('request', (r) => {
    if (r.method() === 'DELETE' && new URL(r.url()).pathname === `/api/v1/streams/${name}`) {
      deletes.push(r.headers()['if-match']);
    }
  });
  await go(page, '/streams');
  const table = page.getByRole('table', { name: 'Streams' });
  await table.getByRole('button', { name: `Delete ${name}` }).click();
  const ask = page.getByRole('dialog', { name: `Delete ${name}?` });
  await ask.getByLabel(`Type ${name} to confirm`).fill(name);
  await ask.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(`Deleted ${name}`)).toBeVisible();
  await expect(table.getByRole('link', { name, exact: true })).toHaveCount(0);
  expect(deletes).toEqual([undefined]);
  expect((await otherEditor.request.get(`/api/v1/streams/${name}`)).status()).toBe(404);
});
