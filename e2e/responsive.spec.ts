import type { Locator, Page } from '@playwright/test';
import { expect, go, menu, streams, test } from './fixtures';

/**
 * The console is responsive (2026-12-17): every main page, at a phone's
 * (375), a tablet's (768 and 1024) and a desktop's (1920) width, has no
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
  { width: 1920, height: 1080 },
];

/** Each page by its route; open, when given, is a click that reaches it from the route. */
const PAGES: { name: string; path: () => string; open?: (p: Page) => Promise<void>; ready: (p: Page) => Locator }[] = [
  { name: 'dashboard', path: () => '/', ready: (p) => p.getByRole('heading', { level: 1, name: 'Dashboard' }) },
  {
    name: 'streams',
    path: () => '/streams',
    // The input dots' column folds away on narrow screens: the first row's name.
    ready: (p) => p.getByRole('table', { name: 'Streams' }).locator('tbody tr td').first(),
  },
  {
    name: 'a stream page',
    path: () => `/streams/${streams.open()}`,
    ready: (p) => p.getByRole('table', { name: `Sessions of ${streams.open()}` }),
  },
  {
    name: 'the editor',
    path: () => `/streams/${streams.edit()}/edit`,
    ready: (p) => p.getByRole('heading', { level: 1, name: `Edit ${streams.edit()}` }),
  },
  {
    name: 'new stream',
    path: () => '/new-stream',
    ready: (p) => p.getByRole('heading', { level: 1, name: 'New stream' }),
  },
  { name: 'config', path: () => '/config', ready: (p) => p.getByRole('textbox', { name: 'Config YAML' }) },
  { name: 'sessions', path: () => '/sessions', ready: (p) => p.getByRole('table', { name: 'Sessions' }) },
  { name: 'events', path: () => '/events', ready: (p) => p.getByRole('table', { name: 'Events, newest first' }) },
  { name: 'metrics', path: () => '/metrics', ready: (p) => p.locator('.mx-family .mx-table').first() },
  { name: 'VOD', path: () => '/vod', ready: (p) => p.getByRole('table', { name: 'VOD mounts' }) },
  {
    name: 'a VOD folder',
    path: () => '/vod',
    open: (p) => p.getByRole('table', { name: 'VOD mounts' }).getByRole('link').first().click(),
    ready: (p) => p.getByRole('navigation', { name: 'Folder' }),
  },
  { name: 'the DVR list', path: () => '/dvr', ready: (p) => p.getByRole('table', { name: 'Streams that record' }) },
  {
    name: 'a DVR',
    path: () => `/dvr/${streams.protected()}`,
    ready: (p) => p.getByRole('table', { name: 'Recorded ranges, newest first' }),
  },
  { name: 'assets', path: () => '/assets', ready: (p) => p.getByRole('table', { name: 'Assets' }) },
  { name: 'tokens', path: () => '/tokens', ready: (p) => p.getByRole('heading', { level: 2, name: 'Mint a token' }) },
  { name: 'webhooks', path: () => '/webhooks', ready: (p) => p.getByRole('heading', { level: 1, name: 'Webhooks' }) },
];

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

for (const size of WIDTHS) {
  test.describe(`${size.width} px`, () => {
    test.use({ viewport: size });

    for (const pg of PAGES) {
      test(`${pg.name}: no sideways overflow, nothing off screen, the nav within reach`, async ({ page }) => {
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

/** The dialogs a phone opens: each fits the screen, and nothing in it scrolls sideways but a diff or a table. */
const DIALOGS: { name: string; path: () => string; open: (p: Page) => Promise<void>; dialog: string | RegExp }[] = [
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
];

test.describe('375 px dialogs', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const d of DIALOGS) {
    test(`${d.name} fits the screen`, async ({ page }) => {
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
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });
  }
});
