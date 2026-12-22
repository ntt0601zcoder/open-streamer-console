import { expect, firstMount, go, maybe, type OtherEditor, test, VOD_FILE } from './fixtures';

/**
 * What server v2.0.1 gained last, on the list and on a stream's page: the
 * title, the description and the tags, a push destination's name and switch, and
 * Restart. Each test makes its own stream, osc-set-…, and deletes it.
 */
test.skip(!maybe('OSC_E2E_V201'), 'needs server v2.0.1');

let name = '';
const path = () => `/api/v1/streams/${name}`;

/** Makes the test's stream: the fixture file, HLS on, and doc's keys. */
async function make(other: OtherEditor, doc: Record<string, unknown> = {}): Promise<void> {
  name = `osc-set-${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const made = await other.request.put(path(), {
    data: JSON.stringify({
      inputs: [{ url: `${await firstMount(other)}://${VOD_FILE}` }],
      outputs: { hls: true },
      ...doc,
    }),
    headers: { 'Content-Type': 'application/json' },
  });
  expect(made.status(), await made.text()).toBe(201);
}

test.afterEach(async ({ otherEditor }) => {
  if (name !== '') await otherEditor.request.delete(path());
  name = '';
});

test('a title and tags on the list, found by either, and by the tag in the address', async ({ page, otherEditor }) => {
  const mark = Date.now().toString(36);
  await make(otherEditor, {
    title: `Kênh Bóng Đá ${mark}`,
    description: 'Dòng một\nDòng <b>hai</b>',
    tags: [`thể thao ${mark}`, 'HD'],
  });
  await go(page, '/streams?view=list');
  const rows = page.locator('tr[data-name]');
  const row = page.locator(`tr[data-name="${name}"]`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  const search = page.getByRole('searchbox', { name: 'Filter streams' });
  for (const text of [`bong da ${mark}`, name]) {
    await search.fill(text);
    await expect(rows, text).toHaveCount(1);
    await expect(row.getByRole('link', { name: `Kênh Bóng Đá ${mark} ${name}` })).toBeVisible();
  }
  await search.fill('');
  await page.getByRole('button', { name: 'Tags', exact: true }).click();
  await page.getByRole('checkbox', { name: `thể thao ${mark}` }).check();
  await expect(rows).toHaveCount(1);
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).getAll('tag')).toEqual([`thể thao ${mark}`]);

  // The stream's page and back: the list is filtered still.
  await row.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Kênh Bóng Đá ${mark} ${name}` })).toBeVisible();
  await expect(page.locator('.sd-description p')).toHaveText('Dòng một\nDòng <b>hai</b>', { useInnerText: true });
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Tags: 1' })).toBeVisible();
  await expect(rows).toHaveCount(1);
  // And a tag on the page opens the list by it.
  await go(page, `/streams/${name}`);
  await page
    .getByRole('list', { name: 'Tags' })
    .getByRole('link', { name: `thể thao ${mark}` })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Streams' })).toBeVisible();
  await expect(rows).toHaveCount(1);
});

test('the name beside a title is one word: it goes to the next line whole', async ({ page, otherEditor }) => {
  await make(otherEditor, { title: 'Kênh Bóng Đá Việt Nam trực tiếp' });
  /** The lines that the name beside the title takes in holder. */
  const lines = async (path: string, holder: string) => {
    await go(page, path);
    const shown = page.locator(`${holder} .st-title-name`);
    await expect(shown).toHaveText(name, { timeout: 20_000 });
    return shown.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    });
  };
  for (const width of [375, 1200, 1440, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await lines('/streams?view=list', `tr[data-name="${name}"]`), `${width} px, the list`).toBe(1);
    expect(await lines('/streams?view=grid', `.stream-card[data-name="${name}"]`), `${width} px, the grid`).toBe(1);
    expect(await lines(`/streams/${name}`, 'h1'), `${width} px, the page`).toBe(1);
  }
});

test('a push destination is switched off and on, and keeps its key', async ({ page, otherEditor, noleak }) => {
  const key = `osc-key-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  noleak.addSentinel(key);
  // Nothing listens on port 9: the target fails until it is off.
  const url = (app: string) => `rtmp://127.0.0.1:9/${app}/${key}`;
  await make(otherEditor, { outputs: { hls: true, push: [{ url: url('a'), name: 'Dự phòng' }, { url: url('b') }] } });
  await go(page, `/streams/${name}`);
  const list = page.getByRole('list', { name: 'Push destinations' });
  const target = list.getByRole('listitem').first();
  const box = list.getByRole('checkbox', { name: 'Dự phòng' });
  await expect(box).toBeChecked({ timeout: 20_000 });
  await expect(target).toContainText(/[1-9]\d* failures?/, { timeout: 30_000 });

  await box.click();
  const off = page.getByRole('dialog', { name: 'Switch off Dự phòng?' });
  await expect(off).toContainText('No viewer and no other destination is touched.');
  await off.getByRole('button', { name: 'Switch off' }).click();
  await expect(page.getByText('Dự phòng is switched off.')).toBeVisible();
  await expect(box).not.toBeChecked();
  await expect(target).toContainText('switched off');
  await expect(target).not.toContainText('failure');
  await expect(list.getByRole('checkbox', { name: 'Push 2' })).toBeChecked();
  await expect(list.getByRole('listitem').nth(1)).toContainText(/failures?/, { timeout: 30_000 });
  type Status = { pushes: { state: string; failures: number }[] };
  const pushes = async () => ((await otherEditor.get(`${path()}/status`)).data as unknown as Status).pushes;
  await expect.poll(async () => (await pushes())[0]).toMatchObject({ state: 'disabled', failures: 0 });

  await box.click();
  await page.getByRole('dialog', { name: 'Switch on Dự phòng?' }).getByRole('button', { name: 'Switch on' }).click();
  await expect(page.getByText('Dự phòng is switched on.')).toBeVisible();
  await expect(box).toBeChecked();
  // It connects again with the key it had: a mask stored as the URL would be refused at the PUT.
  await expect.poll(async () => (await pushes())[0]?.state, { timeout: 20_000 }).not.toBe('disabled');
});

