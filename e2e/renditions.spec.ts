import type { Locator, Page } from '@playwright/test';
import { type Doc, expect, go, maybe, need, type OtherEditor, test } from './fixtures';

/**
 * Rendition fields and their checks against a v2.0.1 server with a
 * transcoder. The ladder stream itself is only read (stream-stats.spec
 * measures it): each test edits a copy of its own, which runs, and deletes
 * it.
 */
test.skip(!maybe('OSC_E2E_LADDER_STREAM'), 'needs a transcoder (OSV2_TRANSCODER)');

type Rung = Record<string, unknown> & { label: string };

const COPY = 'osc-ladder-e2e';
const path = `/api/v1/streams/${COPY}`;

const REBUILD = 'The transcoder restarts with the new settings: every viewer reconnects';
const AV1_REFUSED = 'AV1 cannot go out on HTTP-TS: turn those outputs off, or choose H.264 or H.265.';
const AV1_FMP4 = 'With HLS on, AV1 renditions are served only as fMP4 (cmaf/)';
const DEFAULTS = 'No effect on the running stream: these are the defaults.';

const toast = (page: Page, text: string): Locator => page.locator('.toast-text').filter({ hasText: text });
const review = (page: Page) => page.getByRole('region', { name: 'Review the save' });
const rungsOf = (d: Doc) => (d.transcode as { renditions: Rung[] }).renditions;

/** Makes the copy and waits until it runs. */
async function copyLadder(other: OtherEditor): Promise<void> {
  const { data } = await other.get(`/api/v1/streams/${need('OSC_E2E_LADDER_STREAM')}`);
  const made = await other.request.put(path, {
    data: JSON.stringify({ ...data, name: COPY }),
    headers: { 'Content-Type': 'application/json' },
  });
  expect(made.status(), 'copy the ladder stream').toBe(201);
  await expect.poll(async () => (await other.get(`${path}/status`)).data.state, { timeout: 60_000 }).toBe('running');
}

/** Opens the copy's editor and the rung at index; returns the Transcoder card and that rung. */
async function openRung(page: Page, index: number): Promise<{ card: Locator; rung: Locator }> {
  await go(page, `/streams/${COPY}/edit`);
  const card = page.getByRole('region', { name: 'Transcoder' });
  const rung = card.locator('.rung').nth(index);
  await rung.locator('summary').click();
  await expect(rung.getByRole('combobox', { name: 'Codec' })).toBeVisible();
  return { card, rung };
}

const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();

test.describe('a copy of the ladder stream', () => {
  test.beforeEach(({ otherEditor }) => copyLadder(otherEditor));
  test.afterEach(async ({ otherEditor }) => {
    await otherEditor.request.delete(path);
  });

  test('the editor offers per-codec choices and checks them at Save', async ({ page, otherEditor }) => {
    test.setTimeout(180_000);
    // The 360p rung: the smaller of the two to encode in software.
    const { rung } = await openRung(page, 1);
    const codec = rung.getByRole('combobox', { name: 'Codec' });
    await expect(codec).toHaveValue('');
    await expect(rung.getByRole('combobox', { name: 'Level' })).toBeVisible();
    await expect(rung.getByRole('combobox', { name: 'B-frames' })).toBeVisible();
    await codec.selectOption('av1');
    await expect(rung.getByRole('combobox', { name: 'Level' })).toHaveCount(0);
    await expect(rung.getByRole('combobox', { name: 'B-frames' })).toHaveCount(0);

    // HTTP-TS cannot carry it: Save says so on the rung's codec, and sends nothing.
    await save(page);
    await expect(codec).toHaveAttribute('aria-invalid', 'true');
    await expect(codec).toHaveAccessibleDescription(new RegExp(AV1_REFUSED.replaceAll('.', '\\.')));
    await expect(review(page)).toHaveCount(0);

    await page.getByRole('checkbox', { name: 'HTTP-TS', exact: true }).uncheck();
    await save(page);
    await expect(review(page)).toContainText('Rendition 2: Codec: H.264');
    await expect(review(page).getByRole('region', { name: 'What should happen' })).toContainText(REBUILD);
    await expect(review(page).getByRole('region', { name: 'Check these' })).toContainText(AV1_FMP4);
    await review(page).getByRole('button', { name: 'Confirm save' }).click();
    await expect(toast(page, 'Saved: applied as rebuild. Its viewers reconnected.')).toBeVisible({ timeout: 30_000 });

    const stored = (await otherEditor.get(path)).data;
    expect(rungsOf(stored)[1]?.codec).toBe('av1');
    // The server encodes it: the rung's codecs string says AV1.
    await expect
      .poll(
        async () => {
          const st = (await otherEditor.get(`${path}/status`)).data as { renditions?: Rung[] };
          return String(st.renditions?.[1]?.codecs ?? '');
        },
        { timeout: 60_000 },
      )
      .toMatch(/^av01\./);
  });

  test('writing a default is no change', async ({ page, otherEditor }) => {
    // The other way round: the copy writes codec: h264, the default by its name; the editor's
    // H.264 (default) leaves it out. Choosing another codec first makes the choice a change.
    expect(rungsOf((await otherEditor.get(path)).data)[0]?.codec).toBe('h264');
    const { rung } = await openRung(page, 0);
    const codec = rung.getByRole('combobox', { name: 'Codec' });
    await codec.selectOption('h265');
    await codec.selectOption({ label: 'H.264 (default)' });
    await save(page);
    await expect(review(page).getByRole('region', { name: 'What should happen' })).toContainText(DEFAULTS);
    await expect(review(page)).not.toContainText(REBUILD);
    await review(page).getByRole('button', { name: 'Confirm save' }).click();
    await expect(toast(page, 'Saved: applied as unchanged')).toBeVisible();
    expect(rungsOf((await otherEditor.get(path)).data)[0]).not.toHaveProperty('codec');
  });

  /**
   * NVENC encodes no H.265 B-frames on some GPUs, and fewer than asked on
   * others: the only way to a cap is to ask such a GPU, so the copy does.
   * The contract's H.265 stream is encoded in software and never has one.
   */
  test('bframes_capped shows as information when the GPU caps', async ({ page, otherEditor }) => {
    test.setTimeout(150_000);
    const put = await otherEditor.update(path, (d) => ({
      ...d,
      transcode: {
        renditions: [{ label: '360p', height: 360, bitrate_kbps: 800, codec: 'h265', encoder: 'nvenc', b_frames: 3 }],
      },
    }));
    expect(put.status()).toBe(200);
    type Status = { renditions?: Rung[]; transcoder?: { bframes_capped?: number } };
    const status = async () => (await otherEditor.get(`${path}/status`)).data as Status;
    // Encoding: its cap, or its fallback to software where there is no NVENC, is known by then.
    await expect
      .poll(async () => String((await status()).renditions?.[0]?.codecs ?? ''), { timeout: 60_000 })
      .toMatch(/^hvc1\./);
    const capped = (await status()).transcoder?.bframes_capped ?? 0;
    test.skip(capped === 0, 'no B-frame cap here: it needs a GPU whose NVENC encodes fewer than asked');

    await go(page, `/streams/${COPY}`);
    const card = page.getByRole('region', { name: 'Transcoder' });
    const note = card.getByText(/B-frame caps?: the GPU's NVENC encodes fewer B-frames than asked/);
    await expect(note).toBeVisible();
    // Information, not a warning.
    await expect(card.locator('.alert')).toHaveCount(0);
  });
});
