import type { Locator, Page, Route } from '@playwright/test';
import {
  expect,
  fillSettings,
  firstMount,
  go,
  inputSwitches,
  LONG_POLICY,
  maybe,
  mediaOrigin,
  menu,
  need,
  type OtherEditor,
  serveFeed,
  serveLabels,
  servePolicies,
  serveSwitchable,
  serveWebhooks,
  signIn,
  streams,
  test,
  VOD_FILE,
  WIDE_TAG,
  wideTagPath,
} from './fixtures';

/**
 * The console is responsive (2026-12-17): every main page, at a phone's
 * (375), a tablet's (768 and 1024) and a desktop's (1200, 1440, 1920 and
 * 2560) width, has no
 * horizontal page overflow, no control pushed off the screen (outside a
 * box that scrolls, such as a table-responsive), and the main navigation
 * within reach: in the bar from 768 px (Tabler's md), behind the
 * Navigation toggler below it. Tasks 12+ add their pages here.
 */
test.describe.configure({ mode: 'parallel' });

const WIDTHS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1200, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
];

/** From this width the Webhooks table, with a long target and error, fits its card. */
const FITS_WEBHOOKS = 1200;

/**
 * Each page by its route; open, when given, is a click that reaches it from the route.
 * fitsFrom: from this width the page's table (table, else ready) fits its
 * card (no sideways scroll in its box).
 */
const PAGES: {
  name: string;
  path: () => string;
  /** Routes set up before the page is opened. */
  before?: (p: Page) => Promise<void>;
  open?: (p: Page) => Promise<void>;
  ready: (p: Page) => Locator;
  fitsFrom?: number;
  table?: (p: Page) => Locator;
  /** Reads the v2.0.1 fixtures: skipped on an older server, which holds none. */
  v201?: true;
}[] = [
  { name: 'dashboard', path: () => '/', ready: (p) => p.getByRole('heading', { level: 1, name: 'Dashboard' }) },
  {
    name: 'streams',
    path: () => '/streams',
    // The input dots' column folds away on narrow screens: the first row's name.
    ready: (p) => p.getByRole('table', { name: 'Streams' }).locator('tbody tr td').first(),
  },
  {
    name: 'streams, grid',
    path: () => '/streams?view=grid',
    ready: (p) => p.getByRole('list', { name: 'Streams' }).locator('.stream-card .lamp').first(),
  },
  {
    name: 'a stream page',
    path: () => `/streams/${streams.open()}`,
    ready: (p) => p.getByRole('table', { name: `Sessions of ${streams.open()}` }),
  },
  {
    name: "a stream page's Documents",
    path: () => `/streams/${streams.open()}`,
    open: (p) => p.getByText('Documents: as written and as it runs').click(),
    ready: (p) => p.locator('.sd-docs .unit-table'),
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
    name: 'the editor',
    path: () => `/streams/${streams.edit()}/edit`,
    ready: (p) => p.getByRole('heading', { level: 1, name: `Edit ${streams.edit()}` }),
  },
  {
    name: 'the editor, the settings of v2.0.1 filled in',
    path: () => `/streams/${streams.edit()}/edit`,
    open: fillSettings,
    ready: (p) => p.getByRole('list', { name: 'Tags as they are saved' }),
    v201: true,
  },
  {
    name: 'new stream',
    path: () => '/new-stream',
    ready: (p) => p.getByRole('heading', { level: 1, name: 'New stream' }),
  },
  { name: 'config', path: () => '/config', ready: (p) => p.getByRole('textbox', { name: 'Config YAML' }) },
  {
    name: 'config, users',
    path: () => '/config?tab=users',
    ready: (p) => p.getByRole('table', { name: 'Users' }),
    fitsFrom: 1200,
  },
  {
    name: 'config, templates',
    path: () => `/config?tab=templates&t=${need('OSC_E2E_CONFIG_TEMPLATE')}`,
    ready: (p) => p.getByRole('table', { name: /Units a stream inherits/ }),
    fitsFrom: 1200,
  },
  {
    name: "a stream page's DVR tab",
    path: () => `/streams/${streams.protected()}`,
    open: async (p) => {
      await p.getByRole('button', { name: 'Play preview (mints a 15-min token)' }).click();
      await p.getByRole('radio', { name: 'DVR' }).click();
    },
    ready: (p) => p.getByRole('slider', { name: 'Recording position' }),
  },
  { name: 'sessions', path: () => '/sessions', ready: (p) => p.getByRole('table', { name: 'Sessions' }) },
  {
    // The Country filter, with the longest name a country has as an option.
    name: 'sessions with a country',
    path: () => '/sessions',
    before: (p) => serveLabels(p, streams.open()),
    ready: (p) => p.getByRole('combobox', { name: 'Country' }),
  },
  { name: 'events', path: () => '/events', ready: (p) => p.getByRole('table', { name: 'Events, newest first' }) },
  { name: 'metrics', path: () => '/metrics', ready: (p) => p.locator('.mx-family .mx-table').first() },
  { name: 'VOD', path: () => '/vod', ready: (p) => p.getByRole('table', { name: 'VOD mounts' }) },
  {
    name: 'a VOD folder',
    path: () => '/vod',
    open: (p) => p.getByRole('table', { name: 'VOD mounts' }).getByRole('link').first().click(),
    ready: (p) => p.getByRole('navigation', { name: 'Folder' }),
    table: (p) => p.getByRole('table', { name: /^Folder / }),
    fitsFrom: 1200,
  },
  { name: 'the DVR list', path: () => '/dvr', ready: (p) => p.getByRole('table', { name: 'Streams that record' }) },
  {
    name: 'a DVR',
    path: () => `/dvr/${streams.protected()}`,
    ready: (p) => p.getByRole('table', { name: 'Recorded ranges, newest first' }),
  },
  { name: 'assets', path: () => '/assets', ready: (p) => p.getByRole('table', { name: 'Assets' }) },
  { name: 'tokens', path: () => '/tokens', ready: (p) => p.getByRole('heading', { level: 2, name: 'Mint a token' }) },
  {
    name: 'webhooks, none',
    path: () => '/webhooks',
    ready: (p) => p.getByRole('heading', { level: 2, name: 'No webhook targets.' }),
  },
  {
    // Four targets, in each state, with a long target and a long error (served: the harness has none).
    name: 'webhooks',
    path: () => '/webhooks',
    before: serveWebhooks,
    ready: (p) => p.getByRole('table', { name: 'Webhook targets' }),
    fitsFrom: FITS_WEBHOOKS,
  },
  {
    // One policy with the longest code, name and entries (served: a v2.0.0 server has none).
    name: 'playback policies, a long one',
    path: () => '/policies',
    before: servePolicies,
    ready: (p) => p.getByRole('table', { name: 'Playback policies' }),
  },
  {
    name: "a long policy's page",
    path: () => `/policies/${LONG_POLICY.code}`,
    before: servePolicies,
    ready: (p) => p.getByRole('table', { name: 'Refusals by reason' }),
  },
  {
    // Its errors quote what was typed: a host name too long for its rule, with nowhere to break.
    name: 'the policy editor, its errors quoting long entries',
    path: () => `/policies/${LONG_POLICY.code}/edit`,
    before: servePolicies,
    open: async (p) => {
      await p.getByRole('textbox', { name: 'Denied addresses' }).fill('2001:db8:1111:2222:3333:4444:5555:6666/64');
      await p.getByRole('textbox', { name: 'Allowed page domains' }).fill('host'.padEnd(252, 'withnospace'));
      await p.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(p.getByRole('textbox', { name: 'Allowed page domains' })).toHaveAttribute('aria-invalid', 'true');
    },
    ready: (p) => p.getByRole('heading', { name: '2 problems to fix before saving' }),
  },
  {
    name: 'the stream editor, a long policy chosen',
    path: () => `/streams/${streams.edit()}/edit?section=policy`,
    before: servePolicies,
    open: async (p) => {
      await p.getByRole('combobox', { name: 'Playback policy' }).selectOption(LONG_POLICY.code);
    },
    ready: (p) => p.getByRole('link', { name: `Open policy ${LONG_POLICY.code}` }),
  },
  {
    name: 'playback policies',
    path: () => '/policies',
    ready: (p) => p.getByRole('table', { name: 'Playback policies' }),
    v201: true,
  },
  {
    name: "a policy's page",
    path: () => `/policies/${need('OSC_E2E_DENY_POLICY')}`,
    ready: (p) => p.getByRole('list', { name: 'Denied addresses' }),
    v201: true,
  },
  {
    name: 'new policy',
    path: () => '/new-policy',
    ready: (p) => p.getByRole('textbox', { name: 'Code' }),
    v201: true,
  },
  {
    name: 'a stream page with two inputs and its statistics',
    path: () => `/streams/${need('OSC_E2E_SWITCH_STREAM')}`,
    ready: (p) => p.locator('.now-grid .media-summary'),
    v201: true,
  },
  {
    name: 'a policy that is not there',
    path: () => `/policies/${'none'.padEnd(64, 'long0123456789')}`,
    before: servePolicies,
    ready: (p) => p.getByRole('link', { name: 'All playback policies' }),
  },
  {
    name: 'the 404 page',
    path: () => '/no-such-page',
    ready: (p) => p.getByRole('heading', { level: 1, name: 'No page here' }),
  },
];

