import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BrowserContext, type Page, test as plain } from '@playwright/test';
import {
  type Creds,
  consoleUrl,
  creds,
  expect,
  fillSignIn,
  go,
  maybe,
  menu,
  mode,
  need,
  serverAddress,
  test,
} from './fixtures';

/**
 * The long-lived tab: the console's Dashboard, open for days beside a soak
 * of the server and sampled every 10 min into $OSC_SOAK_OUT/console-tab.jsonl.
 * The soak judges the lines; the spec only writes them.
 *
 * - `soak tab` is the real one. It runs with OSC_SOAK_URL, _USER, _PASSWORD,
 *   _MIN_HOURS and _OUT set (in the file OSC_E2E_ENV_FILE names) and nothing
 *   else of the env contract, so it uses Playwright's own test: the suite's
 *   fixtures want the harness's variables. It ends once the minimum hours
 *   have passed and $OSC_SOAK_OUT/stop exists.
 * - `soak tab short` and `soak tab recovers` run the same loop against the
 *   harness, with a period of seconds.
 */

const HOUR_MS = 3_600_000;
const PERIOD_MS = 10 * 60_000;
/** How often the loop looks for the stop file. */
const STOP_POLL_MS = 5_000;
/** How long a sample waits for a good Dashboard: past one 30 s poll of /metrics, a failed read of which empties two cards. */
const LOOK_MS = 35_000;
/** How long one attempt to open the tab may take, and the pause before the next one. */
const OPEN_MS = 60_000;
const REOPEN_MS = 30_000;
/** How long a call that Playwright gives no timeout of its own may take. */
const CALL_MS = 10_000;

const CARDS = ['Streams running', 'Viewers', 'Ingest bitrate', 'Transcoders'];

/** Why a sample is not ok, or 'stopped' on the last line: a fixed word, never a message's text. */
type Category = '' | 'timeout' | 'signed-out' | 'no-dashboard' | 'page-error' | 'other' | 'stopped';

/** One line of console-tab.jsonl. The last line holds at, ok and err only. */
interface Line {
  at: string;
  ok: boolean;
  err: Category;
  /** Performance.getMetrics' JSHeapUsedSize and Nodes; 0 when a failed sample could not read them. */
  heap?: number;
  nodes?: number;
  /** The stat cards with a value: 4 on a good page. */
  cards?: number;
  /** How many times this run of the spec has opened the tab again after a failed sample. */
  reconnects?: number;
}

interface Soak {
  url: string;
  /** The server to type at sign-in; null keeps the picker's own pick, the server that serves the page. */
  address: string | null;
  who: Creds;
  minHours: number;
  /** The directory of console-tab.jsonl and of the stop file. */
  out: string;
  periodMs: number;
}

/** A call that took longer than within allows. */
class Late extends Error {}

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** p, or a Late error after ms: a hung page answers no call, and some calls have no timeout. */
async function within<T>(ms: number, p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Late()), ms);
  });
  try {
    return await Promise.race([p, late]);
  } finally {
    clearTimeout(timer);
  }
}

const userName = (page: Page, user: string) => page.locator('.slate-user').getByText(user, { exact: true });
const dashboard = (page: Page) => page.getByRole('heading', { level: 1, name: 'Dashboard', exact: true });

/** What the page shows at one moment. */
interface Seen {
  dashboard: boolean;
  user: boolean;
  cards: number;
  signIn: boolean;
  /** The console's own notice in place of a page that failed to load or to draw. */
  broken: boolean;
}

async function look(page: Page, user: string): Promise<Seen> {
  // A card that has read nothing, or whose read failed, shows a dash in .stat-none.
  const card = (name: string) =>
    page
      .getByRole('region', { name, exact: true })
      .locator('.stat-value')
      .filter({ hasText: /\S/, hasNot: page.locator('.stat-none') })
      .isVisible();
  const [heading, named, signIn, broken, cards] = await Promise.all([
    dashboard(page).isVisible(),
    userName(page, user).isVisible(),
    page.getByRole('heading', { name: 'Sign in', exact: true }).isVisible(),
    page.getByRole('heading', { name: "This page didn't load", exact: true }).isVisible(),
    Promise.all(CARDS.map(card)),
  ]);
  return { dashboard: heading, user: named, cards: cards.filter(Boolean).length, signIn, broken };
}

