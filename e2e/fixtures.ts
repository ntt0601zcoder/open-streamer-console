import {
  type APIRequestContext,
  type APIResponse,
  type BrowserContext,
  test as base,
  expect,
  type Locator,
  type Page,
} from '@playwright/test';

/**
 * The suite's fixtures (R5-1). Two rules hold everywhere:
 *
 * - **One browser context per test.** `page` is the test's one page,
 *   signed in as `who` (the editor by default; `test.use({ who })` picks the
 *   viewer, the token user, the events editor, or 'none' for a page that is
 *   not signed in). Specs never call browser.newContext() or
 *   browser.newPage(); scripts/check-forbidden.mjs fails on either.
 * - **otherEditor** writes through the API outside the page, with Basic
 *   auth, X-Requested-By and, on a write, Content-Type: application/json and
 *   If-Match from its own GET. It holds no browser context and so no feed.
 *
 * `noleak` is automatic: it fails a test whose page shows a secret.
 */

export type Who = 'editor' | 'viewer' | 'token' | 'events' | 'none';

/** A variable of the env contract; a missing one fails with its name. */
export function need(name: string): string {
  const v = process.env[name];
  if (v === undefined || v === '') throw new Error(`e2e: the env contract has no ${name}`);
  return v;
}

/** An optional variable of the env contract, or undefined. */
export function maybe(name: string): string | undefined {
  const v = process.env[name];
  return v === undefined || v === '' ? undefined : v;
}

