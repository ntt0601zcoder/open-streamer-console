import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import {
  expect,
  firstMount,
  go,
  maybe,
  mediaOrigin,
  need,
  type OtherEditor,
  soleCard,
  test,
  VOD_FILE,
} from './fixtures';

/**
 * Playback policies (contract C) against a v2.0.1 server: the pages and the
 * editor, a stream that names one, and what each does to playback, the
 * grid, the sessions and the events. The two policies of the contract and
 * their streams are only read here; every other policy and stream is made
 * by its test. This file runs one test at a time and it alone plays the
 * policy stream, so that policy's refusal counts move only when a test
 * here makes them.
 */
test.skip(!maybe('OSC_E2E_V201'), 'needs server v2.0.1');

const deny = () => need('OSC_E2E_DENY_POLICY');
const requires = () => need('OSC_E2E_REQUIRE_POLICY');
const policyStream = () => need('OSC_E2E_POLICY_STREAM');
const reqtokStream = () => need('OSC_E2E_REQTOKEN_STREAM');

const random = () => randomBytes(4).toString('hex');
const toast = (page: Page, text: string): Locator => page.locator('.toast-text').filter({ hasText: text });
const table = (page: Page) => page.getByRole('table', { name: 'Playback policies' });
/** The policy editor's review, with its comparison drawn (it loads lazily). */
async function review(page: Page, title: 'Review the new policy' | 'Review the save'): Promise<Locator> {
  const r = page.getByRole('region', { name: title });
  await expect(r).toBeVisible();
  await expect(r.locator('.cm-mergeView')).toBeVisible();
  return r;
}

/** Whether the page's markup, its fields' values included, holds secret: a boolean, so a failure prints none. */
const holds = async (page: Page, secret: string) =>
  (await page.evaluate(() => document.documentElement.outerHTML)).includes(secret);

