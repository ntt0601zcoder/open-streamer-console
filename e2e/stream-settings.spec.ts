import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { expect, go, LADDER, maybe, type OtherEditor, streams, test } from './fixtures';

/**
 * The settings server v2.0.1 gained last, from the stream editor to the
 * stream page: the title, the description and the tags, the live
 * segments, a push's name and switch, and on a ladder the renditions
 * recorded, the gain, no B-frames and the watermark's margins. Each test
 * runs a stream of its own (osc-ed-…) and deletes it.
 */
test.skip(!maybe('OSC_E2E_V201'), 'needs server v2.0.1');

const DEAD = 'http://127.0.0.1:9/osc.m3u8';

const review = (page: Page) => page.getByRole('region', { name: 'Review the save' });
const effects = (page: Page) => review(page).getByRole('region', { name: 'What should happen' });
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();
const card = (page: Page, name: string): Locator => page.getByRole('region', { name, exact: true });
const box = (page: Page, name: string): Locator => page.getByRole('textbox', { name, exact: true });

let name = '';
const path = () => `/api/v1/streams/${name}`;

async function make(other: OtherEditor, doc: Record<string, unknown>): Promise<void> {
  name = `osc-ed-${Date.now().toString(36)}`;
  const res = await other.request.put(path(), {
    data: JSON.stringify({ ...doc, name }),
    headers: { 'Content-Type': 'application/json' },
  });
  // The document holds a secret: the status alone is compared.
  expect(res.status(), 'create the test stream').toBe(201);
}

test.afterEach(async ({ otherEditor }) => {
  if (name !== '') await otherEditor.request.delete(path());
  name = '';
});

async function openEditor(page: Page): Promise<void> {
  await go(page, `/streams/${name}/edit`);
  await expect(page.getByRole('heading', { level: 1, name: `Edit ${name}` })).toBeVisible();
  await expect(box(page, 'Title')).toBeVisible();
}

/** Confirms the review and waits for the toast that says what the server did. */
async function confirm(page: Page, toast: string): Promise<void> {
  await review(page).getByRole('button', { name: 'Confirm save' }).click();
  await expect(page.locator('.toast-text').filter({ hasText: toast }).last()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('status').filter({ hasText: /^No unsaved changes$/ })).toBeVisible();
}

const doc = async (other: OtherEditor) => (await other.get(path())).data;
/** The state of each push, as the server's status names it. */
const pushStates = async (other: OtherEditor) =>
  ((await other.get(`${path()}/status`)).data.pushes as { name?: string; state: string }[] | undefined)?.map((p) => [
    p.name,
    p.state,
  ]);

test('a title, a description and tags in any script touch nothing that runs, and show on the stream page', async ({
  page,
  otherEditor,
}) => {
  await make(otherEditor, { inputs: [{ url: DEAD }], outputs: { hls: true } });
  const title = 'Cổng trước 東京 🎥';
  const lines = 'Gọi phòng trực: số 12\nالبوابة الأمامية';
  await openEditor(page);
  await box(page, 'Title').fill(title);
  await box(page, 'Description').fill(lines);
  await box(page, 'Tags').fill('ngoài trời, HD');
  await save(page);
  await expect(review(page)).toContainText(`Title: None → ${title}`);
  await expect(effects(page)).toContainText('nothing that runs is touched');
  await confirm(page, 'Nothing that runs was touched.');
  expect(await doc(otherEditor)).toMatchObject({ title, description: lines, tags: ['ngoài trời', 'HD'] });

  await go(page, `/streams/${name}`);
  const general = card(page, 'General');
  await expect(general).toContainText(title);
  await expect(general).toContainText('ngoài trời, HD');
  // Two lines on the page too.
  const prose = general.locator('[data-path="description"] .sc-prose');
  expect(await prose.textContent()).toBe(lines);
  await expect(prose).toHaveCSS('white-space-collapse', 'preserve-breaks');
});