/**
 * The visible focusable controls inside a fitting table's box (data-fits,
 * which clips sideways) that sit less than a focus ring (2 px wide, 2 px
 * off) from its left or right edge: their ring would be cut.
 */
function ringClipped(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const box of document.querySelectorAll('[data-fits]')) {
      const b = box.getBoundingClientRect();
      for (const el of box.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || (el as HTMLElement).tabIndex < 0) continue;
        if (r.left - b.left < 4 - 0.5 || b.right - r.right < 4 - 0.5) {
          const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30);
          out.push(
            `${el.tagName.toLowerCase()} "${name}" ${Math.round(r.left - b.left)}/${Math.round(b.right - r.right)} px`,
          );
        }
      }
    }
    return out;
  });
}

/**
 * The visible controls of the page whose box leaves the viewport sideways
 * with no ancestor that scrolls sideways: what a person could not reach.
 */
function offscreen(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const scrolls = (el: Element | null): boolean => {
      for (let a = el?.parentElement ?? null; a !== null && a !== document.body; a = a.parentElement) {
        const o = getComputedStyle(a).overflowX;
        if (o === 'auto' || o === 'scroll') return true;
      }
      return false;
    };
    const w = document.documentElement.clientWidth;
    const out: string[] = [];
    for (const el of document.querySelectorAll('a[href], button, input, select, textarea, [role="slider"]')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if ((r.right > w + 1 || r.left < -1) && !scrolls(el)) {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30);
        out.push(`${el.tagName.toLowerCase()} "${name}" at ${Math.round(r.left)}..${Math.round(r.right)}`);
      }
    }
    return out;
  });
}

/**
 * The visible controls under 24 px either way (WCAG 2.5.8). A checkbox or a
 * radio is as large as its label. Left out, as the rule does: a link within
 * a sentence, which is as tall as its line.
 */
function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const inSentence = (el: Element): boolean => {
      if (el.tagName !== 'A' || getComputedStyle(el).display !== 'inline') return false;
      let block = el.parentElement;
      while (block !== null && getComputedStyle(block).display === 'inline') block = block.parentElement;
      const rest = block?.cloneNode(true) as Element | undefined;
      for (const c of rest?.querySelectorAll('a, button, .visually-hidden') ?? []) c.remove();
      return /[\p{L}\p{N}]/u.test(rest?.textContent ?? '');
    };
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, summary, [role="slider"]',
    )) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      const own = el.getBoundingClientRect();
      const label = el.matches('[type="checkbox"], [type="radio"]') ? el.closest('label') : null;
      const r = label?.getBoundingClientRect() ?? own;
      // Hidden from sight (visually-hidden) until focused: its size then is not this one.
      if (own.width <= 1 || own.height <= 1) continue;
      if ((r.width < 23.5 || r.height < 23.5) && !inSentence(el)) {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30);
        out.push(
          `${el.tagName.toLowerCase()}.${el.className} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`,
        );
      }
    }
    return out;
  });
}