/** Opens a stream's page and returns its Play card. */
async function playCard(page: Page, name: string): Promise<Locator> {
  await go(page, `/streams/${name}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  return page.getByRole('region', { name: 'Play', exact: true });
}

/** Counts the page's requests for the media of name, from now on. */
function countMedia(page: Page, name: string): () => number {
  let n = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith(`/live/${name}/`)) n++;
  });
  return () => n;
}

/** How many plays the policy refused for a denied address. */
async function ipDenied(other: OtherEditor, code: string): Promise<number> {
  const st = (await other.get(`/api/v1/policies/${code}/status`)).data as { refused?: Record<string, number> };
  return st.refused?.ip_denied ?? 0;
}

/** The ids of name's sessions, as the server lists them. */
async function sessionIds(other: OtherEditor, name: string): Promise<string[]> {
  const doc = (await other.get(`/api/v1/sessions?stream=${name}`)).data as { sessions: { id: string }[] };
  return doc.sessions.map((s) => s.id).sort();
}

test.describe('a viewer', () => {
  test.use({ who: 'viewer' });

  test("a viewer sees the policies list and a policy's page, with no actions", async ({ page }) => {
    await go(page, '/policies');
    const row = table(page).getByRole('row').filter({ hasText: deny() });
    await expect(row).toContainText('Not required');
    await expect(row).toContainText('Deny 2 address rules');
    await expect(table(page).getByRole('row').filter({ hasText: requires() })).toContainText('Required, server secret');
    await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'New policy' })).toHaveCount(0);

    await row.getByRole('link', { name: deny(), exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: deny() })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Denied addresses' }).getByRole('listitem')).toHaveText([
      '127.0.0.0/8',
      '::1/128',
    ]);
    await expect(
      page.getByRole('region', { name: 'Used by' }).getByRole('link', { name: policyStream(), exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'Refusals' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  });

  test('a stream that requires a token does not play for a viewer', async ({ page }) => {
    const media = countMedia(page, reqtokStream());
    const play = await playCard(page, reqtokStream());
    await expect(
      play.getByText('This stream needs a play token. An editor or a token user can mint one.'),
    ).toBeVisible();
    await expect(play.getByRole('button', { name: /^Play preview/ })).toHaveCount(0);
    await expect(play.locator('video')).toHaveCount(0);
    expect(media()).toBe(0);
  });
});

/** One policy's life: the second test deletes what the first one made. */
test.describe('an own policy', () => {
  test.describe.configure({ mode: 'serial' });
  const code = `osc-e2e-${random()}`;

  test('an editor creates a policy, reviews it, saves it, and the secret never shows', async ({
    page,
    otherEditor,
    noleak,
  }) => {
    const secret = randomBytes(18).toString('base64url');
    noleak.addSentinel(secret);
    await go(page, '/new-policy');
    await page.getByRole('textbox', { name: 'Code' }).fill(code);
    await page.getByLabel('Token secret', { exact: true }).fill(secret);
    const denied = page.getByRole('textbox', { name: 'Denied countries' });
    await denied.fill('VN');

    /** Save's review: the secret is xxxxx in it, and nowhere on the page. */
    const reviewed = async () => {
      await page.getByRole('button', { name: 'Create policy' }).click();
      const r = await review(page, 'Review the new policy');
      // The secret first: a matcher that fails on the review prints its text, which a broken mask would leave it in.
      const line = async () => ((await r.textContent()) ?? '').includes('"token_secret"');
      await expect.poll(line, { message: "the review's token_secret line" }).toBe(true);
      expect(await holds(page, secret), 'the secret on the page at the review').toBe(false);
      await expect(r).toContainText('"token_secret": "xxxxx"');
      return r;
    };

    // The console's checks pass; the server has no GeoIP database, which only it knows.
    let put = page.waitForResponse((r) => r.request().method() === 'PUT');
    await (await reviewed()).getByRole('button', { name: 'Create policy' }).click();
    expect((await put).status()).toBe(422);
    await expect(denied).toHaveAttribute('aria-invalid', 'true');
    await expect(denied).toHaveAccessibleDescription(/needs sessions\.geoip_db/);
    // Back to editing, with the draft kept.
    await expect(page.getByRole('region', { name: 'Review the new policy' })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Code' })).toHaveValue(code);
    await expect(denied).toHaveValue('VN');
    expect((await page.getByLabel('Token secret', { exact: true }).inputValue()) === secret, 'the draft').toBe(true);

    await denied.fill('');
    const again = await reviewed();
    put = page.waitForResponse((r) => r.request().method() === 'PUT');
    await again.getByRole('button', { name: 'Create policy' }).click();
    expect((await put).status()).toBe(201);
    await expect(toast(page, `Created policy ${code}.`)).toBeVisible();
    const stored = (await otherEditor.get(`/api/v1/policies/${code}`)).data;
    expect(stored.token_secret === 'xxxxx', 'the server masks the secret').toBe(true);
    // noleak's last scan reads this page, where no field holds the secret.
    await expect(page).toHaveURL(new RegExp(`#/policies/${code}$`));
    await expect(page.getByRole('heading', { level: 1, name: code })).toBeVisible();
    await expect(page.getByText('Not required, own secret kept')).toBeVisible();
  });

  test('deleting an unused policy', async ({ page, otherEditor }) => {
    await go(page, `/policies/${code}`);
    await expect(page.getByText('No stream or template names it.')).toBeVisible();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    const ask = page.getByRole('dialog', { name: `Delete policy ${code}?` });
    await ask.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(toast(page, `Deleted policy ${code}.`)).toBeVisible();
    await expect(table(page).getByRole('link', { name: deny(), exact: true })).toBeVisible();
    await expect(table(page).getByRole('link', { name: code, exact: true })).toHaveCount(0);
    expect((await otherEditor.request.get(`/api/v1/policies/${code}`)).status()).toBe(404);
  });
});