const good = (s: Seen | undefined) => s?.dashboard === true && s.user && s.cards === CARDS.length;

/** The page's JS heap and DOM nodes, from the Chrome DevTools Protocol. */
async function counters(page: Page): Promise<{ heap: number; nodes: number }> {
  const cdp = await page.context().newCDPSession(page);
  try {
    // Without enable, getMetrics answers with an empty list.
    await cdp.send('Performance.enable');
    const { metrics } = await cdp.send('Performance.getMetrics');
    const value = (name: string) => {
      const m = metrics.find((x) => x.name === name);
      if (m === undefined) throw new Error('a metric is missing');
      return Math.round(m.value);
    };
    return { heap: value('JSHeapUsedSize'), nodes: value('Nodes') };
  } finally {
    await cdp.detach().catch(() => {});
  }
}

/** The tab: opened, sampled and opened again. Neither open nor sample ever throws. */
class Tab {
  private page: Page | undefined;
  /** The page crashed, or an exception escaped its script, since the last sample. */
  private fault = false;
  private opens = 0;
  isOpen = false;

  constructor(
    private readonly context: BrowserContext,
    private readonly s: Soak,
  ) {}

  /** Loads the console and signs in, unless the browser still keeps the session (server v2.0.2). */
  async open(): Promise<void> {
    this.isOpen = false;
    try {
      await within(OPEN_MS, this.signIn());
      this.isOpen = true;
      this.opens++;
    } catch {
      // The next sample says what the page shows, and the loop opens it again.
    }
  }

  private async signIn(): Promise<void> {
    // A new page, not page.reload(): Playwright refuses every call on a page that has crashed.
    const page = await this.context.newPage();
    this.page = page;
    this.fault = false;
    const note = () => {
      if (this.page === page) this.fault = true;
    };
    page.on('crash', note);
    page.on('pageerror', note);
    // The old page goes first: it holds one of the user's few event feeds.
    const old = this.context.pages().filter((p) => p !== page);
    await within(CALL_MS, Promise.allSettled(old.map((p) => p.close()))).catch(() => {});

    await page.goto(this.s.url);
    const name = userName(page, this.s.who.user);
    await expect(async () => {
      await expect(name.or(page.getByRole('heading', { name: 'Sign in', exact: true }))).toBeVisible({
        timeout: 30_000,
      });
      if (await name.isVisible()) return;
      await fillSignIn(page, this.s.who, { address: this.s.address });
      // A refusal, such as the limiter's 429, is tried again.
      await expect(name.or(page.locator('.login-form .banner[data-tone="error"]'))).toBeVisible({ timeout: 30_000 });
      expect(await name.isVisible()).toBe(true);
    }).toPass({ intervals: [1_000, 2_000, 5_000], timeout: OPEN_MS });

    await menu(page, 'Settings');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByLabel('Sign out after inactivity').selectOption({ label: 'Off' });
    await settings.getByRole('button', { name: 'Close' }).click();
    await expect(settings).toHaveCount(0);
    await go(page, '/');
    await expect(dashboard(page)).toBeVisible();
  }

  async sample(): Promise<Line> {
    let seen: Seen | undefined;
    let error: unknown;
    let read = { heap: 0, nodes: 0 };
    try {
      if (this.page === undefined) throw new Error('no page');
      // A tab that did not open is loading nothing: one look tells.
      const end = Date.now() + (this.isOpen ? LOOK_MS : 0);
      for (;;) {
        seen = await within(Math.max(CALL_MS, end - Date.now()), look(this.page, this.s.who.user));
        if (good(seen) || seen.signIn || seen.broken || Date.now() >= end) break;
        await sleep(250);
      }
    } catch (e) {
      seen = undefined;
      error = e;
    }
    try {
      if (this.page !== undefined && error === undefined) read = await within(CALL_MS, counters(this.page));
    } catch (e) {
      error = e;
    }
    const ok = good(seen) && error === undefined;
    const err = ok ? '' : this.category(seen, error);
    this.fault = false;
    return {
      at: new Date().toISOString(),
      ok,
      err,
      ...read,
      cards: seen?.cards ?? 0,
      reconnects: Math.max(0, this.opens - 1),
    };
  }

