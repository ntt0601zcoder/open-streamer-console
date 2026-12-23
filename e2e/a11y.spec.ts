import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page, Route } from '@playwright/test';
import {
  consoleUrl,
  creds,
  expect,
  fillSettings,
  go,
  hasLogin,
  inputSwitches,
  maybe,
  menu,
  mode,
  need,
  serveFeed,
  serveLabels,
  serverAddress,
  serveSwitchable,
  serveWebhooks,
  signIn,
  soleCard,
  streams,
  test,
  WIDE_TAG,
  wideTagPath,
} from './fixtures';

/**
 * Accessibility (R-CN16), in projects a11y-light and a11y-dark (the theme
 * follows the system's color scheme): axe on every page finds no serious or
 * critical violation, and sign-in and the main navigation work by keyboard alone with
 * focus visible.
 */
test.describe.configure({ mode: 'parallel' });

async function noSeriousViolation(page: Page, what: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const bad = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(bad, `axe on ${what}`).toEqual([]);
}

/** Below Tabler's md (768 px) the main navigation folds behind the Navigation toggler: opens it when it is folded. */
async function unfoldNav(p: Page): Promise<void> {
  const toggler = p.getByRole('button', { name: 'Navigation' });
  if (await toggler.isVisible()) await toggler.click();
}

/** Serves name's own and resolved documents, both reads of its page, as a disabled stream's. */
async function disable(p: Page, name: string): Promise<void> {
  const own = `/api/v1/streams/${name}`;
  await p.route(
    (url) => url.pathname === own || url.pathname === `${own}/resolved`,
    async (route: Route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), disabled: true } });
    },
  );
}

/** Opens the menu of toggle once scrolled to, the scroll's event past: a fixed panel closes on any scroll. */
async function openFixed(p: Page, toggle: Locator): Promise<void> {
  await toggle.scrollIntoViewIfNeeded();
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await toggle.click();
}

type StatusDoc = Record<string, unknown> & { name: string };

/** No input in use, and the only input's failure in last_error: the console marks it Exhausted. */
const exhausted = (s: StatusDoc): StatusDoc => ({
  ...s,
  state: 'no_input',
  active_input: -1,
  last_error: 'input 0: connection refused',
  last_error_at: new Date().toISOString(),
});
/** Running on its second input, a backup: the console marks it Degraded. */
const degraded = (s: StatusDoc): StatusDoc => ({ ...s, state: 'running', active_input: 1 });

/**
 * Answers the status reads at path with the server's own answer, each
 * stream's entry changed by its function in edit: so the labels show at
 * once, without making a stream fail on the server (a stream PUT here
 * would race config.spec's whole-config ETag).
 */
/** Playwright's errors for a request whose page or response is gone. */
const DROPPED = /disposed|has been closed|already handled/i;

async function relabel(p: Page, path: string, edit: Record<string, (s: StatusDoc) => StatusDoc>): Promise<void> {
  await p.route(
    (url) => url.pathname === path,
    async (route: Route) => {
      try {
        const res = await route.fetch();
        const body = (await res.json()) as StatusDoc & { streams?: StatusDoc[] };
        const one = (s: StatusDoc) => edit[s.name]?.(s) ?? s;
        const list = body.streams;
        await route.fulfill({ response: res, json: list === undefined ? one(body) : { streams: list.map(one) } });
      } catch (e) {
        // Only a read the page dropped meanwhile (a newer read, or a navigation cut it off) is let go:
        // its response is disposed or its page closed, and nothing waits for it. Any other error
        // (a body that is not JSON, an edit that throws) fails the test.
        if (!DROPPED.test(String(e))) throw e;
        await route.continue().catch(() => {});
      }
    },
  );
}

/**
 * Each page by its route, and what shows once it has loaded; before sets up
 * routes before it is opened, and minWidth is the narrowest viewport that has it.
 * v201 pages read the v2.0.1 fixtures, and are skipped on an older server.
 */