for (const size of WIDTHS) {
  test.describe(`${size.width} px`, () => {
    test.use({ viewport: size });

    for (const pg of PAGES) {
      test(`${pg.name}: no sideways overflow, nothing off screen, the nav within reach`, async ({ page }) => {
        test.skip(pg.v201 === true && !maybe('OSC_E2E_V201'), 'needs server v2.0.1');
        await pg.before?.(page);
        await go(page, pg.path());
        await pg.open?.(page);
        await expect(pg.ready(page)).toBeVisible({ timeout: 20_000 });

        // clientWidth: the viewport less a classic scrollbar, where the browser draws one.
        const widths = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          inner: document.documentElement.clientWidth,
        }));
        expect(widths.scroll, 'the page scrolls sideways').toBeLessThanOrEqual(widths.inner);
        expect(await offscreen(page), 'controls off screen').toEqual([]);
        expect(await ringClipped(page), 'focus rings cut by a fitting box').toEqual([]);
        expect(await smallTargets(page), 'targets under 24 px').toEqual([]);
        if (pg.fitsFrom !== undefined && size.width >= pg.fitsFrom) {
          const table = (pg.table ?? pg.ready)(page);
          await expect(table.locator('xpath=..'), 'the table fits its card').toHaveAttribute('data-fits', '');
        }

        const nav = page.getByRole('navigation', { name: 'Main' });
        const toggler = page.getByRole('button', { name: 'Navigation' });
        if (size.width < 768) {
          await expect(nav).toBeHidden();
          await toggler.click();
          await expect(toggler).toHaveAttribute('aria-expanded', 'true');
        } else {
          await expect(toggler).toBeHidden();
        }
        if (size.width < 576) {
          // A thumb's size for the toggler and the page's primary actions.
          const short = await page.evaluate(() =>
            [...document.querySelectorAll('.navbar-toggler, main .btn-primary:not(.btn-sm)')]
              .map((e) => e.getBoundingClientRect())
              .filter((r) => r.width > 0 && r.height < 44)
              .map((r) => Math.round(r.height)),
          );
          expect(short, 'phone targets under 44 px').toEqual([]);
        }
        await expect(nav.getByRole('link', { name: 'Streams' })).toBeVisible();
        await expect(nav.getByRole('button', { name: 'Library' })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(widths.inner);
      });
    }
  });
}

/**
 * A tag of 32 wide glyphs is cut inside what holds it: its card, its row or
 * the page's header, whose other parts keep their place.
 */
for (const size of WIDTHS) {
  test(`${size.width} px: a tag wider than its card is cut inside it`, async ({ page }) => {
    await page.setViewportSize(size);
    await serveLabels(page, streams.open());
    const name = streams.open();
    for (const [path, holder] of [
      [wideTagPath('grid'), `.stream-card[data-name="${name}"]`],
      [wideTagPath('list'), `tr[data-name="${name}"] td.st-name`],
      [`/streams/${name}`, '.page-header'],
    ] as const) {
      await go(page, path);
      const box = page.locator(holder);
      const chip = box.locator('.st-tag').first();
      await expect(chip).toHaveText(WIDE_TAG, { timeout: 20_000 });
      const out = await box.evaluate((el) => {
        const css = getComputedStyle(el);
        const right = el.getBoundingClientRect().right - Number.parseFloat(css.paddingRight);
        return [...el.querySelectorAll('.st-tag, .stream-card-viewers')]
          .map((e) => ({ text: e.textContent, over: Math.round(e.getBoundingClientRect().right - right) }))
          .filter((e) => e.over > 0);
      });
      expect(out, `${path}: past the edge of ${holder}`).toEqual([]);
      await expect(chip, `${path}: the whole tag`).toHaveAttribute('title', new RegExp(WIDE_TAG));
      await fits(page, path);
    }
  });
}

/** The dialogs a phone opens: each fits the screen, and nothing in it scrolls sideways but a diff or a table. */
const DIALOGS: {
  name: string;
  path: () => string;
  /** Routes set up before the page is opened. */
  before?: (p: Page) => Promise<void>;
  open: (p: Page) => Promise<void>;
  dialog: string | RegExp;
}[] = [
  {
    name: 'Settings',
    path: () => '/',
    open: (p) => menu(p, 'Settings'),
    dialog: 'Settings',
  },
  {
    name: 'Upload a video',
    path: () => '/vod',
    open: async (p) => {
      await p.getByRole('table', { name: 'VOD mounts' }).getByRole('link').first().click();
      await p.getByRole('button', { name: 'Upload a video' }).click();
    },
    dialog: /^Upload a video to /,
  },
  {
    name: 'Upload an asset',
    path: () => '/assets',
    open: (p) => p.getByRole('button', { name: 'Upload an asset', exact: true }).click(),
    dialog: 'Upload an asset',
  },
  {
    name: "the config's review",
    path: () => '/config',
    open: async (p) => {
      const box = p.getByRole('textbox', { name: 'Config YAML' });
      await box.click();
      await p.keyboard.press('ControlOrMeta+End');
      await p.keyboard.type('\n# responsive');
      await p.getByRole('button', { name: 'Save', exact: true }).click();
    },
    dialog: 'Review the save',
  },
  {
    name: 'the question that restarts a stream',
    path: () => `/streams/${streams.open()}`,
    before: (p) => serveLabels(p, streams.open()),
    open: (p) => p.getByRole('button', { name: 'Restart', exact: true }).click(),
    dialog: /^Restart /,
  },
  {
    // A target whose name and URL are long.
    name: 'the question that switches a push target off',
    path: () => `/streams/${streams.open()}`,
    before: (p) => serveLabels(p, streams.open()),
    open: (p) => p.getByRole('list', { name: 'Push destinations' }).getByRole('checkbox').first().click(),
    dialog: /^Switch off /,
  },
];

test.describe('375 px dialogs', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const d of DIALOGS) {
    test(`${d.name} fits the screen`, async ({ page }) => {
      await d.before?.(page);
      await go(page, d.path());
      await d.open(page);
      const dialog = page.getByRole('dialog', { name: d.dialog });
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      if (box === null) return;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      expect(box.height).toBeLessThanOrEqual(812);
      expect(await offscreen(page), 'controls off screen').toEqual([]);
      expect(await smallTargets(page), 'targets under 24 px').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });
  }
});