test('live segments reach the running stream, and more than 300 s of them are refused before any request', async ({
  page,
  otherEditor,
}) => {
  await make(otherEditor, { inputs: [{ url: DEAD }], outputs: { hls: true } });
  await openEditor(page);
  const live = card(page, 'Live segments');
  await expect(live).toContainText('A playlist lists about 12 s.');
  await box(page, 'Segment length (s)').fill('10');
  await box(page, 'Segments listed').fill('60');
  await save(page);
  await expect(page.locator('.editor-summary')).toContainText('Segments of 10 s, 60 of them, are 600 s');
  await box(page, 'Segments listed').fill('12');
  await expect(live).toContainText('A playlist lists about 120 s.');
  await save(page);
  await expect(effects(page)).toContainText('Applied to the running stream: its viewers keep playing.');
  await confirm(page, 'Saved: applied as live');
  expect((await doc(otherEditor)).live).toEqual({ segment_sec: 10, window_segments: 12 });
  await go(page, `/streams/${name}`);
  await expect(card(page, 'Live segments')).toContainText('About 120 s');
});

test('two pushes that show alike take names, and one is switched off with its key kept', async ({
  page,
  otherEditor,
  noleak,
}) => {
  test.setTimeout(120_000);
  // Two keys that show alike: only their first two characters are shown.
  const keys = [0, 1].map(() => `ab${randomBytes(12).toString('hex')}`);
  for (const k of keys) noleak.addSentinel(k);
  const app = 'rtmp://127.0.0.1:9/live/';
  await make(otherEditor, {
    inputs: [{ url: DEAD }],
    outputs: { hls: true, push: [{ url: app + keys[0] }, { url: app + keys[1], disabled: true }] },
  });
  await openEditor(page);
  const push = card(page, 'Push destinations');
  const on = (i: number) => push.getByRole('checkbox', { name: `Push ${i} is on` });
  await expect(push).toContainText('Push 1 and Push 2 show the same URL');
  await expect(on(2)).not.toBeChecked();

  // One off and the other on: the server can't tell a moved target from a switched one, and says so on both URLs.
  await on(1).uncheck();
  await on(2).check();
  await save(page);
  await expect(review(page).getByRole('region', { name: 'Check these' })).toContainText(
    'save one of the two changes first',
  );
  await review(page).getByRole('button', { name: 'Confirm save' }).click();
  for (const i of [1, 2]) {
    await expect(box(page, `Push ${i} URL`)).toHaveAttribute('aria-invalid', 'true');
    await expect(box(page, `Push ${i} URL`)).toHaveAccessibleDescription(/holds the redaction mask/);
  }
  await page.getByRole('button', { name: 'Discard changes' }).click();

  // With names, each keeps its own key.
  await box(page, 'Push 1 name').fill('Kênh chính');
  await box(page, 'Push 2 name').fill('Dự phòng');
  await expect(push).not.toContainText('show the same URL');
  await save(page);
  await expect(review(page)).toContainText('Push 1: Name: None → Kênh chính');
  await expect(effects(page)).toContainText('No push reconnects.');
  await confirm(page, 'Saved: applied as outputs');
  await on(1).uncheck();
  await on(2).check();
  await save(page);
  await expect(review(page)).toContainText('Push 1 (Kênh chính): switched off');
  await expect(review(page)).toContainText('Push 2 (Dự phòng): switched on');
  await confirm(page, 'Saved: applied as outputs');
  expect((await doc(otherEditor)).outputs?.push).toEqual([
    { url: `${app}abxxxxx`, name: 'Kênh chính', disabled: true },
    { url: `${app}abxxxxx`, name: 'Dự phòng' },
  ]);
  await expect.poll(async () => (await pushStates(otherEditor))?.[0]).toEqual(['Kênh chính', 'disabled']);

  await go(page, `/streams/${name}`);
  const row = card(page, 'Push destinations').getByRole('row').filter({ hasText: 'Kênh chính' });
  await expect(row).toContainText('Switched off');
});