export const mode = () => need('OSC_E2E_MODE') as 'embedded' | 'standalone';
export const consoleUrl = () => need('OSC_E2E_CONSOLE_URL');
export const serverUrl = () => need('OSC_E2E_SERVER_URL').replace(/\/+$/, '');
/** The server as a typed address: host:port for http, the URL for https. */
export const serverAddress = () => serverUrl().replace(/^http:\/\//, '');

export const streams = {
  open: () => need('OSC_E2E_OPEN_STREAM'),
  protected: () => need('OSC_E2E_PROTECTED_STREAM'),
  edit: () => need('OSC_E2E_EDIT_STREAM'),
  inherit: () => need('OSC_E2E_INHERIT_STREAM'),
  kick: () => need('OSC_E2E_KICK_STREAM'),
  events: () => need('OSC_E2E_EVENTS_STREAM'),
  config: () => need('OSC_E2E_CONFIG_STREAM'),
  runtime: () => maybe('OSC_E2E_RUNTIME_STREAM'),
  // The v2.0.1 fixtures: undefined on an older server.
  switch: () => maybe('OSC_E2E_SWITCH_STREAM'),
  policy: () => maybe('OSC_E2E_POLICY_STREAM'),
  reqtok: () => maybe('OSC_E2E_REQTOKEN_STREAM'),
  // These need a transcoder too: only a test tagged LADDER may ask for one.
  ladder: () => need('OSC_E2E_LADDER_STREAM'),
  hevc: () => need('OSC_E2E_HEVC_STREAM'),
};

/**
 * The tag of every test that needs a ladder stream. Such a test skips where
 * the server has no transcoder, and CI's e2e-ladder job, which has one, runs
 * the tests with this tag and no other. A test that asks for a ladder stream
 * without the tag fails in CI's e2e job.
 */
export const LADDER = '@ladder';

/** The tag, beside LADDER, of a test that needs an NVIDIA GPU: CI has none and leaves it out. */
export const GPU = '@gpu';

export interface Creds {
  user: string;
  password: string;
}

export function creds(who: Exclude<Who, 'none'>): Creds {
  const key = { editor: 'EDITOR', viewer: 'VIEWER', token: 'TOKENUSER', events: 'EVENTS_EDITOR' }[who];
  return { user: need(`OSC_E2E_${key}`), password: need(`OSC_E2E_${key}_PASSWORD`) };
}

const basic = (c: Creds) => `Basic ${Buffer.from(`${c.user}:${c.password}`, 'utf8').toString('base64')}`;

/** The texts the sign-in page shows (R-CN7). */
export const SIGN_IN = {
  credentials: "That user name and password don't match.",
  throttled: 'Too many attempts.',
};

/**
 * Fills the sign-in form on the page already open: the server (typed in
 * standalone mode, "This server" in embedded mode; address: null keeps the
 * pick as it is), the user name and the password, then Sign in. It does not
 * wait for the outcome.
 */
export async function fillSignIn(page: Page, c: Creds, opts: { address?: string | null } = {}): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 30_000 });
  const picker = page.getByLabel('Server', { exact: true });
  // The list has loaded once the picker holds a pick.
  await expect(picker).not.toHaveValue('', { timeout: 15_000 });
  const address = opts.address === undefined ? (mode() === 'standalone' ? serverAddress() : null) : opts.address;
  if (address !== null) {
    // The picker, not yet the fields: a server this browser is signed in to shows none.
    if ((await picker.inputValue()) !== 'other') await picker.selectOption('other');
    await page.getByLabel('Address', { exact: true }).fill(address);
  }
  const another = page.getByRole('button', { name: 'Use another account' });
  if (await another.isVisible()) await another.click();
  await page.getByLabel('User name', { exact: true }).fill(c.user);
  await page.getByLabel('Password', { exact: true }).fill(c.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/**
 * Signs page in as who at url (the console by default) and waits for the
 * top bar's user; a page this browser keeps signed in needs nothing typed. A
 * 429 (another worker's sign-in at the same moment, R-CN7's limiter) is tried
 * again with Playwright's own retry intervals, within window ms (60 s; a
 * long test under a full parallel run may give more).
 */
export async function signIn(
  page: Page,
  who: Exclude<Who, 'none'>,
  url = consoleUrl(),
  window = 60_000,
): Promise<void> {
  const c = creds(who);
  await page.goto(url);
  const slate = page.locator('.slate-username');
  await expect(async () => {
    // A sign-in slower than one try's wait still signs in: the form is gone, and there is nothing to fill.
    // So does a session this browser keeps, once the page has checked it.
    await expect(slate.or(page.getByRole('heading', { name: 'Sign in' }))).toBeVisible({ timeout: 30_000 });
    if (await slate.isVisible()) return;
    await fillSignIn(page, c);
    const error = page.locator('.login-form .banner[data-tone="error"]');
    await expect(slate.or(error)).toBeVisible({ timeout: 30_000 });
    if (await error.isVisible()) {
      const text = (await error.textContent()) ?? '';
      throw new Error(text.includes(SIGN_IN.throttled) ? 'throttled' : `sign-in failed: ${text}`);
    }
  }).toPass({ intervals: [1_000, 2_000, 5_000], timeout: window });
  await expect(slate).toHaveText(c.user);
}

/**
 * Whether the server has POST /api/v1/login (v2.0.2). Without it the console
 * holds the password in the tab's memory, and a reload signs out.
 */
export async function hasLogin(): Promise<boolean> {
  const res = await fetch(`${serverUrl()}/api/v1/login`, { method: 'POST' });
  await res.body?.cancel();
  return res.status !== 404 && res.status !== 405;
}

/** A login session's token, wherever it shows. */
export const SESSION_TOKEN = /ossi_[A-Za-z0-9_-]{43}/;

/** The key of the one entry in localStorage that holds the session of the server at url. */
export const sessionKey = (url = serverUrl()) => `osc.session:${url}`;

/** Whether this browser keeps a session for the server at url: what a test asserts on. */
export function isKept(page: Page, url?: string): Promise<boolean> {
  return page.evaluate((k) => window.localStorage.getItem(k) !== null, sessionKey(url));
}

/**
 * The token this browser keeps for the server, to call the server with.
 * Never pass it to expect(): a failure prints the value.
 */
export async function keptToken(page: Page): Promise<string> {
  const token = await page.evaluate(
    (k) => (JSON.parse(window.localStorage.getItem(k) ?? '{}') as { token?: string }).token,
    sessionKey(),
  );
  if (token === undefined) throw new Error('e2e: this browser keeps no session');
  return token;
}

/** Reloads the page and signs in again where the server has no login; the address stays as it was. */
export async function reload(page: Page, who: Exclude<Who, 'none'>, window?: number): Promise<void> {
  const url = page.url();
  await page.reload();
  await signIn(page, who, url, window);
}

/** Moves the signed-in page to an in-app route by its hash, as a link would. */
export async function go(page: Page, path: string): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, `#${path}`);
}

/**
 * Filters the Streams grid already shown to name alone and returns its card,
 * for a test that points at a card or waits for it to preview. Other specs
 * make and delete streams while it runs (osc-ed-…, osc-st-…, osc-ex-…,
 * osc-del-…, rsp…), and in the whole grid each one moves the cards after
 * it by a slot: the browser recomputes hover after a layout change, so a
 * pointer held still is then over a neighbour, whose card plays instead or
 * nothing plays, and a focused card can move off screen and stop. Filtered,
 * no other spec's stream enters the grid.
 */