/** The links of the stream editor's policy section, the long code's wrapped in its card, are at least 24 px tall. */
test('375 px: the policy section links are targets of 24 px, and a long code wraps', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await servePolicies(page);
  await go(page, `/streams/${streams.edit()}/edit?section=policy`);
  const card = page.getByRole('region', { name: 'Playback policy' });
  await card.getByRole('combobox', { name: 'Playback policy' }).selectOption(LONG_POLICY.code);
  const open = card.getByRole('link', { name: `Open policy ${LONG_POLICY.code}` });
  await expect(open).toBeVisible();
  for (const link of [open, card.getByRole('link', { name: 'Edit policies' })])
    expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(24);
  await fits(page, 'the policy section');
});

/** A rendition's one line, too long for a phone, wraps beside its chevron and not under it. Nothing is saved. */
test("375 px: a rendition's long summary wraps beside its chevron", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await go(page, `/streams/${streams.edit()}/edit`);
  const card = page.getByRole('region', { name: 'Transcoder' });
  await card.getByRole('button', { name: 'Add rendition' }).click();
  await card.getByRole('textbox', { name: 'Label' }).fill('a-long-label-for-one-rung');
  const summary = card.locator('.rung summary');
  await expect(summary).toContainText('a-long-label-for-one-rung');
  const at = await summary.evaluate((el) => {
    const text = el.querySelector('.rung-summary')?.getBoundingClientRect();
    return { indent: (text?.left ?? 0) - el.getBoundingClientRect().left, height: text?.height ?? 0 };
  });
  expect(at.height, 'the summary takes two lines').toBeGreaterThan(30);
  expect(at.indent, 'beside the chevron').toBeGreaterThan(20);
  await fits(page, 'the rendition');
  await page.getByRole('button', { name: 'Discard changes' }).click();
});

/**
 * A policy's delete dialogs with the longest code and stream names: the
 * confirm, that it changed, who still names the policy, and the toast once
 * it is gone. Every line is inside its box, so a person can read which
 * stream to fix. The links to who uses it are at least 24 px tall.
 */
for (const size of WIDTHS.filter((s) => s.width <= 768)) {
  test(`${size.width} px: a long policy's page and its delete dialogs show every name whole`, async ({ page }) => {
    await page.setViewportSize(size);
    await servePolicies(page, ['precondition_failed', 'policy_in_use', 'not_found']);
    await go(page, `/policies/${LONG_POLICY.code}`);

    const links = page.getByRole('region', { name: 'Used by' }).getByRole('link');
    await expect(links).toHaveCount(LONG_POLICY.streams.length);
    const heights = await links.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    expect(Math.min(...heights), 'Used by link height').toBeGreaterThanOrEqual(24);

    const dialog = page.getByRole('dialog', { name: `Delete policy ${LONG_POLICY.code}?` });
    /** The box's text that is cut at its edge, or hidden by its body's sideways scroll. */
    const cut = (of: Locator) =>
      of.evaluate((d) => {
        const b = d.getBoundingClientRect();
        const out: string[] = [];
        const walk = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of range.getClientRects())
            if (r.left < b.left || r.right > b.right) out.push(`${n.textContent} at ${r.left}..${r.right}`);
        }
        const body = d.querySelector('.modal-body');
        if (body !== null && body.scrollWidth > body.clientWidth) out.push('the body scrolls sideways');
        return out;
      });

    const open = page.getByRole('main').getByRole('button', { name: 'Delete', exact: true }).first();
    const confirm = dialog.getByRole('button', { name: 'Delete', exact: true });
    await open.click();
    await expect(dialog).toContainText('This cannot be undone.');
    expect(await cut(dialog), 'the confirm').toEqual([]);
    await fits(page, 'the confirm');

    await confirm.click();
    await expect(dialog.getByRole('alert')).toContainText('Someone changed policy');
    expect(await cut(dialog), 'the changed notice').toEqual([]);
    await dialog.getByRole('button', { name: 'Read again' }).click();
    await expect(dialog).toHaveCount(0);

    await open.click();
    await confirm.click();
    await expect(dialog.getByRole('link')).toHaveCount(LONG_POLICY.streams.length + 1);
    expect(await cut(dialog), 'the in-use list').toEqual([]);
    await fits(page, 'the in-use list');
    const users = await dialog
      .getByRole('link')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    expect(Math.min(...users), 'in-use link height').toBeGreaterThanOrEqual(24);
    await page.keyboard.press('Escape');

    await open.click();
    await confirm.click();
    const toast = page.locator('.toast', { hasText: 'was already deleted.' });
    await expect(toast).toBeVisible();
    expect(await cut(toast), 'the toast').toEqual([]);
    const at = await toast.boundingBox();
    expect((at?.x ?? -1) >= 0 && (at?.x ?? 0) + (at?.width ?? 0) <= size.width, 'the toast is in the window').toBe(
      true,
    );

    // The list it goes to: the long code wraps, so the name beside it keeps a readable width.
    const row = page.getByRole('table', { name: 'Playback policies' }).locator('tbody tr').first();
    await expect(row).toBeVisible();
    const actions = await row.getByRole('button', { name: /^Actions for / }).boundingBox();
    expect((actions?.x ?? 0) + (actions?.width ?? 0), 'the row actions need no sideways scroll').toBeLessThanOrEqual(
      size.width,
    );
  });
}

/**
 * The mint result in its dialog (the stream page's Mint a play token): it
 * fits a phone with the token and its URL table, and nothing is pushed off
 * screen. The token is noleak's one allowed value while it shows.
 */
test.describe('375 px, the mint result', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the minted token and its URLs fit the screen', async ({ page, noleak }) => {
    await go(page, `/streams/${streams.protected()}`);
    await page.getByRole('radio', { name: 'SRT' }).click();
    await page.getByRole('button', { name: 'Mint a play token' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Mint a token' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Mint', exact: true }).click();
    const shown = dialog.locator('.mint-token-text');
    await expect(shown).toBeVisible();
    const end = noleak.allowToken((await shown.textContent()) ?? '');
    await expect(dialog.getByRole('table', { name: 'Play URLs' })).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    if (box !== null) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
    }
    // The token wraps inside the dialog rather than widening it.
    const token = await shown.boundingBox();
    expect((token?.x ?? -1) >= 0 && (token?.x ?? 0) + (token?.width ?? 0) <= 375).toBe(true);
    await fits(page, 'the mint result');
    // A thumb's size for its primary action.
    expect(
      (await dialog.getByRole('button', { name: 'Done', exact: true }).boundingBox())?.height ?? 0,
    ).toBeGreaterThanOrEqual(44);
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(shown).toHaveCount(0);
    end();
  });
});