  private category(seen: Seen | undefined, error: unknown): Category {
    if (seen?.signIn === true) return 'signed-out';
    if (this.fault || seen?.broken === true) return 'page-error';
    if (error instanceof Late || (error instanceof Error && error.name === 'TimeoutError')) return 'timeout';
    if (error !== undefined) return 'other';
    // The Dashboard is there, and a card or the user's name did not come in time.
    return seen?.dashboard === true ? 'timeout' : 'no-dashboard';
  }
}

/** The time of the file's first line, or undefined when there is no file or that line does not parse. */
function firstAt(text: string): number | undefined {
  try {
    const at = Date.parse((JSON.parse(text.split('\n', 1)[0] ?? '') as Line).at);
    return Number.isNaN(at) ? undefined : at;
  } catch {
    return undefined;
  }
}

/**
 * Keeps the tab open and samples it every period until the minimum hours
 * have passed and the stop file exists, then writes the 'stopped' line. The
 * hours count from the file's first line, so a tab started again after a
 * reboot goes on where the last one was; the file is only appended to.
 * Nothing fails before the end, and then only a file that could not be
 * written.
 */
async function soak(context: BrowserContext, s: Soak): Promise<void> {
  const file = join(s.out, 'console-tab.jsonl');
  const stop = join(s.out, 'stop');
  let before = '';
  try {
    before = readFileSync(file, 'utf8');
  } catch {
    // The first run has no file.
  }
  const until = (firstAt(before) ?? Date.now()) + s.minHours * HOUR_MS;
  const done = () => Date.now() >= until && existsSync(stop);

  let unwritten = 0;
  // A run cut off in the middle of a line must not spoil this one's first.
  let head = before === '' || before.endsWith('\n') ? '' : '\n';
  const append = (line: Line) => {
    try {
      appendFileSync(file, `${head}${JSON.stringify(line)}\n`);
      head = '';
    } catch {
      unwritten++;
    }
  };

  const tab = new Tab(context, s);
  do {
    // The wall clock, not a timer: a host that slept past a sample takes it as it wakes.
    const next = Date.now() + s.periodMs;
    if (!tab.isOpen) await tab.open();
    const line = await tab.sample();
    append(line);
    if (!line.ok && !done()) await tab.open();
    let reopenAt = Date.now() + Math.min(REOPEN_MS, s.periodMs);
    while (!done() && Date.now() < next) {
      if (!tab.isOpen && Date.now() >= reopenAt) {
        await tab.open();
        reopenAt = Date.now() + Math.min(REOPEN_MS, s.periodMs);
      } else {
        await sleep(Math.max(0, Math.min(STOP_POLL_MS, next - Date.now())));
      }
    }
  } while (!done());
  append({ at: new Date().toISOString(), ok: true, err: 'stopped' });
  if (unwritten > 0) throw new Error(`soak tab: ${unwritten} lines could not be written`);
}

plain.describe('for days', () => {
  plain.skip(!maybe('OSC_SOAK_URL'), 'needs OSC_SOAK_URL: a soak of the server runs it');

  plain('soak tab', async ({ context }) => {
    plain.setTimeout(10 * 24 * HOUR_MS);
    const minHours = Number(need('OSC_SOAK_MIN_HOURS'));
    if (!(minHours >= 0)) throw new Error('soak tab: OSC_SOAK_MIN_HOURS is not a number of hours');
    await soak(context, {
      url: need('OSC_SOAK_URL'),
      address: null,
      who: { user: need('OSC_SOAK_USER'), password: need('OSC_SOAK_PASSWORD') },
      minHours,
      out: need('OSC_SOAK_OUT'),
      periodMs: PERIOD_MS,
    });
  });
});