const PAGES: {
  name: string;
  path: () => string;
  before?: (p: Page) => Promise<void>;
  open?: (p: Page) => Promise<void>;
  ready: (p: Page) => Locator;
  minWidth?: number;
  v201?: true;
}[] = [
  { name: 'the dashboard', path: () => '/', ready: (p) => p.getByRole('heading', { level: 1, name: 'Dashboard' }) },
  {
    name: 'the stream list',
    path: () => '/streams',
    // A row with its health cells (Task 8a): the input dots come with the first status read. Below
    // 1200 px the input column folds away (streams.css): the state lamp, from the same read.
    ready: (p) =>
      (p.viewportSize()?.width ?? 1280) < 1200
        ? p.getByRole('table', { name: 'Streams' }).locator('td.st-state .lamp').first()
        : p.getByRole('table', { name: 'Streams' }).locator('td.st-input .input-dots').first(),
  },
  {
    // Labelled rows (Task 8a): Exhausted and Degraded badges, the failed dot and the part chip.
    name: 'the stream list with Exhausted and Degraded rows',
    path: () => '/streams',
    before: (p) => relabel(p, '/api/v1/status', { [streams.open()]: exhausted, [streams.edit()]: degraded }),
    ready: (p) =>
      p
        .getByRole('table', { name: 'Streams' })
        .locator(`tr[data-name="${streams.edit()}"] td.st-state`)
        .getByText('Degraded'),
  },
  {
    // The grid of cards (2026-12-20): a card's lamp comes with the first status read.
    name: 'the stream grid',
    path: () => '/streams?view=grid',
    ready: (p) => p.locator(`.stream-card[data-name="${streams.open()}"] .lamp`),
  },
  {
    name: 'the stream grid with Exhausted and Degraded cards',
    path: () => '/streams?view=grid',
    before: (p) => relabel(p, '/api/v1/status', { [streams.open()]: exhausted, [streams.edit()]: degraded }),
    ready: (p) => p.locator(`.stream-card[data-name="${streams.edit()}"]`).getByText('Degraded'),
  },
  {
    // The open stream's card plays its live preview, pointed at. The grid is filtered to it
    // (soleCard): another spec's stream made or deleted meanwhile would move it from under the pointer.
    name: 'the stream grid, a card previewing',
    path: () => '/streams?view=grid',
    open: async (p) => {
      const c = await soleCard(p, streams.open());
      await expect(c.locator('.lamp')).toContainText('running', { timeout: 30_000 });
      await c.locator('.stream-card-media').hover();
    },
    ready: (p) =>
      p.locator(
        `.stream-card[data-name="${streams.open()}"][data-previewing] .card-preview[data-phase="playing"] video`,
      ),
  },
  {
    name: 'an Exhausted stream page',
    path: () => `/streams/${streams.open()}`,
    before: (p) => relabel(p, `/api/v1/streams/${streams.open()}/status`, { [streams.open()]: exhausted }),
    ready: (p) => p.locator('.sd-meta').getByText('Exhausted'),
  },
  {
    // Its state is a badge in the muted tone.
    name: 'a disabled stream page',
    path: () => `/streams/${streams.open()}`,
    before: (p) => disable(p, streams.open()),
    ready: (p) => p.locator('.sd-meta .lamp.badge[data-tone="muted"]'),
  },
  {
    name: 'the open stream',
    path: () => `/streams/${streams.open()}`,
    ready: (p) => p.getByRole('region', { name: 'Play', exact: true }),
  },
  {
    // The Now card's menu open and pinned: each input's item and Back to automatic, both lines of
    // each in its name. The status is served as a v2.0.1 server's.
    name: 'the stream page, its Switch input menu open',
    path: () => `/streams/${streams.open()}`,
    before: (p) => serveSwitchable(p, () => ({ active_input: 0, pinned_input: 0 })),
    open: (p) => p.getByRole('button', { name: 'Switch input', exact: true }).click(),
    ready: (p) => p.getByRole('button', { name: /^Back to automatic/ }),
  },
  {
    // The server's own statistics: the media summary, each input's rate in the menu.
    name: 'a stream page with its media summary, its Switch input menu open',
    path: () => `/streams/${need('OSC_E2E_SWITCH_STREAM')}`,
    open: async (p) => {
      await expect(p.locator('.now-grid .media-summary')).toBeVisible({ timeout: 30_000 });
      await p.getByRole('button', { name: 'Switch input', exact: true }).click();
    },
    ready: (p) => p.locator('.input-switch-menu').getByRole('button', { name: /^Input 2\b/ }),
    v201: true,
  },
  {
    // The compact one, in the list's Input column.
    name: 'the stream list, a Switch input menu open',
    path: () => '/streams',
    before: (p) => serveSwitchable(p, () => ({ active_input: 0, pinned_input: 0 })),
    open: (p) => openFixed(p, p.getByRole('button', { name: `Switch input of ${streams.open()}` })),
    ready: (p) => p.getByRole('button', { name: /^Back to automatic/ }),
    minWidth: 1200,
  },
  {
    // The Sessions and Recent events cards (Task 10), once the stream's own sessions are read.
    name: "the open stream's sessions and recent events",
    path: () => `/streams/${streams.open()}`,
    ready: (p) => p.getByRole('table', { name: `Sessions of ${streams.open()}` }),
  },
  {
    // A title, sixteen tags and the tag filter's panel (server v2.0.1).
    name: 'the stream list with titles and tags, the tag filter open',
    path: () => wideTagPath('list'),
    before: (p) => serveLabels(p, streams.open()),
    open: (p) => p.getByRole('button', { name: 'Tags: 1' }).click(),
    ready: (p) => p.getByRole('checkbox', { name: WIDE_TAG }),
  },
  {
    name: 'the stream grid with titles and tags',
    path: () => wideTagPath('grid'),
    before: (p) => serveLabels(p, streams.open()),
    ready: (p) => p.locator(`.stream-card[data-name="${streams.open()}"] .st-tags`),
  },
  {
    // The title, the description, the tags, the push destinations' switches and the sessions' countries.
    name: 'a stream page with every label, push destination and country',
    path: () => `/streams/${streams.open()}`,
    before: (p) => serveLabels(p, streams.open()),
    ready: (p) => p.getByRole('list', { name: 'Push destinations' }).getByRole('checkbox').first(),
  },
  {
    name: 'the question that restarts a stream',
    path: () => `/streams/${streams.open()}`,
    before: (p) => serveLabels(p, streams.open()),
    open: (p) => p.getByRole('button', { name: 'Restart', exact: true }).click(),
    ready: (p) => p.getByRole('dialog', { name: `Restart ${streams.open()}?` }),
  },
  {
    name: 'the protected stream',
    path: () => `/streams/${streams.protected()}`,
    ready: (p) => p.getByRole('region', { name: 'Play', exact: true }),
  },
  {
    name: 'the stream documents',
    path: () => `/streams/${streams.protected()}`,
    open: (p) => p.getByText('Documents: as written and as it runs').click(),
    ready: (p) => p.getByRole('region', { name: 'As written' }),
  },
  {
    // The full editor: the nav, the section cards and the save bar.
    name: 'the stream editor',
    path: () => `/streams/${streams.edit()}/edit`,
    ready: (p) => p.getByRole('heading', { level: 1, name: `Edit ${streams.edit()}` }),
  },
  {
    // An input's advanced options open: program, PIDs and, for an http input, the headers.
    name: 'the stream editor, inputs advanced',
    path: () => `/streams/${streams.edit()}/edit?section=inputs`,
    open: (p) => p.getByText('Advanced options for input 1').click(),
    ready: (p) => p.getByLabel('PIDs to keep').first(),
  },
  {
    // A rung of the ladder open: its preset, size, encoder and B-frames.
    name: 'the stream editor, a rung open',
    path: () => `/streams/${streams.edit()}/edit?section=transcoder`,
    open: (p) => p.getByRole('button', { name: 'Add rendition' }).click(),
    ready: (p) => p.getByLabel('Quality preset').first(),
  },
  {
    // A rung whose codec, both sides and encoder show every field of v2.0.1: the profile, the level,
    // the fit, the frame rate, the B-frames and NVENC's fallback; with them the Video settings.
    name: 'the stream editor, a rung with every field, and the Video settings',
    path: () => `/streams/${streams.edit()}/edit?section=transcoder`,
    open: async (p) => {
      const card = p.getByRole('region', { name: 'Transcoder' });
      await card.getByRole('button', { name: 'Add rendition' }).click();
      await card.getByRole('combobox', { name: 'Codec' }).selectOption('h265');
      await card.getByRole('combobox', { name: 'Encoder', exact: true }).selectOption('nvenc');
      await card.getByRole('textbox', { name: 'Width (px)' }).fill('1280');
      for (const name of ['Profile', 'Level', 'Fit', 'B-frames', 'Deinterlace'])
        await expect(card.getByRole('combobox', { name, exact: true }), name).toBeVisible();
      for (const name of ['Frame rate', 'Key frame every'])
        await expect(card.getByLabel(name, { exact: true }), name).toBeVisible();
    },
    ready: (p) => p.getByRole('region', { name: 'Transcoder' }).getByLabel(/^Fail instead of falling back/),
    v201: true,
  },
  {
    name: 'the stream editor, a playback policy chosen',
    path: () => `/streams/${streams.edit()}/edit?section=policy`,
    open: async (p) => {
      await p.getByRole('combobox', { name: 'Playback policy' }).selectOption(need('OSC_E2E_REQUIRE_POLICY'));
    },
    ready: (p) => p.getByRole('link', { name: `Open policy ${need('OSC_E2E_REQUIRE_POLICY')}` }),
    v201: true,
  },
  {
    name: 'the stream editor, the settings of v2.0.1 filled in',
    path: () => `/streams/${streams.edit()}/edit`,
    open: fillSettings,
    ready: (p) => p.getByRole('list', { name: 'Tags as they are saved' }),
    v201: true,
  },
  {
    // Not confirmed: the page is left with the leave guard's Leave.
    name: 'the stream editor, the review',
    path: () => `/streams/${streams.edit()}/edit?section=outputs`,
    open: async (p) => {
      await p.getByRole('checkbox', { name: 'HTTP-TS' }).click();
      await p.getByRole('button', { name: 'Save' }).click();
    },
    ready: (p) => p.getByRole('heading', { name: 'Review the save' }),
  },
  {
    // The protected stream's template turns SRT on with a passphrase.
    name: 'an external protocol tab',
    path: () => `/streams/${streams.protected()}`,
    open: (p) => p.getByRole('radio', { name: 'SRT' }).click(),
    ready: (p) =>
      p
        .getByRole('region', { name: 'Play', exact: true })
        .getByText(/token=xxxxx/)
        .first(),
  },
  {
    name: 'the DVR tab',
    path: () => `/streams/${streams.protected()}`,
    open: async (p) => {
      await p.getByRole('button', { name: 'Play preview (mints a 15-min token)' }).click();
      await p.getByRole('radio', { name: 'DVR' }).click();
    },
    ready: (p) => p.getByRole('slider', { name: 'Recording position' }),
  },
  {
    // The media server is unreachable: the player retries under Reconnecting…, with Retry.
    name: 'a player reconnecting',
    path: () => `/streams/${streams.open()}`,
    open: async (p) => {
      await p.route(`**/live/${streams.open()}/**`, (r) => r.abort('connectionrefused'));
      await p.getByRole('radio', { name: 'HLS (TS)' }).click();
    },
    ready: (p) => p.getByRole('region', { name: 'Play', exact: true }).getByText('Reconnecting…'),
  },
  {
    // The media server refuses the stream: the player says it couldn't play, with Retry.
    name: "a player that couldn't play",
    path: () => `/streams/${streams.open()}`,
    open: async (p) => {
      await p.route(`**/live/${streams.open()}/**`, (r) => r.fulfill({ status: 403, body: '' }));
      await p.getByRole('radio', { name: 'HLS (TS)' }).click();
    },
    ready: (p) => p.getByRole('region', { name: 'Play', exact: true }).getByRole('alert'),
  },
  {
    name: 'new stream',
    path: () => '/new-stream',
    ready: (p) => p.getByRole('heading', { level: 1, name: 'New stream' }),
  },
  {
    name: 'new stream with errors',
    path: () => '/new-stream',
    open: (p) => p.getByRole('button', { name: 'Create stream' }).click(),
    ready: (p) => p.getByText('Give the stream a name.').first(),
  },
  { name: 'sessions', path: () => '/sessions', ready: (p) => p.getByRole('table', { name: 'Sessions' }) },
  { name: 'the DVR list', path: () => '/dvr', ready: (p) => p.getByRole('table', { name: 'Streams that record' }) },
  {
    name: 'the DVR',
    path: () => `/dvr/${streams.protected()}`,
    ready: (p) => p.getByRole('table', { name: 'Recorded ranges, newest first' }),
  },
  { name: 'tokens', path: () => '/tokens', ready: (p) => p.getByRole('heading', { level: 2, name: 'Mint a token' }) },
  {
    name: 'playback policies',
    path: () => '/policies',
    ready: (p) => p.getByRole('table', { name: 'Playback policies' }),
    v201: true,
  },
  {
    name: "playback policies, the last row's actions open",
    path: () => '/policies',
    open: (p) =>
      openFixed(
        p,
        p
          .getByRole('table', { name: 'Playback policies' })
          .getByRole('button', { name: /^Actions for / })
          .last(),
      ),
    ready: (p) => p.locator('.pol-actions .dropdown-menu').getByRole('link', { name: 'Edit', exact: true }),
    v201: true,
  },
  {
    name: "a policy's page",
    path: () => `/policies/${need('OSC_E2E_DENY_POLICY')}`,
    ready: (p) => p.getByRole('list', { name: 'Denied addresses' }),
    v201: true,
  },
  {
    name: 'the policy editor with its error summary',
    path: () => '/new-policy',
    open: async (p) => {
      await p.getByRole('textbox', { name: 'Denied addresses' }).fill('not an address');
      await p.getByRole('button', { name: 'Create policy' }).click();
    },
    ready: (p) => p.getByRole('heading', { name: /problems? to fix before saving$/ }),
    v201: true,
  },
  {
    // Not confirmed: nothing is made.
    name: "the policy editor's review",
    path: () => '/new-policy',
    open: async (p) => {
      await p.getByRole('textbox', { name: 'Code' }).fill('osc-a11y');
      await p.getByRole('textbox', { name: 'Denied addresses' }).fill('10.0.0.0/8');
      await p.getByRole('button', { name: 'Create policy' }).click();
    },
    ready: (p) => p.getByRole('region', { name: 'Review the new policy' }).locator('.diff .cm-editor').first(),
    v201: true,
  },
  { name: 'assets', path: () => '/assets', ready: (p) => p.getByRole('table', { name: 'Assets' }) },
  { name: 'the VOD library', path: () => '/vod', ready: (p) => p.getByRole('table', { name: 'VOD mounts' }) },
  {
    name: 'a VOD folder',
    path: () => '/vod',
    // The first mount, whatever the server names it.
    open: (p) => p.getByRole('table', { name: 'VOD mounts' }).getByRole('link').first().click(),
    ready: (p) => p.getByRole('navigation', { name: 'Folder' }),
  },
  { name: 'config', path: () => '/config', ready: (p) => p.getByRole('textbox', { name: 'Config YAML' }) },
  { name: 'config, users', path: () => '/config?tab=users', ready: (p) => p.getByRole('table', { name: 'Users' }) },
  {
    // A link to a template: the Templates tab, the cursor on it, each template's use count.
    name: 'config, a template',
    path: () => `/config?tab=templates&t=${need('OSC_E2E_CONFIG_TEMPLATE')}`,
    ready: (p) =>
      p
        .getByRole('list', { name: 'Templates in this config' })
        .getByText(/used by/)
        .first(),
  },
  {
    // Save's review after an edit: the wide dialog with the diff. Nothing is applied.
    name: 'the config review',
    path: () => '/config',
    open: async (p) => {
      const box = p.getByRole('textbox', { name: 'Config YAML' });
      await box.click();
      await p.keyboard.press('ControlOrMeta+End');
      await p.keyboard.type('\n# a11y');
      await p.getByRole('button', { name: 'Save', exact: true }).click();
    },
    // Two columns, or on a phone one unified view.
    ready: (p) => p.getByRole('dialog', { name: 'Review the save' }).locator('.diff .cm-editor').first(),
  },
  { name: 'events', path: () => '/events', ready: (p) => p.getByRole('table', { name: 'Events, newest first' }) },
  {
    name: 'webhooks, none',
    path: () => '/webhooks',
    ready: (p) => p.getByRole('heading', { level: 2, name: 'No webhook targets.' }),
  },
  {
    // Four targets, one in each state's badge (served: the harness has none).
    name: 'webhooks',
    path: () => '/webhooks',
    before: serveWebhooks,
    ready: (p) => p.getByRole('table', { name: 'Webhook targets' }),
  },
  {
    name: 'the 404 page',
    path: () => '/no-such-page',
    ready: (p) => p.getByRole('heading', { level: 1, name: 'No page here' }),
  },
  // The family cards and their tables, not only the header.
  { name: 'metrics', path: () => '/metrics', ready: (p) => p.locator('.mx-family .mx-table').first() },
  {
    name: 'an open navbar group',
    path: () => '/',
    open: async (p) => {
      await unfoldNav(p);
      await p.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Live' }).click();
    },
    ready: (p) => p.getByRole('link', { name: 'Sessions' }),
  },
  {
    name: 'the user menu',
    path: () => '/',
    open: (p) => p.getByRole('button', { name: /^User menu/ }).click(),
    ready: (p) => p.getByRole('button', { name: 'Sign out' }),
  },
  {
    name: 'the Settings dialog',
    path: () => '/',
    open: (p) => menu(p, 'Settings'),
    ready: (p) => p.getByRole('dialog', { name: 'Settings' }),
  },
];