test('Restart asks, then the stream runs a new generation', async ({ page, otherEditor }) => {
  await make(otherEditor);
  const status = async () =>
    (await otherEditor.get(`${path()}/status`)).data as unknown as {
      generation: number;
      state: string;
      restarts: number;
    };
  await expect.poll(async () => (await status()).state, { timeout: 30_000 }).toBe('running');
  const before = (await status()).generation;
  await go(page, `/streams/${name}`);
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: `Restart ${name}?` });
  await dlg.getByRole('button', { name: 'Restart' }).click();
  await expect(page.getByText(`Restarting ${name}: it runs again as soon as an input delivers.`)).toBeVisible();
  await expect(page.getByRole('group', { name: `Recent events of ${name}` })).toContainText('Restarted by hand');
  // The event refreshes the page: the new generation shows, and no failure is counted for it.
  const now = page.getByRole('region', { name: 'Now', exact: true });
  await expect(now).toContainText(new RegExp(`Generation${before + 1} · 0 rebuilt for edits · 0 restarted`), {
    timeout: 30_000,
  });
  await expect.poll(async () => (await status()).state, { timeout: 30_000 }).toBe('running');
  expect((await status()).restarts).toBe(0);
});

test.describe('a viewer', () => {
  test.use({ who: 'viewer' });

  test('sees the labels and the push destinations, and changes nothing', async ({ page, otherEditor }) => {
    await make(otherEditor, {
      title: 'Phòng tin',
      outputs: { hls: true, push: [{ url: 'rtmp://127.0.0.1:9/a/b', name: 'Dự phòng', disabled: true }] },
    });
    await go(page, `/streams/${name}`);
    await expect(page.getByRole('heading', { level: 1, name: `Phòng tin ${name}` })).toBeVisible();
    const list = page.getByRole('list', { name: 'Push destinations' });
    await expect(list).toContainText('Dự phòng');
    await expect(list).toContainText('switched off');
    await expect(list.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Restart' })).toHaveCount(0);
  });
});
