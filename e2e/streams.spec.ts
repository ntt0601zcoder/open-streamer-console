import type { Page } from '@playwright/test';
import { expect, firstMount, go, streams, templateOf, test, VOD_FILE } from './fixtures';

/**
 * Streams (R-CN13): the list, raw beside resolved, the editor's save flow
 * (outputs, the 412 merge view, secrets), C-2's inheritance confirm and the
 * viewer's read-only view. The three OSC_E2E_EDIT_STREAM tests write the
 * same stream, so they run in one serial describe (R3-1); every other test
 * here only reads, or writes its own stream.
 */

async function openStream(page: Page, name: string): Promise<void> {
  await go(page, `/streams/${name}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function openTab(page: Page, label: string): Promise<void> {
  await page.getByRole('tab', { name: label, exact: true }).click();
  await expect(page.getByRole('tab', { name: label, exact: true })).toHaveAttribute('aria-selected', 'true');
}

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
  await openTab(page, 'Document');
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
    await openTab(page, 'Edit');
    await page.getByRole('checkbox', { name: 'DASH', exact: true }).setChecked(!dash);
    await expect(page.getByRole('tab', { name: 'Edit (unsaved)' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved: applied as outputs')).toBeVisible();
    const after = await otherEditor.get(`/api/v1/streams/${name}`);
    expect(after.data.outputs?.dash === true).toBe(!dash);
  });

  test('another editor saves first: the save gets the 412 merge view', async ({ page, otherEditor }) => {
    const name = streams.edit();
    await openStream(page, name);
    await openTab(page, 'Edit');
    const httpts = page.getByRole('checkbox', { name: 'HTTP-TS', exact: true });
    await httpts.setChecked(!(await httpts.isChecked()));
    await expect(page.getByRole('tab', { name: 'Edit (unsaved)' })).toBeVisible();

    // The other editor: a GET for the ETag, then a PUT with If-Match. No browser context, no feed.
    const res = await otherEditor.update(`/api/v1/streams/${name}`, (d) => ({
      ...d,
      audio_language: d.audio_language === 'en' ? 'vi' : 'en',
    }));
    expect(res.status()).toBe(200);

    const put = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/v1/streams/${name}`),
    );
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect((await put).status()).toBe(412);
    const merge = page.getByRole('dialog', { name: 'Changed since you opened it' });
    await expect(merge).toBeVisible();
    await expect(merge.getByText('Stored', { exact: true })).toBeVisible();
    await expect(merge.getByText('Yours', { exact: true })).toBeVisible();
    await merge.getByRole('button', { name: 'Discard mine' }).click();
    await expect(merge).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Edit', exact: true })).toBeVisible();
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
    await openTab(page, 'JSON');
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
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved: applied as live')).toBeVisible();

    // The header is still there, masked: xxxxx sent back kept the stored value (the
    // harness also checks, at stop, that the value is still in the config file).
    const after = (await otherEditor.get(`/api/v1/streams/${name}`)).data.inputs as Input[];
    expect(after[at]?.headers).toEqual(masked);
    expect(after[at]?.timeout_sec).toBe(next);
  });
});

test('turning DASH on for a stream that inherits outputs asks first, and keeps play_auth', async ({
  page,
  otherEditor,
}) => {
  const name = streams.inherit();
  const raw = await otherEditor.get(`/api/v1/streams/${name}`);
  expect(raw.data.outputs, 'the fixture inherits outputs').toBeUndefined();
  await openStream(page, name);
  await openTab(page, 'Edit');
  await page.getByRole('checkbox', { name: 'DASH', exact: true }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const ask = page.getByRole('dialog', { name: 'Stop inheriting outputs?' });
  await expect(ask).toBeVisible();
  await expect(ask).toContainText(`This stream will stop inheriting outputs from template ${raw.data.template}.`);
  await ask.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved: applied as outputs')).toBeVisible();

  const resolved = await otherEditor.get(`/api/v1/streams/${name}/resolved`);
  expect(resolved.data.outputs?.dash).toBe(true);
  expect(resolved.data.outputs?.play_auth).toBe(true);
});

test.describe('as a viewer', () => {
  test.use({ who: 'viewer' });

  test('a viewer sees no Edit', async ({ page }) => {
    await openStream(page, streams.open());
    await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Document' })).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Edit/ })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'JSON' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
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