/**
 * A stream as long as names and URLs get: a 63-character name, and seven
 * inputs whose URLs are long. The first never answers (1 s), so it runs on
 * its second, a backup: Degraded. Each width makes its own and deletes it.
 */
async function makeLong(other: OtherEditor, width: number): Promise<string> {
  const name = `rsp${width}-${Date.now().toString(36)}-`.padEnd(63, 'long-stream-name-0123456789');
  const never = (n: number) => ({
    url: `http://127.0.0.1:9/a-long-path-to-a-source-that-never-answers/playlist-number-${n}/never.ts`,
    timeout_sec: 1,
  });
  const made = await other.request.put(`/api/v1/streams/${name}`, {
    data: JSON.stringify({
      inputs: [
        never(1),
        { url: `${await firstMount(other)}://${VOD_FILE}` },
        never(3),
        never(4),
        never(5),
        never(6),
        never(7),
      ],
      outputs: { hls: true },
    }),
    headers: { 'Content-Type': 'application/json' },
  });
  expect(made.status()).toBe(201);
  return name;
}

/** No sideways page scroll and nothing off screen, as each page above. */
async function fits(page: Page, what: string): Promise<void> {
  const w = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    inner: document.documentElement.clientWidth,
  }));
  expect(w.scroll, `${what}: the page scrolls sideways`).toBeLessThanOrEqual(w.inner);
  expect(await offscreen(page), `${what}: controls off screen`).toEqual([]);
}

for (const size of WIDTHS) {
  test.describe(`${size.width} px, a long stream`, () => {
    test.use({ viewport: size });
    let name = '';

    test.afterEach(async ({ otherEditor }) => {
      if (name !== '') await otherEditor.request.delete(`/api/v1/streams/${name}`);
    });

    test('Degraded with a 63-character name: the list, the grid, its page, Kick and the editor review fit', async ({
      page,
      otherEditor,
      media,
    }) => {
      test.setTimeout(120_000);
      name = await makeLong(otherEditor, size.width);

      // The list: the name wraps, the Degraded badge (and its hidden words) stay in the table's box.
      await go(page, '/streams');
      const row = page.getByRole('table', { name: 'Streams' }).locator(`tr[data-name="${name}"]`);
      await expect(row.getByText('Degraded')).toBeVisible({ timeout: 60_000 });
      await fits(page, 'the stream list');
      if (size.width >= 1200) {
        // From xl the list fits its card even with this stream (no sideways scroll in its box).
        await expect(page.locator('.table-wrap:has(> table.stream-table)')).toHaveAttribute('data-fits', '');
      }
      // Full width at every size (the user's rule): the page is the window less the shell's gutters.
      const pageBox = await page.locator('.os-page').boundingBox();
      expect(pageBox?.width ?? 0).toBeGreaterThan(size.width - 64);

      // The grid: its card wraps the name and shows Degraded within it. One column below about
      // 590 px (that card takes the row's width), then more as the window widens: a wide screen
      // gains columns, not wider cards. At the sizes checked here no card is wider than 30rem.
      await go(page, '/streams?view=grid');
      const card = page.locator(`.stream-card[data-name="${name}"]`);
      await expect(card.getByText('Degraded')).toBeVisible({ timeout: 60_000 });
      await fits(page, 'the stream grid');
      expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth), 'the card scrolls sideways').toBe(0);
      const cols = await page
        .locator('.stream-grid')
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      if (size.width < 576) expect(cols).toBe(1);
      else expect(cols).toBeGreaterThanOrEqual(2);
      if (size.width >= 1440) expect(cols).toBeGreaterThanOrEqual(4);
      if (size.width >= 2560) expect(cols).toBeGreaterThanOrEqual(7);
      expect((await card.boundingBox())?.width ?? 0).toBeLessThanOrEqual(480);

      if (size.width >= 1200) {
        // The VOD folder lists this stream under Used by: the table still fits its card.
        await go(page, '/vod');
        await page.getByRole('table', { name: 'VOD mounts' }).getByRole('link').first().click();
        const folder = page.getByRole('table', { name: /^Folder / });
        await expect(folder.getByText(name)).toBeVisible();
        await expect(folder.locator('xpath=..')).toHaveAttribute('data-fits', '');
        await fits(page, 'the VOD folder');
      }

      // Its page: seven long URLs in the Inputs card.
      await go(page, `/streams/${name}`);
      await expect(page.getByRole('table', { name: 'Inputs' })).toBeVisible();
      await fits(page, 'the stream page');

      // Kick on a session of it (a playlist GET, as sessions.spec): the dialog fits (Cancel; nothing is ended).
      const playlist = `${await mediaOrigin(otherEditor)}/live/${name}/hls/index.m3u8`;
      await expect.poll(async () => (await media.get(playlist)).status(), { timeout: 30_000 }).toBe(200);
      await go(page, `/sessions?stream=${name}`);
      const kick = page.getByRole('button', { name: `Kick 127.0.0.1 from ${name}` }).first();
      await expect(kick).toBeVisible({ timeout: 30_000 });
      await kick.click();
      const dialog = page.getByRole('dialog', { name: 'Kick session' });
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= size.width).toBe(true);
      await fits(page, 'the Kick dialog');
      await dialog.getByRole('button', { name: 'Cancel' }).click();

      // The editor's review step: a diff of seven inputs. A phone gets one unified view.
      await go(page, `/streams/${name}/edit?section=outputs`);
      await page.getByRole('checkbox', { name: 'DASH' }).click();
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByRole('heading', { name: 'Review the save' })).toBeVisible();
      await expect(page.locator('.diff .cm-editor').first()).toBeVisible();
      expect(await page.locator('.diff-unified').count()).toBe(size.width < 576 ? 1 : 0);
      await fits(page, 'the editor review');
    });
  });
}