test('two editors: a 412 offers Overwrite with mine or Load theirs', async ({ page, otherEditor }) => {
  const code = `osc-e2e-412-${random()}`;
  const path = `/api/v1/policies/${code}`;
  const made = await otherEditor.request.put(path, {
    data: JSON.stringify({ code, name: 'first' }),
    headers: { 'Content-Type': 'application/json' },
  });
  expect(made.status()).toBe(201);
  try {
    await go(page, `/policies/${code}/edit`);
    const name = page.getByRole('textbox', { name: 'Name' });
    await expect(name).toHaveValue('first');
    await name.fill('mine');
    const save = async () => {
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await (await review(page, 'Review the save')).getByRole('button', { name: 'Confirm save' }).click();
    };
    expect((await otherEditor.update(path, (d) => ({ ...d, name: 'theirs' }))).status()).toBe(200);
    await save();
    const conflict = page.getByRole('dialog', { name: `Someone saved policy ${code} after you opened it.` });
    await expect(conflict.getByRole('button', { name: 'Overwrite with mine' })).toBeVisible();
    await conflict.getByRole('button', { name: 'Load theirs' }).click();
    await expect(conflict).toHaveCount(0);
    await expect(name).toHaveValue('theirs');
    expect((await otherEditor.get(path)).data.name).toBe('theirs');

    await name.fill('mine2');
    await save();
    await expect(toast(page, `Saved policy ${code}.`)).toBeVisible();
    expect((await otherEditor.get(path)).data.name).toBe('mine2');
  } finally {
    await otherEditor.request.delete(path);
  }
});

test('a policy in use cannot be deleted, and the dialog lists who uses it', async ({ page, otherEditor }) => {
  await go(page, '/policies');
  await page.getByRole('button', { name: `Actions for ${deny()}` }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `Delete policy ${deny()}?` });
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText(`Policy ${deny()} is in use. Remove it from these first:`);
  await expect(dialog.getByRole('link')).toHaveText([`Stream ${policyStream()}`]);
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(dialog).toHaveCount(0);
  expect((await otherEditor.request.get(`/api/v1/policies/${deny()}`)).status()).toBe(200);
});

/** The stream is this test's own: streams.spec writes the edit stream meanwhile, and its saves would meet a 412. */
test("a stream's Playback policy section chooses a policy, and its page shows it", async ({ page, otherEditor }) => {
  const name = `osc-pol-${random()}`;
  const path = `/api/v1/streams/${name}`;
  const made = await otherEditor.request.put(path, {
    data: JSON.stringify({
      name,
      inputs: [{ url: `${await firstMount(otherEditor)}://${VOD_FILE}` }],
      outputs: { hls: true },
    }),
    headers: { 'Content-Type': 'application/json' },
  });
  expect(made.status()).toBe(201);
  try {
    await go(page, `/streams/${name}/edit?section=policy`);
    const section = page.getByRole('region', { name: 'Playback policy' });
    const select = section.getByRole('combobox', { name: 'Playback policy' });
    await expect(select).toHaveValue('');
    await select.selectOption(requires());
    await expect(section).toContainText('Required, server secret');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const r = page.getByRole('region', { name: 'Review the save' });
    await expect(r).toContainText('The playback policy changes at once: no restart.');
    await expect(r).not.toContainText('The stream is rebuilt');
    await r.getByRole('button', { name: 'Confirm save' }).click();
    await expect(toast(page, 'Saved: applied as outputs')).toBeVisible();

    await go(page, `/streams/${name}`);
    const card = page.getByRole('region', { name: 'Playback policy' });
    await expect(card.getByRole('link', { name: requires(), exact: true })).toBeVisible();
    await expect(card).toContainText('Required, server secret');
    expect((await otherEditor.get(path)).data.playback_policy).toBe(requires());
  } finally {
    await otherEditor.request.delete(path);
  }
});

/** Review Focus 6. The stream is open, so its player starts at once, muted, with no Play to press. */
test('a policy-refused preview names the policy and the reason', async ({ page }) => {
  const name = policyStream();
  const answers: number[] = [];
  page.on('response', (r) => {
    if (new URL(r.url()).pathname.startsWith(`/live/${name}/`)) answers.push(r.status());
  });
  const play = await playCard(page, name);
  await expect(
    play.getByText(`The media server refused this stream: its playback policy ${deny()} refused it (address denied).`),
  ).toBeVisible({ timeout: 20_000 });
  // An observation window, longer than the 3 s after which the player first tries a lost stream again.
  await page.waitForTimeout(5_000);
  expect(answers).toEqual([403]);
});