test('axe: the mint result dialog', async ({ page, noleak }) => {
  await go(page, `/streams/${streams.protected()}`);
  await page.getByRole('radio', { name: 'SRT' }).click();
  await page.getByRole('button', { name: 'Mint a play token' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Mint a token' });
  await dialog.getByRole('button', { name: 'Mint', exact: true }).click();
  const shown = dialog.locator('.mint-token-text');
  await expect(shown).toBeVisible();
  // The token is noleak's one allowed value while it shows.
  const end = noleak.allowToken((await shown.textContent()) ?? '');
  await expect(dialog.getByRole('table', { name: 'Play URLs' })).toBeVisible();
  await noSeriousViolation(page, 'the mint result dialog');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(shown).toHaveCount(0);
  end();
});

test.describe("the open stream's recent events, more than its list shows", () => {
  // The page signs in here, after the feed is served (the fixture would sign in first).
  test.use({ who: 'none' });

  test('axe: the list scrolls in its card, a named tab stop', async ({ page }) => {
    const name = streams.open();
    await serveFeed(page, inputSwitches(name, 24));
    await signIn(page, 'editor');
    await go(page, `/streams/${name}`);
    const list = page.getByRole('group', { name: `Recent events of ${name}` });
    await expect(list.getByRole('listitem')).toHaveCount(20, { timeout: 20_000 });
    // The precondition: the list is taller than its box, so it scrolls.
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect(list).toHaveAttribute('tabindex', '0');
    await noSeriousViolation(page, `/streams/${name} (recent events)`);
  });
});

test('axe: the sign-in page that offers a kept session', async ({ page }) => {
  test.skip(!(await hasLogin()), 'the server has no login: it is older than v2.0.2');
  await menu(page, 'Switch server');
  await expect(page.getByRole('button', { name: `Continue as ${creds('editor').user}` })).toBeVisible();
  await noSeriousViolation(page, 'the sign-in page with a kept session');
  await page.getByRole('button', { name: 'Use another account' }).click();
  await expect(page.getByLabel('User name', { exact: true })).toBeFocused();
  await noSeriousViolation(page, 'the sign-in page');
});

for (const pg of PAGES) {
  test(`axe: ${pg.name}`, async ({ page }, testInfo) => {
    test.skip(pg.v201 === true && !maybe('OSC_E2E_V201'), 'needs server v2.0.1');
    test.skip(
      (page.viewportSize()?.width ?? 1280) < (pg.minWidth ?? 0),
      "the streams list has its Input column, and so its switch menu, from 1200 px (streams.css); this project checks the stream page's Switch input menu instead",
    );
    await pg.before?.(page);
    await go(page, pg.path());
    // The theme follows the system's: this project's color scheme.
    const dark = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
    expect(dark).toBe(testInfo.project.use.colorScheme === 'dark');
    await pg.open?.(page);
    await expect(pg.ready(page)).toBeVisible({ timeout: 20_000 });
    await noSeriousViolation(page, pg.path());
  });
}

test('a quiet button reads hovered and focused by keyboard', async ({ page }) => {
  await go(page, '/streams');
  const row = page.getByRole('table', { name: 'Streams' }).locator(`tr[data-name="${streams.open()}"]`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  const button = page.locator('.btn--quiet').first();
  /** Its contrast, by axe, once its colours have stopped moving; it must have been judged, not skipped. */
  const reads = async (what: string) => {
    await button.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const { violations, passes } = await new AxeBuilder({ page })
      .include('.btn--quiet')
      .withRules(['color-contrast'])
      .analyze();
    expect(
      violations.flatMap((v) => v.nodes.map((n) => n.failureSummary)),
      `a quiet button, ${what}`,
    ).toEqual([]);
    expect(passes.length, `axe judged a quiet button, ${what}`).toBeGreaterThan(0);
  };
  const resting = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
  await button.hover();
  await expect(button).not.toHaveCSS('background-color', resting);
  await reads('hovered');
  await page.mouse.move(0, 0);
  await expect(button).toHaveCSS('background-color', resting);
  await page.keyboard.press('Tab');
  await button.focus();
  expect(await button.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
  await reads('focused');
});

test.describe('signed out', () => {
  test.use({ who: 'none' });

  test('axe: the sign-in page', async ({ page }) => {
    await page.goto(consoleUrl());
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByLabel('Server', { exact: true })).not.toHaveValue('');
    await noSeriousViolation(page, 'the sign-in page');
  });

  test('sign-in and the main navigation work by keyboard alone, with focus visible', async ({ page }) => {
    const c = creds('editor');
    await page.goto(consoleUrl());
    await expect(page.getByLabel('Server', { exact: true })).not.toHaveValue('');
    const focusVisible = () => page.evaluate(() => document.activeElement?.matches(':focus-visible'));
    const focusedIs = (l: Locator) => l.evaluate((el) => el === document.activeElement);

    // Focus starts in the form: on the address field when one must be typed, else the user or password.
    if (mode() === 'standalone') {
      const address = page.getByLabel('Address', { exact: true });
      await expect.poll(() => focusedIs(address)).toBe(true);
      expect(await focusVisible()).toBe(true);
      await page.keyboard.type(serverAddress());
      await page.keyboard.press('Tab'); // the address hint is text: the next stop is the user name
    }
    const user = page.getByLabel('User name', { exact: true });
    if (!(await focusedIs(user))) await page.keyboard.press('Tab');
    await expect.poll(() => focusedIs(user)).toBe(true);
    expect(await focusVisible()).toBe(true);
    await page.keyboard.type(c.user);
    await page.keyboard.press('Tab');
    const password = page.getByLabel('Password', { exact: true });
    await expect.poll(() => focusedIs(password)).toBe(true);
    expect(await focusVisible()).toBe(true);
    await page.keyboard.type(c.password);
    await page.keyboard.press('Enter');
    await expect(page.locator('.slate-username')).toHaveText(c.user);

    // Folded (below 768 px): Tab to the Navigation toggler and open it with Enter first.
    const toggler = page.getByRole('button', { name: 'Navigation' });
    if (await toggler.isVisible()) {
      await expect(async () => {
        await page.keyboard.press('Tab');
        expect(await focusedIs(toggler)).toBe(true);
      }).toPass({ intervals: [0], timeout: 15_000 });
      expect(await focusVisible()).toBe(true);
      await page.keyboard.press('Enter');
      await expect(toggler).toHaveAttribute('aria-expanded', 'true');
    }
    // Tab through the shell until the main navigation's Streams link has focus, then Enter.
    const streamsLink = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Streams' });
    await expect(async () => {
      await page.keyboard.press('Tab');
      expect(await focusedIs(streamsLink)).toBe(true);
    }).toPass({ intervals: [0], timeout: 15_000 });
    expect(await focusVisible()).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Streams' })).toBeVisible();
    // Folded, the navigation closes again on the way: the link is marked all the same.
    await expect(
      page
        .getByRole('navigation', { name: 'Main', includeHidden: true })
        .getByRole('link', { name: 'Streams', includeHidden: true }),
    ).toHaveAttribute('aria-current', 'page');
  });
});