/**
 * The stream page's Switch input menu (the Now card): its panel is clamped
 * 8 px inside the window, so it never widens the page, not even where the
 * Now card is the right-hand column with its toggle near the window's
 * right edge (1200 to 1366 px). It stays in the page, not fixed: a fixed
 * panel closed when the scroll that brought the toggle into view landed
 * after the click (768 and 1024 px). The status is served as a v2.0.1
 * server's (serveSwitchable); nothing is switched.
 */
for (const size of [...WIDTHS, { width: 1280, height: 800 }, { width: 1366, height: 768 }]) {
  test(`${size.width} px: the stream page's Switch input menu stays inside the window`, async ({ page }) => {
    await page.setViewportSize(size);
    await serveSwitchable(page);
    await go(page, `/streams/${streams.open()}`);
    const toggle = page.getByRole('button', { name: 'Switch input', exact: true });
    await expect(toggle).toBeVisible({ timeout: 30_000 });
    await toggle.click();
    const panel = page.locator('.input-switch-menu > .dropdown-menu');
    const items = panel.locator('.dropdown-item');
    await expect(items).toHaveCount(2);
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(box).not.toBeNull();
    if (box !== null) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height);
    }
    await fits(page, 'the open Switch input menu');
    // Each item is what is at its centre: nothing covers it.
    const hit = await items.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return at !== null && el.contains(at);
      }),
    );
    expect(hit).toEqual([true, true]);
    // In the page, moved sideways from the toggle's place (unclamped, it overflowed at 1200 to 1366 px).
    expect(await panel.evaluate((el) => getComputedStyle(el).position)).toBe('absolute');
    await expect(panel).toHaveAttribute('style', /left: -?\d+(\.\d+)?px/);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(toggle).toBeFocused();
  });
}

/**
 * The same menu, left open while a status read lengthens the words beside
 * it (pinned, 12 switches): its toggle moves right, and the panel is placed
 * again rather than carried past the window's edge.
 */
for (const size of [
  { width: 1200, height: 800 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
]) {
  test(`${size.width} px: the open Switch input menu stays inside when its toggle moves`, async ({ page }) => {
    await page.setViewportSize(size);
    let grown = false;
    await serveSwitchable(page, () => ({
      active_input: 0,
      pinned_input: grown ? 0 : -1,
      input_switches: grown ? 12 : 0,
    }));
    await go(page, `/streams/${streams.open()}`);
    const toggle = page.getByRole('button', { name: 'Switch input', exact: true });
    await expect(toggle).toBeVisible({ timeout: 30_000 });
    await toggle.click();
    const panel = page.locator('.input-switch-menu > .dropdown-menu');
    await expect(panel).toBeVisible();
    grown = true;
    // With the event feed open a status is read each 30 s only; the tab shown again reads it at once.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
    await expect(page.locator('.now-inputs .input-words')).toHaveText(/pinned · 12 switches/, { timeout: 30_000 });
    // Open all along: the pin adds Back to automatic.
    await expect(panel.locator('.dropdown-item')).toHaveCount(3);
    const box = await panel.boundingBox();
    expect(box).not.toBeNull();
    if (box !== null) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    }
    await fits(page, 'the Switch input menu after its toggle moved');
  });
}

/**
 * The list's compact menu on a row at the viewport's foot (1200 px, the
 * narrowest with the Input column): it opens upward, its foot just above
 * the toggle, inside the viewport.
 */
test("1200 px: the list's compact Switch input menu opens upward at the foot", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await serveSwitchable(page, () => ({ active_input: 0, pinned_input: 0 }));
  await go(page, '/streams');
  await page.getByRole('searchbox').fill(streams.open());
  const toggle = page.getByRole('button', { name: `Switch input of ${streams.open()}` });
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('tr[data-name]')).toHaveCount(1);
  const row = await toggle.boundingBox();
  expect(row).not.toBeNull();
  if (row === null) return;
  await page.setViewportSize({ width: 1200, height: Math.ceil(row.y + row.height + 24) });
  await toggle.click();
  const panel = page.locator('.input-switch-menu > .dropdown-menu');
  await expect(panel).toHaveAttribute('data-placement', 'top');
  await expect(panel.locator('.dropdown-item')).toHaveCount(3);
  const [p, t] = [await panel.boundingBox(), await toggle.boundingBox()];
  expect(p).not.toBeNull();
  expect(t).not.toBeNull();
  if (p === null || t === null) return;
  expect(p.y).toBeGreaterThanOrEqual(0);
  expect(Math.abs(t.y - 2 - (p.y + p.height))).toBeLessThanOrEqual(1);
  await fits(page, "the list's open Switch input menu");
});

/** The open panel is whole inside the window, each item is what is at its centre, and the page does not scroll sideways. */
async function panelInside(page: Page, panel: Locator, what: string): Promise<void> {
  await expect(panel).toBeVisible();
  const at = await panel.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return {
      inside: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight,
      covered: [...el.querySelectorAll('.dropdown-item')]
        .filter((i) => {
          const r = i.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return hit === null || !i.contains(hit);
        })
        .map((i) => i.textContent),
    };
  });
  expect(at, what).toEqual({ inside: true, covered: [] });
  await fits(page, what);
}

/** Scrolls to toggle and opens its menu, the scroll's event past: a fixed panel closes on any scroll. */
async function openMenu(page: Page, toggle: Locator): Promise<void> {
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  await toggle.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await toggle.click();
}

for (const size of WIDTHS) {
  test(`${size.width} px: the Policies list with the last row's actions open`, async ({ page }) => {
    test.skip(!maybe('OSC_E2E_V201'), 'needs server v2.0.1');
    await page.setViewportSize(size);
    await go(page, '/policies');
    const row = page.getByRole('table', { name: 'Playback policies' }).locator('tbody tr').last();
    await openMenu(page, row.getByRole('button', { name: /^Actions for / }));
    await expect(row.locator('.dropdown-menu .dropdown-item')).toHaveCount(2);
    await panelInside(page, row.locator('.dropdown-menu'), "the last policy's actions");
  });
}

/** The list shows its Input column, and so its compact Switch input menu, from this width: streams.css hides td.st-input below it. */
const INPUT_COLUMN_FROM = 1200;

