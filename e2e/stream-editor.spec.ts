import { randomBytes } from 'node:crypto';
import type { Locator, Page, Request } from '@playwright/test';
import { consoleUrl, expect, firstMount, go, type OtherEditor, signIn, streams, test, VOD_FILE } from './fixtures';

/**
 * The stream editor (Tasks 8b to 8d): a local draft, checks at Save, a
 * review with a diff before anything is sent, and Advanced (JSON) on the
 * same draft.
 * Every test that writes makes its own stream, osc-ed-<time base 36>, and
 * deletes it through otherEditor afterwards; no other spec's stream is
 * touched. Every test counts its PUTs to /api/v1/streams/.
 */

const DEAD = 'http://127.0.0.1:9/osc.m3u8';

/** PUTs to /api/v1/streams/ the page made, from now on. */
function countPuts(page: Page): () => number {
  let n = 0;
  page.on('request', (r: Request) => {
    if (r.method() === 'PUT' && new URL(r.url()).pathname.startsWith('/api/v1/streams/')) n++;
  });
  return () => n;
}

const unsaved = (page: Page) => page.getByRole('status').filter({ hasText: /^Unsaved changes/ });
const clean = (page: Page) => page.getByRole('status').filter({ hasText: /^No unsaved changes$/ });
const review = (page: Page) => page.getByRole('region', { name: /^Review the (save|new stream)$/ });
const summary = (page: Page) => page.locator('.editor-summary');
const navItem = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: new RegExp(`^${name}`) });

const fresh = () => `osc-ed-${Date.now().toString(36)}`;

/** A dead input URL with no break opportunity in its 200-character path. */
const LONG = `http://127.0.0.1:9/${'a'.repeat(200)}.m3u8`;

/** A random value of n hex characters: a secret for one test, never printed. */
const secret = (n: number) =>
  randomBytes(Math.ceil(n / 2))
    .toString('hex')
    .slice(0, n);

/**
 * Whether any text, attribute or input value under root holds one of the
 * secrets. A boolean, so a failure prints no secret.
 */
async function holdsSecret(root: Locator, secrets: string[]): Promise<boolean> {
  return root.evaluate((el, ss) => {
    const parts: string[] = [el.textContent ?? ''];
    for (const n of [el, ...el.querySelectorAll('*')]) {
      for (const a of n.attributes) parts.push(a.value);
      if (n instanceof HTMLInputElement || n instanceof HTMLTextAreaElement) parts.push(n.value);
    }
    const all = parts.join('\n');
    return ss.some((s) => all.includes(s));
  }, secrets);
}

/** The review is open and its diff has loaded: side by side, or below 576 px one unified view. */
async function reviewLoaded(page: Page): Promise<void> {
  const doc = review(page).getByRole('region', { name: 'The document' });
  const wide = (page.viewportSize()?.width ?? 1280) >= 576;
  await expect(doc.locator(wide ? '.cm-mergeView' : '.diff-unified .cm-editor')).toBeVisible();
}

/** No part of the review is wider than its column: long lines wrap or scroll inside. */
async function blocksFit(page: Page): Promise<void> {
  const over = await review(page)
    .locator('.editor-review-block')
    .evaluateAll((els) =>
      els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent?.slice(0, 40)),
    );
  expect(over).toEqual([]);
}

async function remove(other: OtherEditor, name: string): Promise<void> {
  await other.request.delete(`/api/v1/streams/${name}`);
}