test.describe('for seconds', () => {
  test.skip(!maybe('OSC_E2E_CONSOLE_URL'), 'needs the env contract of the harness');
  test.skip(!maybe('OSC_E2E_V201'), 'needs server v2.0.1: an older one reports no ingest bitrate');
  test.use({ who: 'none' });

  const short = (out: string, minHours: number): Soak => ({
    url: consoleUrl(),
    address: mode() === 'standalone' ? serverAddress() : null,
    who: creds('viewer'),
    minHours,
    out,
    periodMs: 5_000,
  });
  const read = (out: string): Line[] => {
    const file = join(out, 'console-tab.jsonl');
    if (!existsSync(file)) return [];
    const whole = readFileSync(file, 'utf8').split('\n').slice(0, -1);
    return whole.map((l) => JSON.parse(l) as Line);
  };

  test('soak tab short', async ({ context }, testInfo) => {
    test.setTimeout(180_000);
    const fresh = testInfo.outputPath('fresh');
    mkdirSync(fresh, { recursive: true });
    writeFileSync(join(fresh, 'stop'), '');
    await soak(context, short(fresh, 0.005));

    const lines = read(fresh);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines.map((l) => l.ok)).toEqual(lines.map(() => true));
    expect(lines.map((l) => l.err)).toEqual([...lines.slice(1).map(() => ''), 'stopped']);
    for (const l of lines.slice(0, -1)) {
      expect(l).toMatchObject({ cards: 4, reconnects: 0 });
      expect(l.heap).toBeGreaterThan(1_000_000);
      expect(l.nodes).toBeGreaterThan(100);
    }

    // Started again long after its first line: the minimum hours have passed, and the stop file counts at once.
    const again = testInfo.outputPath('again');
    mkdirSync(again, { recursive: true });
    writeFileSync(join(again, 'stop'), '');
    const old: Line = {
      at: new Date(Date.now() - 30 * HOUR_MS).toISOString(),
      ok: true,
      err: '',
      heap: 1,
      nodes: 1,
      cards: 4,
      reconnects: 0,
    };
    writeFileSync(join(again, 'console-tab.jsonl'), `${JSON.stringify(old)}\n`);
    await soak(context, short(again, 24));
    const after = read(again);
    expect(after).toHaveLength(3);
    expect(after[0]).toEqual(old);
    expect(after[1]).toMatchObject({ ok: true, err: '' });
    expect(after[2]).toMatchObject({ ok: true, err: 'stopped' });
  });

  test('soak tab recovers from a crash, a lost server and a lost session', async ({ context }, testInfo) => {
    test.setTimeout(180_000);
    const out = testInfo.outputPath('faults');
    mkdirSync(out, { recursive: true });
    const run = soak(context, short(out, 0));
    /** Waits for the samples after the first n to hold one with this category; returns how many there are then. */
    const sampled = async (n: number, err: Category) => {
      await expect
        .poll(() => read(out).findIndex((l, i) => i >= n && l.err === err), { timeout: 60_000 })
        .toBeGreaterThanOrEqual(n);
      return read(out).length;
    };
    try {
      let n = await sampled(0, '');

      // The renderer dies, and the server is away while the tab is opened again.
      await context.route('**', (r) => r.abort());
      const cdp = await context.newCDPSession(context.pages()[0] as Page);
      void cdp.send('Page.crash').catch(() => {});
      n = await sampled(n, 'page-error');
      n = await sampled(n, 'no-dashboard');
      await context.unroute('**');
      n = await sampled(n, '');

      // The browser forgets the session: a reload then signs out, as it always does on a server without login.
      await context.pages()[0]?.evaluate(() => window.localStorage.clear());
      await context.pages()[0]?.reload();
      n = await sampled(n, 'signed-out');
      await sampled(n, '');
    } finally {
      writeFileSync(join(out, 'stop'), '');
      await run;
    }
    const lines = read(out);
    expect(lines.at(-1)).toMatchObject({ ok: true, err: 'stopped' });
    expect(lines.at(-2)).toMatchObject({ ok: true, err: '', cards: 4, reconnects: 2 });
    for (const l of lines) expect(l.ok).toBe(l.err === '' || l.err === 'stopped');
  });
});