export async function soleCard(page: Page, name: string): Promise<Locator> {
  await page.getByRole('searchbox', { name: 'Filter streams' }).fill(name);
  const cards = page.locator('.stream-card');
  await expect(cards).toHaveCount(1);
  await expect(cards).toHaveAttribute('data-name', name);
  return page.locator(`.stream-card[data-name="${name}"]`);
}

/**
 * Fills the editor's settings of server v2.0.1 with the longest texts they
 * take, for the axe and the responsive pages: the title, the description
 * and the tags, a push's name and switch, the renditions recorded and the
 * watermark's margins. Nothing is saved.
 */
export async function fillSettings(page: Page): Promise<void> {
  const box = (name: string) => page.getByRole('textbox', { name, exact: true });
  await box('Title').fill('W'.repeat(128));
  await box('Description').fill(`${'W'.repeat(400)}\nCổng trước`);
  await box('Tags').fill(['W'.repeat(32), 'ngoài trời', 'HD'].join(', '));
  await page.getByRole('button', { name: 'Add push destination' }).click();
  await page
    .getByRole('textbox', { name: /^Push \d+ name$/ })
    .last()
    .fill('W'.repeat(64));
  await page
    .getByRole('checkbox', { name: /^Push \d+ is on$/ })
    .last()
    .uncheck();
  await page.getByRole('button', { name: 'Add rendition' }).click();
  await box('Label').last().fill('w'.repeat(63));
  await box('Keep for (hours)').fill('24');
  await page.getByRole('radiogroup', { name: 'Renditions recorded' }).getByRole('radio', { name: 'Choose' }).click();
  await page.getByRole('radiogroup', { name: 'Watermark' }).getByRole('radio', { name: 'Text' }).click();
  await expect(box('Margin from the side (%)')).toBeVisible();
  await box('Segments listed').fill('60');
}

/** Clicks the user menu's item, with the user menu (top right, "User menu: {user}, {role}") opened first. */
export async function menu(page: Page, item: 'Settings' | 'Switch server' | 'Sign out'): Promise<void> {
  await page.getByRole('button', { name: /^User menu/ }).click();
  await page.getByRole('button', { name: item }).click();
}

/** A stream document as the API returns it. */
export type Doc = Record<string, unknown> & { outputs?: Record<string, unknown> };

export interface OtherEditor {
  /** GET path; the document and its ETag. */
  get(path: string): Promise<{ data: Doc; etag: string | undefined }>;
  /** GET path then PUT the change of its document, with If-Match from that GET. */
  update(path: string, change: (d: Doc) => Doc): Promise<APIResponse>;
  /** The request context itself, for anything else. */
  request: APIRequestContext;
}

export interface NoLeak {
  /**
   * The mint dialog's one exemption: while it is open, the minted token may
   * show. The returned function ends the exemption once the dialog is closed.
   */
  allowToken(token: string): () => void;
  /**
   * Makes secret, one this test made, a sentinel from now on: every later
   * scan looks for it, the one at the end too. Add it before it is typed.
   * The last scan reads the whole document, where React keeps a controlled
   * input's value in its value attribute, so a test that typed the secret
   * must end on a page with no field holding it.
   */
  addSentinel(secret: string): void;
  /**
   * noleak.spec only: this test plants a leak, and noleak must report one
   * whose text holds where. The test then passes on noleak's own finding.
   */
  expectLeak(where: string): void;
}

interface Fixtures {
  who: Who;
  ladderOnly: undefined;
  noleak: NoLeak;
  otherEditor: OtherEditor;
  /** Unauthenticated requests to the media listener, as a player (the kick test's viewer). */
  media: APIRequestContext;
}

/** The template a stream's own record names (the protected stream names the contract's `prot`). */
export async function templateOf(other: OtherEditor, stream: string): Promise<string> {
  const t = (await other.get(`/api/v1/streams/${stream}`)).data.template;
  if (typeof t !== 'string' || t === '') throw new Error(`e2e: ${stream} names no template`);
  return t;
}

/** The fixture file every server of the contract has in its first VOD mount. */
export const VOD_FILE = 'h264_aac.mp4';

/** The first VOD mount the server lists, whatever its name. */
export async function firstMount(other: OtherEditor): Promise<string> {
  const doc = (await other.get('/api/v1/vod')).data as { mounts?: { name: string }[] };
  const name = doc.mounts?.[0]?.name;
  if (name === undefined) throw new Error('e2e: the server has no VOD mount');
  return name;
}