test("a require_token policy: the editor's Play preview mints and plays, with a server token", async ({ page }) => {
  const name = reqtokStream();
  let mints = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/token')) mints++;
  });
  const media = countMedia(page, name);
  const play = await playCard(page, name);
  const preview = play.getByRole('button', { name: 'Play preview (mints a 15-min token)' });
  await expect(preview).toBeVisible();
  expect(mints).toBe(0);
  expect(media()).toBe(0);
  await preview.click();
  const video = play.locator(`video[aria-label="Preview of ${name}"]`);
  await expect(video).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 20_000 })
    .toBeGreaterThan(1);
  expect(mints).toBe(1);

  await go(page, `/sessions?stream=${name}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Sessions' })).toBeVisible();
  await expect(page.locator('td.sess-token').filter({ hasText: 'Server token' }).first()).toBeVisible({
    timeout: 15_000,
  });
});

test('the grid does not preview a stream under a policy', async ({ page, otherEditor }) => {
  const refused = await ipDenied(otherEditor, deny());
  await go(page, '/streams?view=grid');
  for (const [name, badge] of [
    [reqtokStream(), 'Needs a token'],
    [policyStream(), 'No preview: policy'],
  ] as const) {
    const media = countMedia(page, name);
    const sessions = await sessionIds(otherEditor, name);
    const c = await soleCard(page, name);
    await expect(c.locator('.lamp')).toContainText('running', { timeout: 30_000 });
    await expect(c.getByText(badge)).toBeVisible();
    await c.locator('.stream-card-media').hover();
    // Longer than a card waits under the pointer before it plays.
    await page.waitForTimeout(1_500);
    await expect(c.locator('video')).toHaveCount(0);
    await expect(c).not.toHaveAttribute('data-previewing', '');
    expect(media(), name).toBe(0);
    // An earlier test's session may end meanwhile; none may be new.
    expect((await sessionIds(otherEditor, name)).filter((id) => !sessions.includes(id))).toEqual([]);
  }
  expect(await ipDenied(otherEditor, deny())).toBe(refused);
});

test('session.refused reaches the Events page with the Sessions family checked', async ({
  page,
  otherEditor,
  media,
}) => {
  await go(page, '/events');
  await expect(page.getByText('Live: new events appear at the top.')).toBeVisible({ timeout: 15_000 });
  const sessions = page.getByRole('checkbox', { name: 'Sessions' });
  await expect(sessions).not.toBeChecked();
  // The box is drawn over by its label.
  await page.locator('.ev-family').filter({ has: sessions }).click();
  await expect(sessions).toBeChecked();
  const res = await media.get(`${await mediaOrigin(otherEditor)}/live/${policyStream()}/stream.ts`);
  expect(res.status()).toBe(403);
  await expect(
    page
      .getByRole('table', { name: 'Events, newest first' })
      .getByText(`Refused httpts play of ${policyStream()} from 127.0.0.1: address denied (policy ${deny()})`),
  ).toBeVisible();
});

/** Review Focus 8. Nothing is deleted. */
test("at 375 px the last policy's row actions are in the viewport and hit-testable", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await go(page, '/policies');
  const row = table(page).locator('tbody tr').last();
  const toggle = row.getByRole('button', { name: /^Actions for / });
  await toggle.click();
  const panel = row.locator('.dropdown-menu');
  // Fixed, so a box that scrolls sideways, and so clips, cannot cut it.
  expect(await panel.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
  for (const item of [
    row.getByRole('link', { name: 'Edit', exact: true }),
    row.getByRole('button', { name: 'Delete', exact: true }),
  ]) {
    const at = await item.evaluate((el) => {
      const b = el.getBoundingClientRect();
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return {
        inside: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight,
        hit: hit !== null && el.contains(hit),
      };
    });
    expect(at).toEqual({ inside: true, hit: true });
  }
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