for (const size of WIDTHS.filter((s) => s.width >= INPUT_COLUMN_FROM)) {
  test(`${size.width} px: the streams list with the compact Switch input menu open`, async ({ page }) => {
    await page.setViewportSize(size);
    // The longest words beside the toggle.
    await serveSwitchable(page, () => ({ active_input: 0, pinned_input: 0, input_switches: 12 }));
    await go(page, '/streams');
    const toggle = page.getByRole('button', { name: `Switch input of ${streams.open()}` });
    await expect(toggle).toBeVisible({ timeout: 30_000 });
    // The words and the toggle keep to their column: neither is drawn over the next one.
    const over = await page.locator('td.st-input').evaluateAll((cells) =>
      cells.flatMap((td) => {
        const right = td.getBoundingClientRect().right;
        return [...td.querySelectorAll('.input-words, button')]
          .filter((el) => el.getBoundingClientRect().right > right)
          .map(
            (el) => `${el.textContent || el.getAttribute('aria-label')} by ${el.getBoundingClientRect().right - right}`,
          );
      }),
    );
    expect(over, 'drawn over the next column').toEqual([]);
    // Alone, so that another spec's stream does not move the row under the open menu.
    await page.getByRole('searchbox', { name: 'Filter streams' }).fill(streams.open());
    await expect(page.locator('tr[data-name]')).toHaveCount(1);
    await openMenu(page, toggle);
    const panel = page.locator('.input-switch-menu > .dropdown-menu');
    await expect(panel.locator('.dropdown-item')).toHaveCount(3);
    await panelInside(page, panel, "the list's open Switch input menu");
  });
}

/**
 * A table's header: while the table fits its card the box does not clip
 * (data-fits) and the header sticks to the page as it scrolls; when it is
 * wider (a phone) the box scrolls sideways and the page does not. The
 * Events page, with 60 events served in place of the live feed.
 */
test.describe('a table header', () => {
  test.use({ who: 'none' });
  const LONG = 'a-stream-name-of-sixty-three-characters-for-the-events-table-01';

  test('at 1440 px a fitting table keeps its header pinned to the page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await serveFeed(page, inputSwitches(LONG, 60));
    await signIn(page, 'editor');
    await go(page, '/events');
    const table = page.getByRole('table', { name: 'Events, newest first' });
    await expect(table.locator('tbody tr')).toHaveCount(60, { timeout: 20_000 });
    await expect(table.locator('xpath=..')).toHaveAttribute('data-fits', '');
    const head = table.locator('thead th').first();
    const start = (await head.boundingBox())?.y ?? 0;
    expect(start).toBeGreaterThan(0);
    await page.mouse.wheel(0, 1200);
    await expect.poll(async () => page.evaluate(() => window.scrollY)).toBeGreaterThan(start);
    // Scrolled past where it was, the header is at the top of the window.
    await expect.poll(async () => Math.round((await head.boundingBox())?.y ?? -1)).toBe(0);
    // And it hides the rows under it: it is what is at its centre, on an opaque background.
    const pinned = await head.evaluate((th) => {
      const r = th.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const bg = getComputedStyle(th).backgroundColor;
      // rgba(r, g, b, a), or a modern colour function's "/ a" (Tabler's tints compute to oklab).
      const alpha = (/\/\s*([\d.]+%?)\s*\)$/.exec(bg) ?? /^rgba\([^)]*,\s*([\d.]+)\)$/.exec(bg))?.[1];
      const a = alpha === undefined ? 1 : alpha.endsWith('%') ? Number.parseFloat(alpha) / 100 : Number(alpha);
      return { hit: hit !== null && th.contains(hit), opaque: a === 1, bg };
    });
    expect(pinned.hit, 'the pinned header is on top').toBe(true);
    expect(pinned.opaque, `the pinned header's background ${pinned.bg} is opaque`).toBe(true);
  });

  test('at 1440 px a fitting table that grows never widens the page, not for a frame', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await serveFeed(page, inputSwitches(LONG, 20));
    await signIn(page, 'editor');
    await go(page, '/events');
    const table = page.getByRole('table', { name: 'Events, newest first' });
    await expect(table.locator('tbody tr')).toHaveCount(20, { timeout: 20_000 });
    const box = table.locator('xpath=..');
    await expect(box).toHaveAttribute('data-fits', '');
    // The table grows past its card, as a live row with a long value would; measured on the
    // next frame, before TableScroll has re-rendered.
    const widths = await table.evaluate(
      (t) =>
        new Promise<{ page: number; inner: number }>((done) => {
          (t as HTMLElement).style.minWidth = '3000px';
          requestAnimationFrame(() =>
            done({ page: document.documentElement.scrollWidth, inner: document.documentElement.clientWidth }),
          );
        }),
    );
    expect(widths.page, 'the page grew on the next frame').toBeLessThanOrEqual(widths.inner);
    // Then the box scrolls: a named group, with no data-fits.
    await expect(page.getByRole('group', { name: 'Events, newest first' })).toBeVisible();
    await expect(box).not.toHaveAttribute('data-fits');
    await fits(page, 'the Events page once its table grew');
  });

  test('at 375 px a wider table scrolls in its box, never the page', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await serveFeed(page, inputSwitches(LONG, 60));
    await signIn(page, 'editor');
    await go(page, '/events');
    const table = page.getByRole('table', { name: 'Events, newest first' });
    await expect(table.locator('tbody tr')).toHaveCount(60, { timeout: 20_000 });
    const box = page.getByRole('group', { name: 'Events, newest first' });
    await expect(box).not.toHaveAttribute('data-fits');
    expect(await box.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await fits(page, 'the Events page at 375 px');
  });
});

/** Where a metric name wraps: only after an underscore, never mid-word. */
for (const width of [375, 1200, 1440, 1920]) {
  test(`${width} px: metric names wrap only after an underscore`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await go(page, '/metrics');
    await expect(page.locator('.mx-family .mx-name').first()).toBeVisible({ timeout: 20_000 });
    const bad = await page.locator('.mx-family .mx-name').evaluateAll((names) => {
      const out: string[] = [];
      for (const h of names) {
        let prev: { ch: string; top: number } | null = null;
        const walk = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
          const text = n.textContent ?? '';
          for (let i = 0; i < text.length; i++) {
            const r = document.createRange();
            r.setStart(n, i);
            r.setEnd(n, i + 1);
            const top = Math.round(r.getBoundingClientRect().top);
            if (prev !== null && top > prev.top && prev.ch !== '_') out.push(`${h.textContent} after "${prev.ch}"`);
            prev = { ch: text[i] ?? '', top };
          }
        }
        if (h.scrollWidth > h.clientWidth + 1) out.push(`${h.textContent} overflows`);
      }
      return out;
    });
    expect(bad).toEqual([]);
  });
}