async function openEditor(page: Page, name: string): Promise<void> {
  await go(page, `/streams/${name}/edit`);
  await expect(page.getByRole('heading', { level: 1, name: `Edit ${name}` })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Input 1 URL' })).toBeVisible();
}

test.describe('the stream editor', () => {
  let name = '';

  test.afterEach(async ({ otherEditor }) => {
    if (name !== '') await remove(otherEditor, name);
    name = '';
  });

  test('New stream, then the 8b and 8c sections round-trip, in two steps, secrets write-only', async ({
    page,
    otherEditor,
  }) => {
    // Three sign-ins after a reload: under a full parallel run each may wait out a throttle,
    // so each gets 120 s and the test 5 min. What it asserts is unchanged.
    test.setTimeout(300_000);
    const puts = countPuts(page);
    const vod = `${await firstMount(otherEditor)}://${VOD_FILE}`;
    name = fresh();

    // 1–3: create it, disabled, through the review.
    await go(page, '/new-stream');
    await page.getByRole('textbox', { name: 'Name' }).fill(name);
    await page.getByRole('button', { name: 'Add input' }).click();
    await page.getByRole('textbox', { name: 'Input 1 URL' }).fill(vod);
    await page.getByRole('checkbox', { name: /^Disabled/ }).check();
    await page.getByRole('button', { name: 'Create stream' }).click();
    await expect(review(page)).toBeVisible();
    expect(puts()).toBe(0);
    await expect(review(page).getByLabel('Nothing yet')).toBeAttached();
    await expect(review(page)).toContainText('Input 1 added');
    await review(page).getByRole('button', { name: 'Create stream' }).click();
    await expect(page).toHaveURL(new RegExp(`#/streams/${name}$`));
    expect(puts()).toBe(1);

    // 4: one field in each 8b section.
    await page.getByRole('link', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Edit ${name}` })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Template' })).toHaveValue('');
    await expect(page.getByRole('checkbox', { name: /^Disabled/ })).toBeChecked();
    await page.getByRole('button', { name: 'Add input' }).click();
    await page.getByRole('textbox', { name: 'Input 2 URL' }).fill(DEAD);
    await page.getByRole('textbox', { name: 'Start limit (s)' }).nth(1).fill('7');
    await page.getByRole('button', { name: 'Move input 2 up' }).click();
    await page.getByRole('textbox', { name: 'Language tag' }).fill('vi');
    await page.getByRole('checkbox', { name: 'HLS', exact: true }).check();
    await page.getByRole('checkbox', { name: 'DASH', exact: true }).check();

    // 5: Save shows the review; nothing is sent.
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(review(page)).toBeVisible();
    expect(puts()).toBe(1);
    await expect(review(page)).toContainText('Input 1 moved to 2');
    await expect(review(page)).toContainText('HLS: Off → On');
    await expect(review(page).getByRole('region', { name: 'The document' })).toContainText('"audio_language": "vi"');

    // 6: Back to edit keeps the draft.
    await review(page).getByRole('button', { name: 'Back to edit' }).click();
    await expect(page.getByRole('textbox', { name: 'Language tag' })).toHaveValue('vi');
    await expect(unsaved(page)).toBeVisible();

    // 7: Save, Confirm save: one PUT.
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await review(page).getByRole('button', { name: 'Confirm save' }).click();
    await expect(page.getByText('Saved: the stream stays disabled.')).toBeVisible();
    await expect(clean(page)).toBeVisible();
    expect(puts()).toBe(2);

    // 8: after a reload (which signs out: credentials live in memory) every control shows what was saved.
    await page.reload();
    // Signed out, the page goes to /login by itself; signing in there then opens the address again.
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
    await signIn(page, 'editor', `${consoleUrl()}#/streams/${name}/edit`, 120_000);
    await expect(page.getByRole('textbox', { name: 'Input 1 URL' })).toHaveValue(DEAD);
    await expect(page.getByRole('textbox', { name: 'Start limit (s)' }).first()).toHaveValue('7');
    await expect(page.getByRole('textbox', { name: 'Language tag' })).toHaveValue('vi');
    await expect(page.getByRole('checkbox', { name: 'HLS', exact: true })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'DASH', exact: true })).toBeChecked();

    // 9: the server agrees.
    const doc = (await otherEditor.get(`/api/v1/streams/${name}`)).data as {
      inputs?: { url: string; timeout_sec?: number }[];
      audio_language?: string;
      outputs?: Record<string, unknown>;
    };
    expect(doc.inputs?.map((i) => i.url)).toEqual([DEAD, vod]);
    expect(doc.inputs?.[0]?.timeout_sec).toBe(7);
    expect(doc.audio_language).toBe('vi');
    expect(doc.outputs?.hls).toBe(true);
    expect(doc.outputs?.dash).toBe(true);

    // 10: the 8c controls: advanced options of input 1, protection, a push, DVR and thumbnail.
    const V1 = secret(24);
    const V2 = secret(16);
    const V3 = secret(12);
    const PUSH = `rtmp://127.0.0.1:9/live/${V3}`;
    await page.getByText('Advanced options for input 1').click();
    await page.getByRole('textbox', { name: 'MPEG-TS program' }).first().fill('1');
    const headers1 = page.getByRole('group', { name: 'Headers of input 1' });
    await headers1.getByRole('button', { name: 'Add header' }).click();
    await expect(headers1.getByRole('textbox', { name: 'Header name 1' })).toBeFocused();
    await headers1.getByRole('textbox', { name: 'Header name 1' }).fill('X-Osc');
    await headers1.getByLabel('Value of header 1').fill(V1);
    await headers1.getByRole('button', { name: 'Add header' }).click();
    await page.getByRole('checkbox', { name: 'SRT', exact: true }).check();
    await page.getByLabel('SRT passphrase').fill(V2);
    await page.getByRole('button', { name: 'Add push destination' }).click();
    await page.getByRole('textbox', { name: 'Push 1 URL' }).fill(PUSH);
    await page.getByRole('textbox', { name: 'Keep for (hours)' }).fill('2');
    await page.getByRole('textbox', { name: 'Size cap (MB)' }).fill('200');
    await page.getByRole('textbox', { name: 'Seconds between shots' }).fill('30');
    await page.getByRole('textbox', { name: 'Height (px)' }).fill('240');
    await page.getByRole('textbox', { name: 'JPEG quality' }).fill('70');

    // 11: the empty header row is refused at Save; nothing is sent.
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(summary(page)).toContainText('Give the header a name, or remove the row.');
    const hname2 = headers1.getByRole('textbox', { name: 'Header name 2' });
    await expect(hname2).toHaveAttribute('aria-invalid', 'true');
    await expect(hname2).toHaveAccessibleDescription(/Give the header a name, or remove the row\./);
    await expect(review(page)).toHaveCount(0);
    expect(puts()).toBe(2);

    // 12: remove it; the review names what changed and shows no secret.
    await headers1.getByRole('button', { name: 'Remove header 2' }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reviewLoaded(page);
    await expect(review(page)).toContainText('SRT passphrase: set');
    await expect(review(page)).toContainText('Input 1, header X-Osc: added');
    expect(await holdsSecret(review(page), [V1, V2, V3]), 'a secret in the review').toBe(false);
    expect(await holdsSecret(page.locator('html'), [V1, V2, V3]), 'a secret on the page at the review').toBe(false);
    await review(page).getByRole('button', { name: 'Confirm save' }).click();
    await expect(page.getByText('Saved: the stream stays disabled.')).toBeVisible();
    expect(puts()).toBe(3);
    // The form re-renders from the saved record: the secrets are masks now, and the typed values are gone.
    await expect(page.getByLabel('SRT passphrase')).toHaveValue('xxxxx');
    expect(await holdsSecret(page.locator('html'), [V1, V2, V3]), 'a secret on the page after a save').toBe(false);

    // 13: after a reload the secrets show as xxxxx, nowhere as typed.
    await page.reload();
    await signIn(page, 'editor', `${consoleUrl()}#/streams/${name}/edit`, 120_000);
    await expect(page.getByRole('textbox', { name: 'Input 1 URL' })).toHaveValue(DEAD);
    await page.getByText('Advanced options for input 1').click();
    await expect(page.getByRole('textbox', { name: 'MPEG-TS program' }).first()).toHaveValue('1');
    await expect(headers1.getByRole('textbox', { name: 'Header name 1' })).toHaveValue('X-Osc');
    await expect(headers1.getByLabel('Value of header 1')).toHaveValue('xxxxx');
    await expect(headers1.getByRole('button', { name: 'Replace' })).toBeVisible();
    await expect(page.getByLabel('SRT passphrase')).toHaveValue('xxxxx');
    await expect(page.getByRole('textbox', { name: 'Push 1 URL' })).toHaveValue(
      `rtmp://127.0.0.1:9/live/${V3.slice(0, 2)}xxxxx`,
    );
    await expect(page.getByRole('textbox', { name: 'Keep for (hours)' })).toHaveValue('2');
    await expect(page.getByRole('textbox', { name: 'Size cap (MB)' })).toHaveValue('200');
    await expect(page.getByRole('textbox', { name: 'Seconds between shots' })).toHaveValue('30');
    await expect(page.getByRole('textbox', { name: 'Height (px)' })).toHaveValue('240');
    await expect(page.getByRole('textbox', { name: 'JPEG quality' })).toHaveValue('70');
    expect(await holdsSecret(page.locator('html'), [V1, V2, V3]), 'a secret on the page').toBe(false);

    // 14: a second save sends the masks back: the stored secrets stay.
    await page.getByRole('textbox', { name: 'JPEG quality' }).fill('71');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await review(page).getByRole('button', { name: 'Confirm save' }).click();
    await expect(page.getByText('Saved: the stream stays disabled.')).toBeVisible();
    expect(puts()).toBe(4);
    await expect(page.getByRole('textbox', { name: 'JPEG quality' })).toHaveValue('71');
    expect(await holdsSecret(page.locator('html'), [V1, V2, V3]), 'a secret on the page after a second save').toBe(
      false,
    );

    // 15: the server agrees, and echoes no secret.
    const res8c = await otherEditor.get(`/api/v1/streams/${name}`);
    const doc8c = res8c.data as {
      inputs?: { url: string; program?: number; headers?: Record<string, string> }[];
      outputs?: { srt?: boolean; srt_passphrase?: string; push?: { url: string }[] };
      dvr?: { retention_hours?: number; max_size_mb?: number };
      thumbnail?: { interval_sec?: number; height?: number; quality?: number };
    };
    expect(doc8c.inputs?.[0]?.program).toBe(1);
    expect(doc8c.inputs?.[0]?.headers).toEqual({ 'X-Osc': 'xxxxx' });
    expect(doc8c.outputs?.srt).toBe(true);
    expect(doc8c.outputs?.srt_passphrase).toBe('xxxxx');
    expect(doc8c.outputs?.push).toEqual([{ url: `rtmp://127.0.0.1:9/live/${V3.slice(0, 2)}xxxxx` }]);
    expect(doc8c.dvr).toEqual({ retention_hours: 2, max_size_mb: 200 });
    expect(doc8c.thumbnail).toEqual({ interval_sec: 30, height: 240, quality: 71 });
    expect(
      [V1, V2, V3].some((v) => JSON.stringify(res8c.data).includes(v)),
      'a secret in the API',
    ).toBe(false);

    // 16: a changed URL can't keep its stored header: Save refuses, and sends nothing.
    await page.getByRole('textbox', { name: 'Input 1 URL' }).fill('http://127.0.0.1:9/other.m3u8');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(headers1.getByLabel('Value of header 1')).toHaveAccessibleDescription(
      /This input's URL changed: type this header's value again, or set the URL back\./,
    );
    expect(puts()).toBe(4);
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await expect(clean(page)).toBeVisible();

    // 17: the 8d controls: one rung from a quality preset, the audio, and a text watermark.
    const tc = page.getByRole('region', { name: 'Transcoder' });
    await tc.getByRole('button', { name: 'Add rendition' }).click();
    const rung1 = tc.getByRole('listitem').filter({ hasText: 'Rendition 1' });
    await expect(rung1.getByRole('textbox', { name: 'Label' })).toBeFocused();
    await rung1.getByRole('combobox', { name: 'Quality preset' }).selectOption('480p');
    await expect(rung1.getByRole('textbox', { name: 'Height (px)' })).toHaveValue('480');
    await expect(rung1.getByRole('textbox', { name: 'Bitrate (kbit/s)', exact: true })).toHaveValue('1200');
    await rung1.getByRole('textbox', { name: 'Label' }).fill('sd');
    await rung1.getByRole('combobox', { name: 'Encoder', exact: true }).selectOption('x264');
    await tc.getByRole('textbox', { name: 'Audio bitrate (kbit/s)' }).fill('128');
    await tc.getByRole('combobox', { name: 'Channels' }).selectOption({ label: '2 (stereo)' });
    const wm = page.getByRole('region', { name: 'Watermark' });
    await wm.getByRole('radio', { name: 'Text' }).click();
    await wm.getByRole('textbox', { name: 'Text' }).fill('osc %H:%M');
    await wm.getByRole('radio', { name: 'Bottom right' }).check();
    await wm.getByRole('textbox', { name: 'Opacity (%)' }).fill('60');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reviewLoaded(page);
    expect(puts()).toBe(4);
    // The review lists the rung and the watermark; the stream is disabled, so nothing restarts.
    await expect(review(page)).toContainText('Rendition 1 added: sd');
    await expect(review(page)).toContainText('Text: None → osc %H:%M');
    await expect(review(page)).toContainText('It stays disabled');
    await expect(review(page)).not.toContainText('The transcoder restarts');
    // Step 14's toast stays 8 s: it must be gone, or it would pass for this save's.
    await expect(page.getByText('Saved: the stream stays disabled.')).toHaveCount(0, { timeout: 15_000 });
    await review(page).getByRole('button', { name: 'Confirm save' }).click();
    await expect(page.getByText('Saved: the stream stays disabled.')).toBeVisible();
    expect(puts()).toBe(5);

    // 18: after a reload the rung's summary reads what was saved, and the server agrees.
    await page.reload();
    await signIn(page, 'editor', `${consoleUrl()}#/streams/${name}/edit`, 120_000);
    // A server older than v2.0.1 has no policies route, and its summary names the height only.
    const older = (await otherEditor.request.get('/api/v1/policies')).status() === 404;
    const line = older ? 'sd · 480p · 1200 kbit/s' : 'sd · auto×480 · 1200 kbit/s';
    await expect(tc.getByText(line, { exact: true })).toBeVisible();
    await expect(wm.getByRole('textbox', { name: 'Text' })).toHaveValue('osc %H:%M');
    await expect(wm.getByRole('radio', { name: 'Bottom right' })).toBeChecked();
    await expect(wm.getByRole('textbox', { name: 'Opacity (%)' })).toHaveValue('60');
    await expect(tc.getByRole('textbox', { name: 'Audio bitrate (kbit/s)' })).toHaveValue('128');
    await expect(tc.getByRole('combobox', { name: 'Channels' })).toHaveValue('2');
    const doc8d = (await otherEditor.get(`/api/v1/streams/${name}`)).data as { transcode?: unknown };
    expect(doc8d.transcode).toEqual({
      renditions: [{ label: 'sd', height: 480, bitrate_kbps: 1200, encoder: 'x264' }],
      audio: { bitrate_kbps: 128, channels: 2 },
      watermark: { text: 'osc %H:%M', position: 'br', opacity_pct: 60 },
    });
  });

  test('a header refused by the server lands on its row', async ({ page, otherEditor }) => {
    name = fresh();
    const res = await otherEditor.request.put(`/api/v1/streams/${name}`, {
      data: JSON.stringify({ name, disabled: true, inputs: [{ url: 'http://127.0.0.1:9/x.m3u8' }] }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(res.status(), 'create the test stream').toBeLessThan(300);
    const puts = countPuts(page);
    await openEditor(page, name);
    await page.getByText('Advanced options for input 1').click();
    await page.getByRole('button', { name: 'Add header' }).click();
    await page.getByRole('textbox', { name: 'Header name 1' }).fill('Host');
    await page.getByLabel('Value of header 1').fill('example.test');
    const put = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/v1/streams/${name}`),
    );
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await review(page).getByRole('button', { name: 'Confirm save' }).click();
    expect((await put).status()).toBe(422);
    expect(puts()).toBe(1);
    const hname = page.getByRole('textbox', { name: 'Header name 1' });
    await expect(hname).toHaveAttribute('aria-invalid', 'true');
    await expect(navItem(page, 'Inputs')).toContainText('1 error');
    await expect(summary(page)).toBeFocused();
    await summary(page).getByRole('button').first().click();
    await expect(hname).toBeFocused();
  });

  test.describe('on a stream of its own', () => {
    test.beforeEach(async ({ otherEditor }) => {
      name = fresh();
      const vod = `${await firstMount(otherEditor)}://${VOD_FILE}`;
      const res = await otherEditor.request.put(`/api/v1/streams/${name}`, {
        data: JSON.stringify({ name, disabled: true, inputs: [{ url: vod }, { url: DEAD }], outputs: { hls: true } }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(res.status(), 'create the test stream').toBeLessThan(300);
    });

    test('Save with no change sends nothing', async ({ page }) => {
      const puts = countPuts(page);
      await openEditor(page, name);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('Nothing to save.')).toBeVisible();
      await expect(review(page)).toHaveCount(0);
      expect(puts()).toBe(0);
    });

    test('a client check sends nothing; removing the bad rows leaves nothing to save', async ({ page }) => {
      const puts = countPuts(page);
      await openEditor(page, name);
      await page.getByRole('button', { name: 'Add input' }).click();
      await page.getByRole('button', { name: 'Add input' }).click();
      await page.getByRole('textbox', { name: 'Start limit (s)' }).nth(2).fill('abc');

      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(summary(page).getByRole('heading', { name: '3 problems to fix before saving' })).toBeVisible();
      await expect(summary(page)).toBeFocused();
      expect(puts()).toBe(0);
      for (const n of [3, 4]) {
        const url = page.getByRole('textbox', { name: `Input ${n} URL` });
        await expect(url).toHaveAttribute('aria-invalid', 'true');
        await expect(url).toHaveAccessibleDescription(/Give this input a URL, or remove it\./);
      }
      await expect(page.getByRole('textbox', { name: 'Start limit (s)' }).nth(2)).toHaveAccessibleDescription(
        /A whole number from 0 to 300\./,
      );
      await expect(navItem(page, 'Inputs')).toContainText('3 errors');

      await summary(page).getByRole('button').first().click();
      await expect(page.getByRole('textbox', { name: 'Input 3 URL' })).toBeFocused();

      await page.getByRole('button', { name: 'Remove input 4' }).click();
      await expect(summary(page).getByRole('heading', { name: '2 problems to fix before saving' })).toBeVisible();
      await expect(navItem(page, 'Inputs')).toContainText('2 errors');
      await page.getByRole('button', { name: 'Remove input 3' }).click();
      await expect(summary(page)).toHaveCount(0);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('Nothing to save.')).toBeVisible();
      expect(puts()).toBe(0);
    });

    test('a bad rung is refused before any request', async ({ page }) => {
      const puts = countPuts(page);
      await openEditor(page, name);
      const tc = page.getByRole('region', { name: 'Transcoder' });
      await tc.getByRole('button', { name: 'Add rendition' }).click();
      const rung1 = tc.getByRole('listitem').filter({ hasText: 'Rendition 1' });
      const label = rung1.getByRole('textbox', { name: 'Label' });
      await label.fill('bad label');
      // Closed again, so the summary line has to open it.
      await rung1.locator('summary').click();
      await expect(label).toBeHidden();

      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(summary(page)).toContainText(
        'Transcoder: Rendition 1: Label: A label follows the stream name rule.',
      );
      await expect(navItem(page, 'Transcoder')).toContainText('1 error');
      // Edited and in error at once: neither badge covers the section's name, in the narrowest nav beside the cards.
      for (const width of [992, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(navItem(page, 'Transcoder')).toContainText('edited');
        const [title, ...badges] = await navItem(page, 'Transcoder')
          .locator('span')
          .evaluateAll((els) =>
            els.map((el) => {
              const range = document.createRange();
              range.selectNodeContents(el);
              const text = range.getBoundingClientRect();
              const { left, top, right, bottom } = el.matches('.badge') ? el.getBoundingClientRect() : text;
              return { left, top, right, bottom };
            }),
          );
        if (title === undefined) throw new Error('the nav item has no title');
        expect(badges).toHaveLength(2);
        const covers = badges.filter(
          (b) => b.left < title.right && title.left < b.right && b.top < title.bottom && title.top < b.bottom,
        );
        expect(covers, `badges over the title at ${width} px`).toEqual([]);
      }
      await expect(review(page)).toHaveCount(0);
      expect(puts()).toBe(0);
      await summary(page).getByRole('button').first().click();
      await expect(label).toBeFocused();
      await expect(label).toHaveAttribute('aria-invalid', 'true');
    });

    test('a 422 lands on its control', async ({ page }) => {
      const puts = countPuts(page);
      await openEditor(page, name);
      await page.getByRole('textbox', { name: 'Input 1 URL' }).fill('publish://');
      await page.getByRole('textbox', { name: 'Input 2 URL' }).fill('publish://');
      const put = page.waitForResponse(
        (r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/v1/streams/${name}`),
      );
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await review(page).getByRole('button', { name: 'Confirm save' }).click();
      expect((await put).status()).toBe(422);
      expect(puts()).toBe(1);

      await expect(review(page)).toHaveCount(0);
      const url2 = page.getByRole('textbox', { name: 'Input 2 URL' });
      await expect(url2).toHaveAttribute('aria-invalid', 'true');
      await expect(url2).toHaveAccessibleDescription(/repeated/);
      await expect(navItem(page, 'Inputs')).toContainText('1 error');
      await expect(summary(page)).toBeFocused();

      await page.getByRole('button', { name: 'Discard changes' }).click();
      await expect(clean(page)).toBeVisible();
      await expect(url2).not.toHaveAttribute('aria-invalid', 'true');
      await expect(url2).toHaveValue(DEAD);
    });

    test('Advanced (JSON) saves in two steps', async ({ page }) => {
      const puts = countPuts(page);
      await openEditor(page, name);
      await page.getByRole('button', { name: 'Edit as JSON' }).click();
      await addLanguage(page);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(review(page)).toContainText('Language tag: Not declared → en');
      expect(puts()).toBe(0);
      await review(page).getByRole('button', { name: 'Confirm save' }).click();
      await expect(clean(page)).toBeVisible();
      expect(puts()).toBe(1);
      await expect(page.getByRole('textbox', { name: 'Language tag' })).toHaveValue('en');
    });

    test('Advanced (JSON) meets the merge when another editor saved meanwhile', async ({ page, otherEditor }) => {
      const puts = countPuts(page);
      await openEditor(page, name);
      await page.getByRole('button', { name: 'Edit as JSON' }).click();
      await addLanguage(page);

      // The page's read that holds the other editor's change: a read already
      // in flight when the change lands answers with the old record.
      const reread = page.waitForResponse(
        async (r) =>
          r.request().method() === 'GET' &&
          new URL(r.url()).pathname === `/api/v1/streams/${name}` &&
          r.ok() &&
          (await r.text()).includes('"dash"'),
      );
      const res = await otherEditor.update(`/api/v1/streams/${name}`, (d) => ({
        ...d,
        outputs: { ...(d.outputs ?? {}), dash: true },
      }));
      expect(res.status()).toBe(200);
      await reread;
      const doc = page.getByRole('textbox', { name: 'Stream document (JSON)' });
      await expect(doc).toContainText('"audio_language": "en"');
      await expect(doc).not.toContainText('"dash"');

      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(review(page)).toContainText('This stream was saved elsewhere after you began');
      await expect(review(page)).toContainText('Language tag: Not declared → en');
      await expect(review(page)).not.toContainText('DASH');
      const put = page.waitForResponse(
        (r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/v1/streams/${name}`),
      );
      await review(page).getByRole('button', { name: 'Confirm save' }).click();
      expect((await put).status()).toBe(412);
      expect(puts()).toBe(1);
      const merge = page.getByRole('dialog', { name: 'Changed since you opened it' });
      await expect(merge).toBeVisible();
      await merge.getByRole('button', { name: 'Discard mine' }).click();
      await expect(merge).toHaveCount(0);
      // Discard mine lands in the form (JSON is left too), with the other editor's change.
      await expect(page.getByRole('button', { name: 'Back to the form' })).toHaveCount(0);
      await expect(page.getByRole('checkbox', { name: 'DASH', exact: true })).toBeChecked();
      await expect(clean(page)).toBeVisible();
      expect(puts()).toBe(1);
    });

    test('the editor, its summary and the review fit a 375 px screen', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      const fits = async () =>
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
      await openEditor(page, name);
      await fits();
      // A refused Save: the summary's lines wrap.
      await page.getByRole('textbox', { name: 'Input 1 URL' }).fill('');
      await page.getByRole('textbox', { name: 'Start limit (s)' }).first().fill('a-long-value-that-is-not-a-number');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(summary(page)).toBeFocused();
      await fits();
      // The review, with its unified diff (a phone) and a change line holding a
      // long unbroken URL, measured once the diff has loaded.
      await page.getByRole('button', { name: 'Discard changes' }).click();
      await page.getByRole('textbox', { name: 'Language tag' }).fill('vi');
      await page.getByRole('textbox', { name: 'Input 1 URL' }).fill(LONG);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await reviewLoaded(page);
      await expect(review(page)).toContainText(LONG);
      await fits();
      await blocksFit(page);
    });

    test('a setting only a newer server knows is named, fits a phone, and a save sends it back', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      // The server under test has no such key: the reads gain one, and the write is answered here.
      const extra = { zz_new_setting: { mode: 'low' } };
      const sent: unknown[] = [];
      for (const path of [`/api/v1/streams/${name}`, `/api/v1/streams/${name}/resolved`])
        await page.route(
          (u) => u.pathname === path,
          async (route) => {
            if (route.request().method() === 'PUT') {
              const stream = route.request().postDataJSON();
              sent.push(stream);
              await route.fulfill({ json: { stream, applied: 'live' } });
              return;
            }
            const res = await route.fetch();
            await route.fulfill({ response: res, json: { ...(await res.json()), ...extra } });
          },
        );
      await openEditor(page, name);
      const note = page.locator('.editor-unknown');
      await expect(note).toContainText('zz_new_setting');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
      await page.getByRole('textbox', { name: 'Language tag' }).fill('vi');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await review(page).getByRole('button', { name: 'Confirm save' }).click();
      await expect.poll(() => sent.length).toBe(1);
      expect(sent[0]).toMatchObject({ name, audio_language: 'vi', ...extra });
    });

    test('a long value in the review wraps inside its column on a wide screen', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openEditor(page, name);
      await page.getByRole('textbox', { name: 'Input 1 URL' }).fill(LONG);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await reviewLoaded(page);
      await expect(review(page)).toContainText(LONG);
      await blocksFit(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
    });

    test('Edit <section> opens the editor at that section', async ({ page }) => {
      await go(page, `/streams/${name}`);
      await page.getByRole('link', { name: 'Edit Outputs' }).click();
      await expect(page).toHaveURL(/\?section=outputs$/);
      await expect(page.getByRole('heading', { name: 'Outputs', exact: true })).toBeFocused();
    });
  });

  test.describe('as a viewer', () => {
    test.use({ who: 'viewer' });

    test("a viewer can't open the editor", async ({ page }) => {
      await go(page, `/streams/${streams.open()}/edit`);
      await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
      await go(page, `/streams/${streams.open()}`);
      await expect(page.getByRole('heading', { level: 1, name: streams.open() })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
      await expect(page.getByRole('link', { name: /^Edit / })).toHaveCount(0);
    });
  });
});

/** In Stream document (JSON): "audio_language": "en" as the first key, typed by keystrokes. */
async function addLanguage(page: Page): Promise<void> {
  const doc = page.getByRole('textbox', { name: 'Stream document (JSON)' });
  const first = doc.locator('.cm-line').first();
  await expect(first).toHaveText('{');
  await first.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('"audio_language": "en",');
  await expect(doc).toContainText('"audio_language": "en"');
}