test('the labels to record are read on one line, on a phone and on a PC', async ({ page, otherEditor }) => {
  // Disabled, so that a server with no transcoder takes the ladder.
  await make(otherEditor, {
    disabled: true,
    inputs: [{ url: DEAD }],
    outputs: { hls: true },
    transcode: {
      renditions: [
        { label: '720p', codec: 'h264', height: 720, bitrate_kbps: 2500 },
        { label: '360p', codec: 'h264', height: 360, bitrate_kbps: 800 },
      ],
    },
    dvr: { retention_hours: 1, renditions: ['720p', '360p'] },
  });
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await openEditor(page);
    const picks = card(page, 'Recording (DVR)').locator('.editor-picks .form-check');
    await expect(picks).toHaveText(['720p', '360p']);
    for (const pick of await picks.all()) {
      const { lines, height } = await pick.evaluate((label) => {
        const text = document.createRange();
        text.selectNodeContents(label.querySelector('.form-check-label') as Element);
        return {
          lines: new Set([...text.getClientRects()].map((r) => Math.round(r.top))).size,
          height: label.getBoundingClientRect().height,
        };
      });
      expect(lines, `lines of a label at ${width} px`).toBe(1);
      expect(height, `a target of at least 24 px at ${width} px`).toBeGreaterThanOrEqual(24);
    }
  }
});

test('on a ladder: what is recorded, the gain and the margins apply live, and no B-frames restarts the transcoder', {
  tag: LADDER,
}, async ({ page, otherEditor }) => {
  test.setTimeout(240_000);
  const { data } = await otherEditor.get(`/api/v1/streams/${streams.ladder()}`);
  await make(otherEditor, { ...data, dvr: { retention_hours: 1 } });
  await expect
    .poll(async () => (await otherEditor.get(`${path()}/status`)).data.state, { timeout: 60_000 })
    .toBe('running');
  await openEditor(page);
  await expect(box(page, 'Key frame every')).toHaveAccessibleDescription(/segments end only at a key frame/);

  const dvr = card(page, 'Recording (DVR)');
  await dvr.getByRole('radio', { name: 'Choose' }).click();
  await dvr.getByRole('checkbox', { name: '720p' }).uncheck();
  await box(page, 'Gain (dB)').fill('-2.5');
  await card(page, 'Watermark').getByRole('radio', { name: 'Text', exact: true }).click();
  await box(page, 'Text').fill('OSC');
  await box(page, 'Margin from the side (%)').fill('0');
  await box(page, 'Margin from the top or bottom (%)').fill('2.5');
  await save(page);
  await expect(effects(page)).toContainText('The audio moves to the new level with no break.');
  await expect(effects(page)).toContainText('The recording goes on with the new renditions from the next segment.');
  await confirm(page, 'Saved: applied as live');
  const saved = await doc(otherEditor);
  expect(saved.dvr).toEqual({ retention_hours: 1, renditions: ['360p'] });
  expect(saved.transcode).toMatchObject({
    audio: { gain_db: -2.5 },
    watermark: { text: 'OSC', margin_x_pct: 0, margin_y_pct: 2.5 },
  });

  const rung = card(page, 'Transcoder').locator('.rung').nth(1);
  await rung.locator('summary').click();
  await rung.getByRole('combobox', { name: 'B-frames' }).selectOption({ label: 'None' });
  await save(page);
  await expect(review(page)).toContainText('Rendition 2: B-frames: Encoder default (2) → None');
  await expect(effects(page)).toContainText('The transcoder restarts with the new settings');
  await confirm(page, 'Saved: applied as rebuild');
  const ladder = ((await doc(otherEditor)).transcode as { renditions: { b_frames?: number }[] }).renditions;
  expect(ladder.map((r) => r.b_frames)).toEqual([undefined, 0]);

  // Reopened, None is None and not the default: nothing is left to save.
  await go(page, `/streams/${name}`);
  await expect(card(page, 'Transcoder')).toContainText('-2.5 dB');
  await expect(card(page, 'Recording (DVR)')).toContainText('360p');
  await openEditor(page);
  await save(page);
  await expect(page.getByText('Nothing to save.')).toBeVisible();
});