/** The media listener's origin, from /me's endpoints. */
export async function mediaOrigin(other: OtherEditor): Promise<string> {
  const me = await other.get('/api/v1/me');
  const port = (me.data.endpoints as { http?: number } | undefined)?.http;
  if (port === undefined) throw new Error('e2e: the server has no HTTP media listener');
  return `http://${new URL(serverUrl()).hostname}:${port}`;
}

/** Every text noleak reads, and whether it holds a sentinel or a token. */
function scanner(sentinels: readonly string[], allowed: Set<string>, problems: string[]) {
  return (where: string, text: string) => {
    for (const s of sentinels) if (text.includes(s)) problems.push(`${where} holds a sentinel`);
    if (SESSION_TOKEN.test(text)) problems.push(`${where} holds a login session's token`);
    for (const m of text.matchAll(/token=([^&\s"'<>#\\]*)/g)) {
      const v = m[1] ?? '';
      let decoded = v;
      try {
        decoded = decodeURIComponent(v);
      } catch {
        // A malformed escape is checked as written.
      }
      if (v === 'xxxxx' || allowed.has(v) || allowed.has(decoded)) continue;
      problems.push(`${where} holds token= followed by ${v === '' ? 'nothing' : 'a value'} other than xxxxx`);
    }
  };
}

async function watch(context: BrowserContext, scan: (where: string, text: string) => void): Promise<void> {
  const attach = (p: Page) => {
    p.on('pageerror', (e) => scan('a pageerror', `${e.message}\n${e.stack ?? ''}`));
    p.on('framenavigated', (f) => {
      if (f === p.mainFrame()) scan('the page URL', f.url());
    });
  };
  for (const p of context.pages()) attach(p);
  context.on('page', attach);
  // M-22: the message's own text, not its source location.
  context.on('console', (msg) => scan(`a console ${msg.type()} message`, msg.text()));
  context.on('request', (r) => {
    if (SESSION_TOKEN.test(r.url())) scan('a request URL', r.url());
  });
  // Every src a <video> is given, whenever it is given.
  await context.exposeFunction('__oscNoteVideoSrc', (src: string) => scan('a <video> src', src));
  await context.addInitScript(() => {
    const note = (v: Element) => {
      const src = v.getAttribute('src');
      const w = window as unknown as { __oscNoteVideoSrc?: (s: string) => void };
      if (src !== null) w.__oscNoteVideoSrc?.(src);
      const cur = (v as HTMLVideoElement).currentSrc;
      if (cur !== '') w.__oscNoteVideoSrc?.(cur);
    };
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes' && r.target instanceof Element && r.target.tagName === 'VIDEO') note(r.target);
        for (const n of r.addedNodes) {
          if (!(n instanceof Element)) continue;
          if (n.tagName === 'VIDEO') note(n);
          for (const v of n.querySelectorAll('video')) note(v);
        }
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
  });
}

/**
 * At the end: the URL, both storages, the whole document and every video's
 * src, of every open page. The console keeps osc.prefs and, for each server
 * it is signed in to, one osc.session: entry with its four fields, and no
 * sessionStorage; neither may a player's library keep more. A login
 * session's token may be in the token field of such an entry and nowhere else.
 */
async function finalScan(
  context: BrowserContext,
  scan: (where: string, text: string) => void,
  problems: string[],
): Promise<void> {
  for (const p of context.pages()) {
    if (p.isClosed()) continue;
    scan('the page URL', p.url());
    const seen = await p
      .evaluate(() => {
        /** The entry's text less its token, or null when it is not exactly a kept session. */
        const keptEntry = (k: string, v: string): string | null => {
          if (!/^osc\.session:https?:\/\/[^/?#@]+$/.test(k)) return null;
          try {
            const { token, user, expires, active, ...more } = JSON.parse(v) as Record<string, unknown>;
            const ok =
              /^ossi_[A-Za-z0-9_-]{43}$/.test(String(token)) &&
              typeof user === 'string' &&
              typeof expires === 'number' &&
              typeof active === 'number' &&
              Object.keys(more).length === 0;
            return ok ? JSON.stringify({ user, expires, active }) : null;
          } catch {
            return null;
          }
        };
        const dump = (s: Storage) => {
          const out: string[] = [];
          for (let i = 0; i < s.length; i++) {
            const k = s.key(i) ?? '';
            const v = s.getItem(k) ?? '';
            out.push(`${k}=${(s === window.localStorage ? keptEntry(k, v) : null) ?? v}`);
          }
          return out.join('\n');
        };
        let local = '';
        let session = '';
        let keys: string[] = [];
        try {
          keys = [
            ...Object.keys(window.localStorage).filter(
              (k) => k !== 'osc.prefs' && keptEntry(k, window.localStorage.getItem(k) ?? '') === null,
            ),
            ...Object.keys(window.sessionStorage).map((k) => `${k} (session)`),
          ];
          local = dump(window.localStorage);
          session = dump(window.sessionStorage);
        } catch {
          // An opaque origin has no storage.
        }
        const videos = [...document.querySelectorAll('video')]
          .map((v) => `${v.getAttribute('src') ?? ''} ${v.currentSrc}`)
          .join('\n');
        return { local, session, keys, html: document.documentElement.outerHTML, videos };
      })
      .catch(() => null);
    if (seen === null) continue;
    for (const k of seen.keys)
      problems.push(`the browser storage holds the key ${k}, which is not osc.prefs or a kept session`);
    scan('localStorage', seen.local);
    scan('sessionStorage', seen.session);
    scan('the document', seen.html);
    scan('a <video> src', seen.videos);
  }
}

export const test = base.extend<Fixtures>({
  who: ['editor', { option: true }],

  ladderOnly: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright wants the fixtures destructured.
    async ({}, use, testInfo) => {
      const missing = ['OSC_E2E_LADDER_STREAM', 'OSC_E2E_HEVC_STREAM'].some((name) => maybe(name) === undefined);
      testInfo.skip(testInfo.tags.includes(LADDER) && missing, 'needs a transcoder (OSV2_TRANSCODER)');
      await use(undefined);
    },
    { auto: true },
  ],

  noleak: [
    async ({ context }, use) => {
      const sentinels = need('OSC_E2E_SENTINELS')
        .split(',')
        .filter((s) => s !== '');
      // Each user's Basic credential (base64 of user:password) is a secret too.
      for (const who of ['editor', 'viewer', 'token', 'events'] as const) {
        sentinels.push(basic(creds(who)).slice('Basic '.length));
      }
      const allowed = new Set<string>();
      const problems: string[] = [];
      let planted: string | null = null;
      const scan = scanner(sentinels, allowed, problems);
      await watch(context, scan);
      await use({
        allowToken(token) {
          allowed.add(token);
          allowed.add(encodeURIComponent(token));
          return () => {
            allowed.delete(token);
            allowed.delete(encodeURIComponent(token));
          };
        },
        addSentinel(secret) {
          // The array the scanner reads.
          sentinels.push(secret);
        },
        expectLeak(where) {
          planted = where;
        },
      });
      await finalScan(context, scan, problems);
      // A page that polls may be inside a test's route handler when the test ends: the context then closes
      // under its route.fetch, which would fail a test that has passed.
      for (const p of context.pages()) await p.unrouteAll({ behavior: 'ignoreErrors' });
      const found = [...new Set(problems)];
      if (planted !== null) {
        const where = planted;
        expect(
          found.filter((p) => p.includes(where)),
          `noleak: the planted leak in ${where} was not caught`,
        ).not.toEqual([]);
        return;
      }
      expect(found, 'noleak: nothing on the page may hold a secret').toEqual([]);
    },
    { auto: true },
  ],

  page: async ({ page, who, noleak }, use) => {
    void noleak; // noleak watches the context before the page signs in.
    if (who !== 'none') await signIn(page, who);
    await use(page);
  },

  otherEditor: async ({ playwright }, use) => {
    const request = await playwright.request.newContext({
      baseURL: serverUrl(),
      extraHTTPHeaders: {
        Authorization: basic(creds('editor')),
        // Without it, the API's step 3 answers 400 before credentials.
        'X-Requested-By': 'openstreamer-console-e2e',
      },
    });
    const get: OtherEditor['get'] = async (path) => {
      const res = await request.get(path);
      expect(res.status(), `GET ${path}`).toBe(200);
      return { data: (await res.json()) as Doc, etag: res.headers().etag };
    };
    await use({
      request,
      get,
      async update(path, change) {
        const { data, etag } = await get(path);
        return request.put(path, {
          data: JSON.stringify(change(data)),
          headers: { 'Content-Type': 'application/json', ...(etag === undefined ? {} : { 'If-Match': etag }) },
        });
      },
    });
    await request.dispose();
  },

  media: async ({ playwright }, use) => {
    const request = await playwright.request.newContext({ userAgent: 'osc-e2e-player' });
    await use(request);
    await request.dispose();
  },
});

export { expect };

/** n input.switched events of stream, oldest first, a second apart, ending now. */
export function inputSwitches(
  stream: string,
  n: number,
): { id: string; type: string; time: string; stream: string; data: unknown }[] {
  const now = Date.now();
  return Array.from({ length: n }, (_, i) => ({
    id: `e2e-${i + 1}`,
    type: 'input.switched',
    time: new Date(now - (n - i) * 1000).toISOString(),
    stream,
    data: { from: 0, to: 1, url: `http://127.0.0.1:9/backup-${i + 1}.ts` },
  }));
}

/**
 * Serves the page's event feed (GET /api/v1/events, text/event-stream) as
 * these events; nothing is changed on the server. The feed opens at
 * sign-in, so this goes before it (test.use({ who: 'none' }), then
 * signIn). A reconnect gets no event again.
 */
export async function serveFeed(
  page: Page,
  events: readonly { id: string; type: string; time: string; stream: string; data: unknown }[],
): Promise<void> {
  const frames = events.map((e) => `id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  let served = false;
  await page.route(
    (url) => url.pathname === '/api/v1/events',
    async (route) => {
      const body = served ? ': nothing new\n\n' : frames;
      // Standalone, the server is another origin: the CORS answer the server would give.
      const cors = {
        'Access-Control-Allow-Origin': (await route.request().headerValue('origin')) ?? '*',
        'Access-Control-Allow-Headers': 'Authorization, Accept, Last-Event-ID',
        'Access-Control-Allow-Methods': 'GET',
      };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      served = true;
      return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'text/event-stream' }, body });
    },
  );
}

/**
 * Webhook targets as the server reports them, in their four states, with
 * a long target and a long error (the harness configures none). The
 * userinfo in the error is redacted by the page.
 */
export const WEBHOOK_TARGETS = [
  {
    name: 'ops-alerts',
    kind: 'http',
    target: 'https://hooks.example.net/services/open-streamer/production/alerts-and-input-switches',
    disabled: false,
    queued: 2,
    delivered: 41_022,
    failures: 7,
    dropped: 1,
    last_delivered_at: '2026-12-17T08:00:00Z',
    last_error: 'status 503 from https://u:pw@hooks.example.net/services/open-streamer/production: upstream busy',
    last_error_at: '2026-12-17T09:00:00Z',
  },
  {
    name: 'archive',
    kind: 'file',
    target: 'events/all.jsonl',
    disabled: false,
    queued: 0,
    delivered: 9,
    failures: 0,
    dropped: 0,
    last_delivered_at: '2026-12-17T09:00:00Z',
  },
  {
    name: 'grafana',
    kind: 'http',
    target: 'http://10.0.0.9:9000/annotations',
    disabled: false,
    queued: 0,
    delivered: 0,
    failures: 0,
    dropped: 0,
  },
  {
    name: 'old-pager',
    kind: 'http',
    target: 'http://10.0.0.9:9100',
    disabled: true,
    queued: 0,
    delivered: 0,
    failures: 0,
    dropped: 0,
  },
] as const;

/** Answers GET /api/v1/webhooks with the server's own answer, its targets replaced by WEBHOOK_TARGETS. */
export async function serveWebhooks(page: Page): Promise<void> {
  await page.route(
    (url) => url.pathname === '/api/v1/webhooks',
    async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      try {
        const res = await route.fetch();
        const body = (await res.json()) as Record<string, unknown>;
        await route.fulfill({ response: res, json: { ...body, targets: WEBHOOK_TARGETS } });
      } catch (e) {
        // A read the page dropped meanwhile (a navigation cut it off) is let go.
        if (!/disposed|has been closed|already handled/i.test(String(e))) throw e;
        await route.continue().catch(() => {});
      }
    },
  );
}

/**
 * A playback policy with everything as long as the contract allows: a
 * 64-character code, a 128-character name and list entries, with nowhere to
 * break (not even a hyphen); and the streams and the template that name it. Invented values.
 */
export const LONG_POLICY = {
  code: 'policy'.padEnd(64, 'long0123456789'),
  name: 'Name'.padEnd(128, 'withnospace'),
  streams: ['stream'.padEnd(64, 'long0123456789'), 'cam1', 'cam2'],
  template: 'template'.padEnd(64, 'long0123456789'),
} as const;

/**
 * Serves the policy routes as a v2.0.1 server would, holding LONG_POLICY
 * alone, with one rule that only a newer server knows: the list, the policy
 * with an ETag, its status, and each DELETE refused with the next of
 * refusals (the last one again after them). Nothing reaches the server.
 */
export async function servePolicies(
  page: Page,
  refusals: readonly ('policy_in_use' | 'precondition_failed' | 'not_found')[] = ['policy_in_use'],
): Promise<void> {
  let deletes = 0;
  const { code, name, streams: users, template } = LONG_POLICY;
  const policy = {
    code,
    name,
    description: 'Description'.padEnd(200, 'withnospace'),
    require_token: true,
    deny_user_agents: ['Player'.padEnd(256, 'withnospace')],
    allow_countries: ['vn', 'th', 'la', 'kh', 'mm'],
    // What only a server newer than this console knows.
    zz_a_rule_that_only_a_newer_server_than_this_console_knows: ['x'],
  };
  const refused = Object.fromEntries(
    [
      'ip_denied',
      'ip_not_allowed',
      'country_denied',
      'country_not_allowed',
      'user_agent_denied',
      'user_agent_not_allowed',
      'domain_not_allowed',
      'geoip_unavailable',
      'missing',
      'invalid',
      'expired',
    ].map((r, i) => [r, i % 3 === 0 ? 1200 * i + 4 : 0]),
  );
  const own = `/api/v1/policies/${code}`;
  await page.route(
    (url) => url.pathname === '/api/v1/policies' || url.pathname.startsWith('/api/v1/policies/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      // Standalone, the server is another origin: the CORS answer the server would give.
      const cors = {
        'Access-Control-Allow-Origin': (await route.request().headerValue('origin')) ?? '*',
        'Access-Control-Allow-Headers': 'Authorization, Accept, If-Match',
        'Access-Control-Allow-Methods': 'GET, DELETE',
        'Access-Control-Expose-Headers': 'ETag',
      };
      const answer = (status: number, json: unknown, more: Record<string, string> = {}) =>
        route.fulfill({ status, headers: { ...cors, ...more }, json });
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (method === 'DELETE' && path === own) {
        const code = refusals[Math.min(deletes++, refusals.length - 1)];
        const errors = code === 'policy_in_use' ? [...users.map((s) => `stream ${s}`), `template ${template}`] : [];
        const status = code === 'policy_in_use' ? 409 : code === 'precondition_failed' ? 412 : 404;
        return answer(status, { error: { code, message: 'refused', errors } });
      }
      if (method === 'GET' && path === '/api/v1/policies') return answer(200, { policies: [policy] });
      if (method === 'GET' && path === own) return answer(200, policy, { ETag: '"p1"' });
      if (method === 'GET' && path === `${own}/status`)
        return answer(200, { code, streams: users, templates: [template], refused });
      return answer(404, { error: { code: 'not_found', message: 'no such policy', errors: [] } });
    },
  );
}

/** What serveSwitchable changes further in each running stream's status. */
type SwitchState = { active_input?: number; pinned_input?: number; input_switches?: number; pushes?: unknown[] };

/**
 * Answers GET /api/v1/streams/{name}/status and GET /api/v1/status with the
 * server's own answer as a v2.0.1 server would give it for each running
 * stream: pinned_input -1 (automatic) unless the server sent one, a second
 * input when it has one only, and each input's statistics. That turns on
 * the Switch input menus on a v2.0.0 server, for their layout and names; no
 * switch is ever posted. now, read at every answer, changes it further.
 */
export async function serveSwitchable(page: Page, now: () => SwitchState = () => ({})): Promise<void> {
  type Doc = Record<string, unknown> & {
    state?: string;
    inputs?: string[];
    active_input?: number;
    streams?: Doc[];
  };
  const switchable = (body: Doc): Doc => {
    if (body.state !== 'running') return body;
    const had = body.inputs ?? [];
    const inputs = had.length >= 2 ? had : [...had, 'http://127.0.0.1:9/a-backup-input.ts'];
    const active = now().active_input ?? body.active_input ?? 0;
    return {
      pinned_input: -1,
      input_stats: inputs.map((_, index) => ({
        index,
        state: index === active ? 'active' : 'standby',
        bitrate_kbps: index === active ? 4500 : 1200,
        errors: [],
      })),
      ...body,
      inputs,
      ...now(),
    };
  };
  await page.route(
    (url) => /^\/api\/v1\/(streams\/[^/]+\/)?status$/.test(url.pathname),
    async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      try {
        const res = await route.fetch();
        const body = (await res.json()) as Doc;
        const json = body.streams === undefined ? switchable(body) : { ...body, streams: body.streams.map(switchable) };
        await route.fulfill({ response: res, json });
      } catch (e) {
        // A read the page dropped meanwhile (a navigation cut it off) is let go.
        if (!/disposed|has been closed|already handled/i.test(String(e))) throw e;
        await route.continue().catch(() => {});
      }
    },
  );
}

/**
 * A tag at the server's limit of 32 characters, in the widest glyphs there
 * are, and of no other stream on the server: a filter by it finds the served
 * stream alone.
 */
export const WIDE_TAG = '放送局の生中継・スポーツ東京第一スタジオ朝の番組情報特別編成枠'.padEnd(32, '局');
/** The list or the grid filtered by WIDE_TAG. */
export const wideTagPath = (view: 'list' | 'grid') => `/streams?${new URLSearchParams({ view, tag: WIDE_TAG })}`;

/** A title, a description, tags and push destinations at the server's limits, in Vietnamese. */
export const LABELS = {
  title: 'Kênh truyền hình trực tiếp Bóng Đá Việt Nam: vòng loại cúp quốc gia, sân Mỹ Đình, '.padEnd(128, 'ê'),
  description: `Nguồn chính từ xe màu ở sân.\n${'Dòng dài '.repeat(40)}\n${'khôngngắt'.repeat(20)}\n\nBáo ca trực khi mất hình.`,
  tags: [
    WIDE_TAG,
    'thể thao',
    'W'.repeat(32),
    'HD',
    'a-tag-of-thirty-two-characters-xx',
    ...Array.from({ length: 11 }, (_, i) => `khu ${i + 1}`),
  ],
  push: [
    {
      url: 'rtmp://a.example.net/live2/ab-xxxxx',
      name: 'Kênh YouTube dự phòng, tên dài sáu mươi tư ký tự, không ngắt dòng',
    },
    { url: `rtmp://b.example.net/${'a-long-application-path/'.repeat(4)}ab-xxxxx`, disabled: true },
  ],
};

/**
 * Answers the reads of name's list entry, page and sessions with the
 * server's own answers and LABELS on them, with a country on every other
 * session, and with one more session, of the country with the longest name:
 * what server v2.0.1 gives a stream whose operator filled
 * everything in, for its layout and names on any server. Nothing is written.
 */
export async function serveLabels(page: Page, name: string): Promise<void> {
  const { push, ...labels } = LABELS;
  await serveSwitchable(page, () => ({
    pushes: push.map((p, i) => ({
      id: `0000000${i}`,
      target: p.url,
      state: p.disabled === true ? 'disabled' : 'backoff',
      connects: p.disabled === true ? 0 : 2,
      failures: p.disabled === true ? 0 : 31,
      ...(p.name === undefined ? {} : { name: p.name }),
      ...(p.disabled === true ? {} : { last_error: 'connection refused by the target after a long wait' }),
    })),
  }));
  const own = `/api/v1/streams/${name}`;
  const pushing = (d: Doc): Doc => ({ ...d, outputs: { ...d.outputs, push } });
  const change: Record<string, (d: Doc) => Doc> = {
    '/api/v1/streams': (d) => ({
      ...d,
      streams: (d.streams as Doc[]).map((s) => (s.name === name ? { ...s, ...labels } : s)),
    }),
    [own]: (d) => pushing({ ...d, ...labels }),
    [`${own}/resolved`]: (d) => pushing({ ...d, ...labels }),
    '/api/v1/sessions': (d) => ({
      ...d,
      sessions: [
        ...(d.sessions as Doc[]).map((s, i) => (i % 2 === 0 ? { ...s, country: 'VN' } : s)),
        {
          id: '0'.repeat(32),
          direction: 'play',
          stream: name,
          served: name,
          output: 'hls',
          remote: '192.0.2.1',
          country: 'GS',
          secure: false,
          inferred: true,
          timeshift: false,
          authorized: false,
          started_at: new Date(Date.now() - 60_000).toISOString(),
          last_seen_at: new Date().toISOString(),
          bytes: 1_000_000,
        },
      ],
      total: (d.total as number) + 1,
    }),
  };
  await page.route(
    (url) => Object.hasOwn(change, url.pathname),
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      try {
        const res = await route.fetch();
        const f = change[new URL(route.request().url()).pathname] as (d: Doc) => Doc;
        await route.fulfill({ response: res, json: f((await res.json()) as Doc) });
      } catch (e) {
        // A read the page dropped meanwhile (a navigation cut it off) is let go.
        if (!/disposed|has been closed|already handled/i.test(String(e))) throw e;
        await route.continue().catch(() => {});
      }
    },
  );
}