/** The longest group prefix (groups.ts) must read whole in the filter box a group's button fills. */
for (const width of [375, 1440]) {
  test(`${width} px: the metrics filter shows a whole group prefix`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await go(page, '/metrics');
    const filter = page.getByLabel('Name starts with');
    for (const prefix of ['openstreamer_stream_input_', 'openstreamer_play_refused_']) {
      await filter.fill(prefix);
      const over = await filter.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(over, `${prefix} is cut in the filter box`).toBeLessThanOrEqual(0);
    }
    await fits(page, `the Metrics page at ${width} px`);
  });
}

/** Serves the open stream's documents as inheriting its outputs from the longest template name, with an input whose URL nothing breaks. */
async function serveLongTemplate(page: Page): Promise<void> {
  const own = `/api/v1/streams/${streams.open()}`;
  await page.route(
    (url) => url.pathname === own || url.pathname === `${own}/resolved`,
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const res = await route.fetch();
      const input = { url: `http://127.0.0.1:9/${'a'.repeat(200)}.m3u8` };
      const doc = (await res.json()) as { inputs?: unknown[]; outputs?: unknown };
      // The outputs come from the template: inherited, so their marks name it.
      if (!route.request().url().endsWith('/resolved')) delete doc.outputs;
      return route.fulfill({
        response: res,
        json: { ...doc, template: LONG_POLICY.template, inputs: [...(doc.inputs ?? []), input] },
      });
    },
  );
}

/** The header's Template link, the configuration cards' marks and the editor's all name it. */
test('375 px: the longest template name wraps on the stream page and in the editor', async ({ page }) => {
  await serveLongTemplate(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await go(page, `/streams/${streams.open()}`);
  const link = page.locator('.sd-template').getByRole('link', { name: LONG_POLICY.template });
  await expect(link).toBeVisible();
  await expect(page.locator('.sc-card .src-mark[data-src="inherited"]').first()).toBeVisible();
  await fits(page, 'the stream page under a long template');
  /** The names of the template that run past the window (those of the Documents table scroll in its box). */
  const cut = () =>
    page
      .locator('.sd-template, .sc-intro, .card-header .src-mark')
      .evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().right > innerWidth).map((e) => e.className));
  expect(await cut(), 'past the window').toEqual([]);

  await go(page, `/streams/${streams.open()}/edit`);
  await expect(page.locator('.card-header .src-mark[data-src="inherited"]').first()).toBeVisible();
  await fits(page, 'the editor under a long template');
  expect(await cut(), 'past the window').toEqual([]);
});

/** The open Documents section: its table and a JSON line scroll or wrap inside it. */
test("375 px: a stream's open Documents stay in their card", async ({ page }) => {
  await serveLongTemplate(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await go(page, `/streams/${streams.open()}`);
  await page.getByText('Documents: as written and as it runs').click();
  const card = page.locator('.sd-docs-card');
  await expect(card.locator('.unit-table')).toBeVisible();
  const over = await card.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(over, 'the open Documents run past their card').toBeLessThanOrEqual(0);
});

/**
 * A play the media server refuses, on a stream with a playback policy: the
 * resolved document, the policy's status (its counts, then more on each
 * read) and the 403 are served here, so any server will do.
 */
async function refusePlay(page: Page, grows: boolean): Promise<void> {
  let reads = 0;
  const cors = async (route: Route) => ({
    'Access-Control-Allow-Origin': (await route.request().headerValue('origin')) ?? '*',
    'Access-Control-Allow-Headers': 'Authorization, Accept',
  });
  await page.route(`**/live/${streams.open()}/**`, async (route) =>
    route.fulfill({ status: 403, headers: await cors(route), body: '' }),
  );
  await page.route(`**/api/v1/streams/${streams.open()}/resolved`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const res = await route.fetch();
    return route.fulfill({ response: res, json: { ...(await res.json()), playback_policy: 'geo-vn' } });
  });
  await page.route('**/api/v1/policies/geo-vn**', async (route) => {
    const headers = await cors(route);
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const status = new URL(route.request().url()).pathname.endsWith('/status');
    const json = status
      ? { code: 'geo-vn', streams: [], templates: [], refused: { country_not_allowed: grows ? ++reads : 1 } }
      : { code: 'geo-vn', allow_countries: ['vn'] };
    return route.fulfill({ status: 200, headers, json });
  });
}

/** A phone's stage is short: a policy's refusal still reads whole over the live bar, with nothing to scroll. */
for (const width of [320, 375]) {
  for (const { grows, says } of [
    { grows: true, says: 'geo-vn refused it (country not allowed).' },
    { grows: false, says: 'geo-vn counted no refusal: the viewer may have been kicked, or the token refused.' },
  ]) {
    test(`${width} px: a refusal that ${grows ? 'names a reason' : 'no count explains'} reads whole`, async ({
      page,
    }) => {
      await refusePlay(page, grows);
      await page.setViewportSize({ width, height: 812 });
      await go(page, `/streams/${streams.open()}`);
      const box = page.locator('.player-trouble--failed');
      await expect(box).toContainText(says, { timeout: 40_000 });
      const cut = await box.evaluate((el) => {
        const bar = el.parentElement?.querySelector('.player-bar')?.getBoundingClientRect();
        return {
          scrolls: el.scrollHeight - el.clientHeight,
          overBar: Math.round(el.getBoundingClientRect().bottom - (bar?.top ?? Number.POSITIVE_INFINITY)),
          stage: el.parentElement?.clientHeight,
          bar: bar?.height,
        };
      });
      expect(cut.scrolls, JSON.stringify(cut)).toBeLessThanOrEqual(0);
      expect(cut.overBar, JSON.stringify(cut)).toBeLessThanOrEqual(0);
      await fits(page, `the refused player at ${width} px`);
    });
  }
}
